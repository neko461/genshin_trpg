import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { Runtime } from '../engine/runtime.js'
import { Journal } from '../engine/journal.js'
import { createTools } from '../lib/tools.js'
import { newState } from '../engine/campaign.js'
import { openScene } from '../engine/scene.js'

function fixture(t, { faces = [4, 4] } = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'trpg-scene-final-'))
  t.after(() => fs.rmSync(root, { recursive: true, force: true }))
  let rolled = 0, serial = 0
  const runtime = new Runtime({ root, d6Source: () => faces[rolled++ % faces.length] })
  const call = (tool, input, extra = {}) => runtime.execute({ tool, input, mode: 'solo', slot: 'case', requestId: `scene_${++serial}`, ...extra })
  call('trpg_save', { op: 'new' })
  call('trpg_char', { op: 'create', id: 'pc', name: '林川', powerType: 'mundane', attributes: { 体魄: 1, 灵巧: 1, 心智: 0, 感知: 2, 交涉: 0, 意志: -1 }, tags: [{ name: '熟悉道路', modifier: 1 }] })
  const journal = new Journal(root, 'solo', 'case')
  const read = () => call('trpg_save', { op: 'load' }).state
  const bytes = () => fs.readFileSync(journal.file, 'utf8')
  const open = (extra = {}) => call('trpg_scene', { op: 'open', goal: '救出被困居民', location: '旧塔', ...extra })
  return { root, runtime, call, journal, read, bytes, open, rolled: () => rolled }
}

test('正式工具只投一次2d6，修正读卡；动作成功、后果与场景目标独立', t => {
  const f = fixture(t)
  f.open({ clockName: '守卫逼近', clockMax: 4, clockCurrent: 1 })
  f.call('trpg_item', { op: 'grant', items: [{ id: 'potion', type: '药剂', quantity: 1 }], sourceId: 'starting_potion', reason: '已有药剂' })
  const before = f.read()
  const result = f.call('trpg_check', { actor: 'pc', attribute: '感知', tag: '熟悉道路', purpose: '发现破窗入口',
    attributeMod: 99, tagMod: 99, gearMod: 99, goalOutcome: 'failure', goalAchieved: true,
    consequences: ['发现入口时惊动了守卫', '叙事记录：需要消耗一瓶药剂'], clockAdvance: 20 })
  assert.equal(f.rolled(), 2)
  assert.equal(result.check.total, 11)
  assert.equal(result.check.tier, 'success')
  assert.equal(result.check.actor, 'pc')
  assert.deepEqual(result.check.helpers, [])
  assert.equal(result.clock.current, 2, '单次检定最多推进一格')
  assert.equal(result.state.scene.goalAchieved, false)
  assert.equal(result.state.scene.checks.length, 1)
  assert.equal(result.state.scene.consequences.length, 2)
  assert.deepEqual(result.state.inventory, before.inventory, '叙事后果不冒充物品扣除')
  assert.match(result.publicSummary, /11，成功/)
  const closed = f.call('trpg_scene', { op: 'close', goalAchieved: true, summary: '居民沿窗口脱困', consequences: ['居民已安全离开'] })
  assert.equal(closed.goalAchieved, true)
  assert.equal(closed.state.scene.consequences.at(-1), '居民已安全离开')
  const restored = new Runtime({ root: f.root }).execute({ tool: 'trpg_save', mode: 'solo', slot: 'case', input: { op: 'load' } })
  assert.equal(restored.state.scene.goalAchieved, true)
  assert.deepEqual(restored.state.scene.consequences, closed.consequences)
  assert.equal(restored.integrity.valid, true)
})

test('代价成功保留达成动作的档位，大成功也不会代替GM完成整个目标', t => {
  const f = fixture(t)
  f.open()
  const cost = f.call('trpg_check', { actor: 'pc', attribute: '心智', purpose: '辨认门锁结构', consequences: ['耗费了一段时间'] })
  assert.equal(cost.check.tier, 'success_cost')
  assert.equal(cost.state.scene.goalAchieved, false)
  assert.equal(cost.clock.current, 0, '没有声明推进就不自动增加危机')
  const other = new Runtime({ root: f.root, d6Source: () => 6 })
  const critical = other.execute({ tool: 'trpg_check', mode: 'solo', slot: 'case', requestId: 'critical', input: { actor: 'pc', purpose: '成功打开窗户', clockAdvance: 1 } })
  assert.equal(critical.check.tier, 'critical_success')
  assert.equal(critical.state.scene.goalAchieved, false)
  const closed = f.call('trpg_scene', { op: 'close', goalAchieved: false, summary: '居民尚未脱困，转到外墙继续救援' })
  assert.equal(closed.goalAchieved, false)
})

test('非检定推进可到满钟；同一requestId只落档一次且不投骰、不刷恢复', t => {
  const f = fixture(t)
  f.call('trpg_apply', { actor: 'pc', damage: 20, energy: -2, reason: '已有旅途消耗' })
  f.open({ clockName: '毒气蔓延', clockMax: 3 })
  const before = f.read()
  const input = { op: 'advanceClock', amount: 2, reason: '等待守卫换班耗时' }
  const first = f.call('trpg_scene', input, { requestId: 'wait' })
  const replay = f.call('trpg_scene', input, { requestId: 'wait' })
  assert.equal(replay.replayed, true)
  assert.equal(replay.state.scene.clock.current, 2)
  assert.equal(first.state.scene.consequences.length, 1)
  assert.equal(f.read().scene.consequences.length, 1)
  const full = f.call('trpg_scene', { op: 'advanceClock', amount: 10, reason: '烟雾扩散至房间' })
  assert.equal(full.clock.current, 3)
  assert.match(full.warning, /危机爆发/)
  assert.equal(f.rolled(), 0)
  const closed = f.call('trpg_scene', { op: 'close', summary: '转移到塔外应对' })
  assert.equal(closed.energyRestored, false)
  assert.deepEqual(closed.state.characters.pc.state, before.characters.pc.state)
  assert.throws(() => f.call('trpg_scene', { op: 'advanceClock', reason: '不应修改已关闭场景' }), /先打开/)
})

test('第四次仍走真实玩家卡；预检和取消不推进危机或重复后果', async t => {
  const f = fixture(t)
  f.open({ clockName: '巡逻靠近', clockMax: 3, clockCurrent: 1 })
  for (const purpose of ['查看门口', '检查侧窗', '倾听屋内动静']) f.call('trpg_check', { actor: 'pc', purpose })
  let resolveAnswer, question, asked = 0
  const tool = createTools({ root: f.root, askPlayer: request => {
    question = request; asked++; return new Promise(resolve => { resolveAnswer = resolve })
  } }).find(x => x.name === 'trpg_check')
  const input = { actor: 'pc', attribute: '感知', purpose: '检查屋顶通风口', consequences: ['通风口发出声响'], clockAdvance: 1 }
  const args = { mode: 'solo', slot: 'case', requestId: 'fourth_card', input }
  const before = f.bytes()
  const pending = tool.execute(args, {})
  assert.equal(f.bytes(), before)
  assert.match(question.questions[0].question, /1推进至2\/3/)
  resolveAnswer({ answers: [{ id: args.requestId, selected: ['再做准备'] }] })
  assert.equal((await pending).cancelled, true)
  assert.equal(f.bytes(), before)
  const retry = tool.execute(args, {})
  resolveAnswer({ answers: [{ id: args.requestId, custom: '6,6' }] })
  const result = await retry
  assert.equal(result.check.tier, 'critical_success')
  assert.equal(result.state.scene.checks.length, 4)
  assert.equal(result.clock.current, 2)
  assert.equal(result.state.scene.consequences.length, 1)
  assert.match(result.warning, /可以继续/)
  assert.equal((await tool.execute(args, {})).replayed, true)
  assert.equal(asked, 2)
})

test('旧档只读加载不迁移；第一次关场或推进兼容缺失字段且保留历史', t => {
  const f = fixture(t)
  f.journal.commit('legacy_scene', {}, state => {
    state.scene = { id: 'S1', goal: '旧档救援', location: '旧塔', checks: [], closed: false,
      outcome: null, members: ['pc'], progress: false }
    return { state, result: {} }
  })
  const before = f.bytes()
  f.read()
  assert.equal(f.bytes(), before)
  const advanced = f.call('trpg_scene', { op: 'advanceClock', reason: '旧档继续时确有时间流逝' })
  assert.equal(advanced.clock.current, 1)
  assert.equal(advanced.clock.max, 3)
  assert.deepEqual(advanced.clock.triggeredEvents, [])
  assert.equal(advanced.state.scene.consequences.length, 1)
  assert(f.bytes().startsWith(before))
  f.call('trpg_scene', { op: 'close', goalAchieved: false })
  assert.equal(f.journal.verify().valid, true)
})

test('错误后果/协助/能力资格仍拒绝，失败不留下半次投骰或场景状态', t => {
  const f = fixture(t)
  f.open()
  const before = f.bytes()
  assert.throws(() => f.call('trpg_check', { actor: 'pc', helpers: ['不存在的队员'] }), /协助者无效/)
  assert.throws(() => f.call('trpg_check', { actor: 'pc', tag: '虚构加值' }))
  assert.throws(() => f.call('trpg_check', { actor: 'pc', consequences: [{ text: '错误形状' }] }), /叙事后果/)
  assert.throws(() => f.call('trpg_scene', { op: 'close', goalAchieved: 'true' }), /布尔值/)
  assert.equal(f.bytes(), before)
  assert.equal(f.rolled(), 0)
  f.call('trpg_apply', { actor: 'pc', addStatus: ['重伤'], reason: '已有重伤事实' })
  const injured = f.bytes()
  assert.throws(() => f.call('trpg_check', { actor: 'pc', clockAdvance: 1 }), /重伤/)
  assert.equal(f.bytes(), injured)
})

test('危机钟与目标/后果随完整回溯分支保留，不污染原槽', t => {
  const f = fixture(t)
  f.open({ clockName: '水位上涨', clockMax: 5, clockCurrent: 2 })
  f.call('trpg_check', { actor: 'pc', purpose: '检查排水口', clockAdvance: 1, consequences: ['发现排水口堵塞'] })
  const checkpoint = f.call('trpg_save', { op: 'checkpoint', name: '救援途中' }).checkpoint
  const before = f.bytes()
  f.call('trpg_save', { op: 'branch', checkpointId: checkpoint.id, targetSlot: 'restored', playerConfirmed: true })
  const restored = f.runtime.execute({ tool: 'trpg_save', mode: 'solo', slot: 'restored', input: { op: 'load' } }).state
  assert.equal(restored.scene.clock.current, 3)
  assert.equal(restored.scene.clock.max, 5)
  assert.equal(restored.scene.goalAchieved, false)
  assert.deepEqual(restored.scene.consequences, ['发现排水口堵塞'])
  assert.equal(f.bytes(), before)
})

test('开局危机钟按最终稿默认与上限处理，不影响战役初始状态', () => {
  const s = newState('solo', 'scene_defaults', {})
  assert.equal(s.scene, null)
  assert.equal(openScene({ goal: '安静交谈', clockMax: -1, clockCurrent: -2 }).clock.current, 0)
  const clock = openScene({ goal: '抵挡风暴', clockMax: 4, clockCurrent: 9 }).clock
  assert.equal(clock.current, 4)
  assert.equal(clock.max, 4)
})
