import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { Runtime } from '../engine/runtime.js'
import { Journal } from '../engine/journal.js'
import { createTools } from '../lib/tools.js'

function fixture(t, { weapon = '单手剑', element, custom = false, faces = [6, 6], count = 2, enemies, attached } = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'trpg-multi-target-'))
  t.after(() => fs.rmSync(root, { recursive: true, force: true }))
  let draws = 0, serial = 0
  const runtime = new Runtime({ root, d6Source: () => faces[(draws++) % 2], random: () => 0 })
  const call = (tool, input, extra = {}) => runtime.execute({ tool, input, mode: 'solo', slot: 'case', requestId: `m_${++serial}`, ...extra })
  const read = () => call('trpg_save', { op: 'load' }).state
  call('trpg_save', { op: 'new' })
  if (custom) {
    const ability = { source: '天外来客', effect: '短程飞行和有限风元素操控', limits: '短距飞行，战斗仅可用风元素', cost: '元素技按规则消耗能量' }
    call('trpg_char', { op: 'create', id: 'pc', name: '测试者', weapon, powerType: 'custom', ability })
    call('trpg_char', { op: 'approvePower', id: 'pc', mechanic: 'narrative', playerConfirmed: true, reason: '原飞行裁定' })
    const before = read()
    const approval = { op: 'approvePower', id: 'pc', mechanic: 'elemental', element, reason: '确认加入风元素战斗结算' }
    assert.throws(() => call('trpg_char', approval), /玩家/)
    assert.throws(() => call('trpg_char', { ...approval, playerConfirmed: true, element: '时间' }), /有效/)
    assert.deepEqual(read(), before)
    call('trpg_char', { ...approval, playerConfirmed: true })
    const pc = read().characters.pc
    assert.deepEqual(pc.power.proposal, ability)
    assert.equal(pc.power.previousRuling, '原飞行裁定')
    assert.equal(pc.vision, false)
    assert.equal(pc.element, element)
    assert.throws(() => call('trpg_char', { ...approval, playerConfirmed: true, element: '雷' }), /已确认战斗元素/)
  } else {
    call('trpg_char', { op: 'create', id: 'pc', name: '测试者', weapon, ...(element ? { powerType: 'vision', element } : {}) })
  }
  if (count > 2) {
    call('trpg_party', { op: 'traveler', action: 'meet', reason: '已见面' })
    call('trpg_party', { op: 'traveler', action: 'join', reason: '同意同行', playerConfirmed: true })
  }
  call('trpg_scene', { op: 'open', goal: '抵挡并肩冲来的敌人' })
  call('trpg_combat', { op: 'start', enemies: enemies ?? Array.from({ length: count }, (_, i) => ({ id: `e${i + 1}`, template: '丘丘人' })) })
  if (attached) {
    const journal = new Journal(root, 'solo', 'case')
    const s = structuredClone(journal.records().at(-1).after)
    s.battle.enemies.forEach((enemy, i) => { enemy.attached_element = attached[i] })
    s.revision++
    journal.appendRawForTest(s)
  }
  const sweep = (extra = {}, args = {}) => call('trpg_combat_attack', { actor: 'pc', action: 'attack', pattern: 'sweep', targets: ['e1', 'e2'], scopeReason: '两人并肩进入剑刃扫过的近身范围，无遮挡', ...extra }, args)
  return { root, runtime, call, read, sweep, draws: () => draws }
}

test('原有叙事自定义卡可经确认追加一种战斗元素，风技能消耗能量并触发扩散', t => {
  const f = fixture(t, { custom: true, element: '风', count: 1, attached: ['火'] })
  const before = f.read()
  const result = f.call('trpg_combat_attack', { actor: 'pc', target: 'e1', action: 'skill' })
  assert.equal(result.damage.reaction, '扩散')
  assert.ok(result.damage.final > 0)
  assert.equal(result.state.battle.enemies[0].attached_element, null)
  assert.equal(result.state.characters.pc.state.elemental_energy, before.characters.pc.state.elemental_energy - 1)
})

test('横扫共用两个骰面、逐目标扣伤害且只耗一次行动；重试不重复扣血', t => {
  const f = fixture(t), before = f.read()
  const out = f.sweep({}, { requestId: 'sweep_once' })
  assert.equal(f.draws(), 2)
  assert.deepEqual(out.check.dice, [6, 6])
  assert.equal(out.check.breakdown.difficulty, -2)
  assert.deepEqual(out.hits.map(h => h.damage.final), [15, 15])
  assert.deepEqual(out.hits.map(h => h.hp), [5, 5])
  assert.equal(out.state.battle.cursor, before.battle.cursor + 1)
  assert.equal(out.state.battle.acted.pc, 1)
  assert.match(out.publicSummary, /e1.*15.*HP 5/)
  assert.match(out.publicSummary, /e2.*15.*HP 5/)
  const settled = f.read()
  assert.equal(f.sweep({}, { requestId: 'sweep_once' }).replayed, true)
  assert.deepEqual(f.read(), settled)
  assert.equal(f.draws(), 2)
})

test('代价成功先减半武器，再范围折算；大失败无伤害但耗一次行动', t => {
  for (const [faces, tier, damage] of [[[4, 4], 'success_cost', 7], [[1, 1], 'critical_failure', 0]]) {
    const f = fixture(t, { faces })
    const out = f.sweep()
    assert.equal(out.check.tier, tier)
    assert.deepEqual(out.hits.map(h => h.damage.final), [damage, damage])
    assert.equal(out.state.battle.acted.pc, 1)
  }
})

test('范围技按各自附着结算反应，消耗一份能量；未命中不消耗敌方附着', t => {
  for (const faces of [[6, 6], [1, 1]]) {
    const f = fixture(t, { element: '火', faces, attached: ['冰', '雷'], enemies: [{ id: 'e1', template: '史莱姆', element: '冰' }, { id: 'e2', template: '史莱姆', element: '雷' }] })
    const before = f.read()
    const out = f.sweep({ action: 'skill', pattern: 'area' })
    assert.equal(f.draws(), 2)
    assert.equal(out.state.characters.pc.state.elemental_energy, before.characters.pc.state.elemental_energy - 1)
    if (faces[0] === 6) {
      assert.deepEqual(out.hits.map(h => h.damage.reaction), ['融化', '超载'])
      assert.deepEqual(out.hits.map(h => h.damage.final), [27, 21])
    } else {
      assert.deepEqual(out.hits.map(h => h.damage.final), [0, 0])
      assert.deepEqual(out.state.battle.enemies.map(e => e.attached_element), ['冰', '雷'])
    }
  }
})

test('范围技支持三目标但不增加战斗人数预算，持续伤害也折算', t => {
  const f = fixture(t, { element: '火', count: 3, attached: ['草', '草', '草'], enemies: Array.from({ length: 3 }, (_, i) => ({ id: `e${i + 1}`, template: '史莱姆', element: '草' })) })
  const out = f.sweep({ action: 'skill', pattern: 'area', targets: ['e1', 'e2', 'e3'] })
  assert.equal(out.hits.length, 3)
  assert.equal(out.state.characters.pc.state.elemental_energy, 2)
  assert.ok(out.state.battle.enemies.every(e => e.effects[0].damage === 6))
})

test('一次范围扩散按动作前附着快照，调换目标顺序不串连反应或波及未选敌人', t => {
  const finals = []
  for (const targets of [['e1', 'e2'], ['e2', 'e1']]) {
    const f = fixture(t, { element: '风', count: 3, attached: ['火', '水', '冰'] })
    const before = f.read()
    const out = f.sweep({ action: 'skill', pattern: 'area', targets })
    assert.ok(out.hits.every(h => h.damage.reaction === '扩散'))
    assert.equal(out.state.battle.enemies[2].hp, before.battle.enemies[2].hp)
    assert.equal(out.state.battle.enemies[2].attached_element, '冰')
    finals.push(out.state.battle.enemies.map(e => [e.id, e.hp, e.attached_element]))
  }
  assert.deepEqual(finals[0], finals[1])
})

test('非法覆盖参数在掷骰和落档前拒绝，不能重复目标或自填倍率', t => {
  const f = fixture(t)
  const before = f.read()
  for (const patch of [
    { targets: ['e1', 'e1'] }, { targets: ['e1', 'gone'] }, { targets: ['e1'] },
    { targets: ['e1', 'e2', 'e3'] }, { target: 'e1' }, { scopeReason: '' },
    { difficulty: '普通' }, { difficulty: '容易' }, { damageScale: 1 },
    { forceReaction: '融化' }, { action: 'defend' }, { pattern: 'all' },
  ]) {
    assert.throws(() => f.sweep(patch))
    assert.deepEqual(f.read(), before)
  }
  assert.equal(f.draws(), 0)
})

test('弓不能横扫，无元素不能范围技，已有单体入口保持兼容', t => {
  const bow = fixture(t, { weapon: '弓' })
  assert.throws(() => bow.sweep(), /横扫仅限近战/)
  const mundane = fixture(t)
  assert.throws(() => mundane.sweep({ action: 'skill', pattern: 'area' }), /没有已确认的元素能力/)
  const out = mundane.call('trpg_combat_attack', { actor: 'pc', target: 'e1' })
  assert.equal(out.damage.final, 25)
  assert.equal(out.target, 'e1')
  assert.equal(out.hits, undefined)
})

test('协助只作用一次共享检定，减伤按各目标分别计算', t => {
  const f = fixture(t)
  const journal = new Journal(f.root, 'solo', 'case')
  const s = structuredClone(journal.records().at(-1).after)
  s.characters.pc.assist = true
  s.battle.enemies[1].reduction = 10
  s.revision++
  journal.appendRawForTest(s)
  const out = f.sweep()
  assert.equal(out.check.breakdown.circumstance, 1)
  assert.equal(out.state.characters.pc.assist, false)
  assert.deepEqual(out.hits.map(h => h.damage.final), [15, 5])
})

test('多目标玩家提交卡显示全部目标和难度，取消不扣资源，确认仅结算一次', async t => {
  const f = fixture(t, { element: '火' })
  let resolve, question, asks = 0
  const tool = createTools({ root: f.root, askPlayer: request => { asks++; question = request.questions[0]; return new Promise(r => { resolve = r }) } }).find(t => t.name === 'trpg_combat_attack')
  const args = { mode: 'solo', slot: 'case', requestId: 'ui_area', input: { actor: 'pc', action: 'skill', pattern: 'area', targets: ['e1', 'e2'], scopeReason: '已确认的扇形火焰覆盖两名并排敌人' } }
  const before = f.read()
  let pending = tool.execute(args, {})
  assert.match(question.question, /e1、e2/)
  assert.match(question.question, /困难 -2/)
  assert.match(question.question, /伤害×0.6/)
  assert.deepEqual(f.read(), before)
  resolve({ answers: [{ id: args.requestId, selected: ['暂不检定'] }] })
  assert.equal((await pending).cancelled, true)
  assert.deepEqual(f.read(), before)
  pending = tool.execute(args, {})
  resolve({ answers: [{ id: args.requestId, custom: '6,6' }] })
  const out = await pending
  assert.equal(out.hits.length, 2)
  assert.equal(out.state.characters.pc.state.elemental_energy, 2)
  assert.equal((await tool.execute(args, {})).replayed, true)
  assert.equal(asks, 2)
})
