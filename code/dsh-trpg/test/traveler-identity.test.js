import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { Runtime } from '../engine/runtime.js'
import { Journal } from '../engine/journal.js'
import { createTools } from '../lib/tools.js'
import { modelOutput } from '../lib/model-output.js'
import { newState } from '../engine/campaign.js'
import { setTravelerIdentity } from '../engine/traveler-identity.js'

function fixture(t, mode = 'solo') {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'trpg-identity-'))
  t.after(() => fs.rmSync(root, { recursive: true, force: true }))
  const runtime = new Runtime({ root })
  let serial = 0
  const call = (tool, input, extra = {}) => runtime.execute({ tool, mode, slot: 'case', input, requestId: `identity_${++serial}`, ...extra })
  const journal = new Journal(root, mode, 'case')
  const bytes = () => fs.readFileSync(journal.file, 'utf8')
  const pc = id => call('trpg_char', { op: 'create', id, name: id })
  const choose = choice => call('trpg_state', { op: 'setTraveler', choice, playerConfirmed: true })
  return { root, runtime, call, journal, bytes, pc, choose }
}

test('DSH分层、完整、建卡与压缩恢复入口均读到当前规范最后一段，opening只读', t => {
  const f = fixture(t)
  const tool = createTools({ root: f.root }).find(x => x.name === 'trpg_char')
  const gm = fs.readFileSync(new URL('../prompt/gm-system.md', import.meta.url), 'utf8')
  for (const profile of ['staged', 'full']) {
    const out = tool.execute({ mode: 'solo', slot: 'case', input: { op: 'opening', profile } })
    assert.equal(out.gmInstructions, gm)
    assert.equal(out.creation.traveler.op, 'setTraveler')
    assert.match(out.gmInstructions, /八、旅行者的称呼与叙事规范/)
  }
  for (const topic of ['creation', 'core', 'companions', 'writing']) {
    assert.match(JSON.stringify(f.call('trpg_char', { op: 'guidance', topic })), /八、旅行者的称呼与叙事规范/)
  }
  for (const sectionId of ['gm.writing-full', 'gm.geography', 'gm.difficulty', 'gm.companions']) {
    assert.match(JSON.stringify(f.call('trpg_char', { op: 'guidance', sectionId })), /八、旅行者的称呼与叙事规范/)
  }
  assert.deepEqual(fs.readdirSync(f.root), [])
})

test('建卡收尾先询问身份；无回答不能视为跳过，失败不写档', t => {
  const f = fixture(t)
  f.call('trpg_save', { op: 'new' })
  const created = f.pc('pc')
  assert.equal(created.creation.step, 'choose_traveler')
  assert.match(created.creation.question, /哥哥空.*妹妹荧/)
  const before = f.bytes()
  assert.throws(() => f.call('trpg_char', { op: 'finalize' }), /须询问/)
  assert.throws(() => f.call('trpg_state', { op: 'setTraveler', choice: 'random' }), /明确授权随机/)
  assert.throws(() => f.call('trpg_state', { op: 'setTraveler', choice: '男', playerConfirmed: true }), /choice须/)
  assert.throws(() => f.call('trpg_state', { op: 'addFact', text: '【本档事实】旅行者为空，性别为男' }), /setTraveler/)
  assert.equal(f.bytes(), before)
  const status = f.call('trpg_char', { op: 'creationStatus' })
  assert.equal(status.creation.step, 'choose_traveler')
  assert.equal(f.bytes(), before)
})

for (const [name, gender] of [['空', '男'], ['荧', '女']]) test(`选择${name}原子落档、重载与增量输出保留身份，且不自动入队`, t => {
  const f = fixture(t)
  f.call('trpg_save', { op: 'new' }); f.pc('pc')
  const out = f.choose(name)
  assert.deepEqual(out.travelerIdentity, { name, gender, source: 'player' })
  assert.deepEqual(out.state.world.known_facts, [`【本档事实】旅行者为${name}，性别为${gender}`])
  assert.deepEqual(out.state.party.traveler, { met: false, joined: false, present: false })
  assert.equal(out.state.characters.traveler, undefined)
  const rendered = modelOutput('trpg_state', {}, out)
  assert.equal(rendered.current.travelerIdentity.name, name)
  assert.match(out.publicSummary, new RegExp(name))
  const finished = f.call('trpg_char', { op: 'finalize' })
  assert.equal(finished.creation.complete, true)
  const recovered = new Runtime({ root: f.root }).execute({ tool: 'trpg_save', mode: 'solo', slot: 'case', input: { op: 'load' } })
  assert.equal(recovered.creation.travelerIdentity.name, name)
  f.call('trpg_party', { op: 'traveler', action: 'meet', reason: '实际初次会面' })
  f.call('trpg_state', { op: 'set', safe: true, reason: '原地无危险' })
  const traveler = f.call('trpg_char', { op: 'get', id: 'traveler' }).actor
  assert.equal(traveler.name, name)
  assert.equal(traveler.gender, gender)
  assert.equal(f.journal.verify().valid, true)
})

test('内部抛硬币两面可选，重复请求和新编号重试均不重抽、不重复事实', t => {
  for (const [coin, expected] of [[0, '空'], [1, '荧']]) {
    const s = newState('solo', 'unit', {})
    s.characters.pc = { type: 'player' }
    let flips = 0
    const select = () => setTravelerIdentity(s, { op: 'setTraveler', choice: 'random', playerConfirmed: true }, () => { flips++; return coin })
    assert.equal(select().travelerIdentity.name, expected)
    assert.equal(select().travelerIdentity.name, expected)
    assert.equal(flips, 1)
  }
  const f = fixture(t)
  f.call('trpg_save', { op: 'new' }); f.pc('pc')
  const input = { op: 'setTraveler', choice: 'random', playerConfirmed: true }
  const first = f.call('trpg_state', input, { requestId: 'coin' })
  const replay = f.call('trpg_state', input, { requestId: 'coin' })
  assert.equal(replay.replayed, true)
  assert.equal(first.travelerIdentity.name, replay.travelerIdentity.name)
  const repeat = f.call('trpg_state', input)
  assert.equal(repeat.travelerIdentity.name, first.travelerIdentity.name)
  assert.equal(repeat.state.world.known_facts.length, 1)
  assert.equal(f.journal.load().sceneSerial, 0)
  assert.equal(f.journal.load().battleSerial, 0)
})

test('通用事实增删改及批量撤回不能绕过固定身份，整批失败不写档', t => {
  const f = fixture(t)
  f.call('trpg_save', { op: 'new' }); f.pc('pc'); f.choose('空')
  f.call('trpg_state', { op: 'addFact', text: '城门开放' })
  const facts = f.call('trpg_state', { op: 'facts' })
  const expectedRevision = facts.revision
  const before = f.bytes()
  const fact = facts.facts[0].text
  assert.throws(() => f.choose('荧'), /不能更换/)
  assert.throws(() => f.call('trpg_state', { op: 'addFact', text: '【本档事实】旅行者为荧，性别为女' }), /冲突/)
  assert.throws(() => f.call('trpg_state', { op: 'correctFact', factIndex: 1, expectedText: fact, replacement: '旅行者身份尚未确定', reason: '尝试删除' }, { expectedRevision }), /不能删除/)
  assert.throws(() => f.call('trpg_state', { op: 'retractFact', factIndex: 1, expectedText: fact, reason: '尝试删除' }, { expectedRevision }), /不能删除/)
  assert.throws(() => f.call('trpg_state', { op: 'retractFacts', items: [
    { factIndex: 2, expectedText: '城门开放', reason: '普通纠错' },
    { factIndex: 1, expectedText: fact, reason: '尝试删除' },
  ] }, { expectedRevision }), /不能删除/)
  assert.equal(f.bytes(), before)
})

test('旧档只有已知事实时只读恢复，绑定结构化身份不重抽、不改同行关系', t => {
  const f = fixture(t)
  f.journal.commit('legacy', {}, () => {
    const s = newState('solo', 'case', {})
    delete s.world.travelerIdentity; delete s.world.creationComplete
    s.characters.pc = { id: 'pc', type: 'player' }
    s.world.known_facts.push('【本档事实】旅行者为荧，性别为女')
    return { state: s, result: {} }
  }, { create: true })
  const before = f.bytes()
  const load = f.call('trpg_save', { op: 'load' })
  assert.equal(load.creation.travelerIdentity.name, '荧')
  assert.equal(load.creation.travelerIdentity.source, 'legacy')
  assert.equal(f.bytes(), before)
  const s = f.journal.load()
  const result = setTravelerIdentity(s, { op: 'setTraveler', choice: 'random', playerConfirmed: true }, () => { throw Error('不能重抽') })
  assert.equal(result.travelerIdentity.name, '荧')
  assert.equal(s.world.known_facts.length, 1)
})

test('同一多人档共用一个身份；待审核特殊能力不能完成建档', t => {
  const f = fixture(t, 'multi')
  f.call('trpg_save', { op: 'new' })
  f.pc('p1'); f.pc('p2')
  f.call('trpg_char', { op: 'create', id: 'p3', powerType: 'custom', ability: { source: '传承', effect: '辨风', limits: '不能攻击', cost: '集中注意' } })
  f.choose('空')
  assert.throws(() => f.call('trpg_char', { op: 'finalize' }), /特殊能力审核/)
  const approved = f.call('trpg_char', { op: 'approvePower', id: 'p3', mechanic: 'narrative', reason: '仅凭现场风向辨路，无额外数值', playerConfirmed: true })
  assert.equal(approved.creation.step, 'ready')
  assert.equal(f.call('trpg_char', { op: 'finalize' }).creation.complete, true)
  assert.throws(() => f.choose('荧'), /不能更换/)
})

test('回溯分支继承身份与建档状态，不重新问答随机或污染原槽', t => {
  const f = fixture(t)
  f.call('trpg_save', { op: 'new' }); f.pc('pc'); f.choose('荧')
  f.call('trpg_char', { op: 'finalize' })
  const cp = f.call('trpg_save', { op: 'checkpoint', name: '开局就绪', description: '身份为荧，尚未结识' }).checkpoint
  const before = f.bytes()
  f.call('trpg_save', { op: 'branch', checkpointId: cp.id, targetSlot: 'branch', playerConfirmed: true })
  const load = f.runtime.execute({ tool: 'trpg_save', mode: 'solo', slot: 'branch', input: { op: 'load' } })
  assert.equal(load.creation.travelerIdentity.name, '荧')
  assert.equal(load.creation.complete, true)
  assert.equal(load.state.party.traveler.met, false)
  assert.equal(f.bytes(), before)
})
