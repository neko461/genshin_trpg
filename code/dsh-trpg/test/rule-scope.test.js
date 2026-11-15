import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { Runtime } from '../engine/runtime.js'
import { startCombat } from '../engine/combat.js'
import { enemyAction, nextRound } from '../engine/battle.js'
import { ruleReference } from '../engine/rule-reference.js'

const repoRoot = fileURLToPath(new URL('../../../', import.meta.url))

function readDoc(rel) {
  return fs.readFileSync(path.join(repoRoot, rel), 'utf8')
}

function fixture(t, { withTraveler = false, d6 = 4 } = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'trpg-rule-scope-'))
  t.after(() => fs.rmSync(root, { recursive: true, force: true }))
  const r = new Runtime({ root, d6Source: () => d6, random: () => 0 })
  let n = 0
  const call = (tool, input, extra = {}) => r.execute({ tool, mode: 'solo', slot: 'case', input, requestId: `s_${++n}`, ...extra })
  const read = () => call('trpg_save', { op: 'load' }).state
  call('trpg_save', { op: 'new' })
  call('trpg_char', { op: 'create', id: 'pc', name: '测试者' })
  if (withTraveler) {
    call('trpg_party', { op: 'traveler', action: 'meet', reason: '测试实际见面' })
    call('trpg_party', { op: 'traveler', action: 'join', playerConfirmed: true, reason: '玩家同意同行' })
  }
  const open = () => call('trpg_scene', { op: 'open', goal: '测试', location: '林地', safe: true })
  return { root, r, call, read, open }
}

test('单人档首领HP只按本场战斗名单有无旅行者判定：独行65/同行110，不按具名区分', t => {
  for (const [withTraveler, expected] of [[false, 65], [true, 110]]) {
    const f = fixture(t, { withTraveler })
    f.open()
    const started = f.call('trpg_combat', { op: 'start', enemies: [{ id: 'dvalin', name: '风魔龙' }] }).battle
    assert.equal(started.enemies[0].max_hp, expected)
    assert.equal(started.enemies[0].mainline.profileId, 'dvalin')
    assert.deepEqual(started.soloScaling, { mode: withTraveler ? 'accompanied' : 'independent', bossHp: expected })
  }
})

test('首领HP开战锁定：战斗中禁止增删队伍，离场不改变已开战max_hp', t => {
  const f = fixture(t, { withTraveler: true })
  f.open()
  const started = f.call('trpg_combat', { op: 'start', enemies: [{ id: 'dvalin', name: '风魔龙' }] }).battle
  assert.equal(started.enemies[0].max_hp, 110)
  assert.throws(() => f.call('trpg_party', { op: 'traveler', action: 'leave', reason: '战中尝试离队' }), /战斗中/)
  const after = f.read()
  assert.equal(after.battle.enemies[0].max_hp, 110)
  assert.equal(after.battle.soloScaling.mode, 'accompanied')
})

test('群攻：全体敌方合计每轮最多一次；多个群攻敌人只留一个资格；持有者失去资格后不转移', t => {
  const base = { partyN: 1, soloMode: false, party: [{ id: 'pc', initiative: 1 }], enemies: [{ name: '丘丘暴徒' }, { name: '丘丘暴徒' }] }
  const state = startCombat(base)
  const eligible = state.enemies.filter(e => e.aoeEligible)
  assert.equal(eligible.length, 1)
  assert.equal(eligible[0].id, 'enemy_1')
  assert.equal(state.enemies[1].aoe, null)
  assert.equal(state.enemies[1].attacksPerRound, 1)
  // 资格持有者失去行动能力：资格不转移（没有重分配路径，剩余敌人仍是单体）
  state.enemies[0].hp = 0
  assert.equal(state.enemies.filter(e => e.aoeEligible).length, 1)
  assert.equal(state.enemies[1].aoeEligible, false)
  assert.equal(state.enemies[1].aoe, null)
})

test('群攻可跨轮重复使用（不是整场一次）：同一蓄力首领两轮群攻各一次', t => {
  const f = fixture(t, { d6: 2 })
  f.open()
  f.call('trpg_combat', { op: 'start', enemies: [{ id: 'elite', template: 'elite-charge', name: '测试蓄力劲敌' }] })
  const aoeKinds = []
  for (let round = 0; round < 4; round++) {
    const b = f.read().battle
    if (b.over) break
    if (b.order[b.cursor]?.side === 'party') f.call('trpg_combat_attack', { actor: 'pc', action: 'defend' })
    for (let guard = 0; guard < 4; guard++) {
      const cur = f.read().battle
      if (cur.over || cur.order[cur.cursor]?.side !== 'enemy') break
      const out = f.call('trpg_combat', { op: 'enemy' })
      for (const e of out.events ?? []) if (e.kind === 'aoe') aoeKinds.push(e.telegraph ? 'telegraph' : 'aoe')
    }
    const now = f.read().battle
    if (now.over) break
    f.call('trpg_combat_advance', {})
  }
  assert.ok(aoeKinds.filter(k => k === 'aoe').length >= 2, `应能跨轮多次群攻，实际事件：${aoeKinds.join(',')}`)
})

test('trpg_rules combat 暴露首领HP与群攻频率权威口径', t => {
  const ref = ruleReference('combat', 'test')
  assert.deepEqual(ref.soloBossHp, { independent: 65, accompanied: 110 })
  assert.match(ref.aoeFrequency.limit, /每轮最多一次/)
  assert.deepEqual(ref.aoeFrequency.excludes, ['每名敌人每轮一次', '整场战斗仅一次'])
})

test('称号：旅行者认可与自机持续称号可并存，均按贡献归属且不重复', t => {
  const f = fixture(t)
  const travelerFact = '旅行者净化特瓦林，骑士团公开致谢并授予“风灾协助者”。'
  const pcFact = '冒险家无名在旧哨塔掩护救援，清泉镇居民当面致谢并称他“护路的剑客”。'
  f.call('trpg_state', { op: 'addFact', text: travelerFact })
  f.call('trpg_state', { op: 'addFact', text: pcFact })
  const award = (subject, title, factIndex, expectedText) => f.call('trpg_state', {
    op: 'awardHonor', subject, station: '蒙德', title, issuer: subject === 'traveler' ? '西风骑士团' : '清泉镇居民',
    recognition: subject === 'traveler' ? 'official' : 'public',
    deed: subject === 'traveler' ? '净化特瓦林' : '掩护救援',
    channels: subject === 'traveler' ? ['骑士团公开通告'] : ['居民口口相传'],
    evidence: [{ factIndex, expectedText }],
  }, { expectedRevision: f.read().revision })
  award('traveler', '风灾协助者', 1, travelerFact)
  award('pc', '护路的剑客', 2, pcFact)
  assert.equal(f.call('trpg_state', { op: 'honors', subject: 'traveler' }).honors.length, 1)
  assert.equal(f.call('trpg_state', { op: 'honors', subject: 'pc' }).honors.length, 1)
  assert.throws(() => award('pc', '护路的剑客', 2, pcFact), /已有称号/)
})

test('现行文档口径一致：群攻/首领HP/身份阶段/自机称号，且主线正本与运行副本逐字一致', t => {
  const stat = readDoc('docs/rules/finalized-stat-rules-v1.0.md')
  assert.match(stat, /全体敌方合计每轮最多一次/)
  assert.match(stat, /独行（旅行者不在本场战斗名单）：首领 HP = \*\*65\*\*/)
  assert.match(stat, /旅行者实际参战）：首领 HP = \*\*110\*\*/)
  assert.match(readDoc('light_rule/enemy_setting.md'), /不补发、不转移/)
  assert.match(readDoc('code/dsh-trpg/prompt/gm-core.md'), /独行65、旅行者实际参战110/)
  assert.match(readDoc('code/dsh-trpg/prompt/gm-system.md'), /全体敌方合计每轮最多一次/)
  const gates = readDoc('docs/rules/information-gates-and-reveal.md')
  assert.match(gates, /未解锁/)
  assert.match(gates, /温迪/)
  assert.match(readDoc('docs/rules/rule-authority-and-scope.md'), /历史发布包/)
  const mainlineDocs = readDoc('docs/rules/mainline-rules.md')
  const mainlinePrompt = readDoc('code/dsh-trpg/prompt/mainline-rules.md')
  assert.equal(mainlineDocs, mainlinePrompt, '主线正本与运行副本必须逐字一致')
  assert.match(mainlineDocs, /自机称号可以并存/)
})


test('群攻持有者暂时被冻结：本轮群攻跳过，下一轮恢复，不永久撤销资格', t => {
  const f = fixture(t)
  f.open()
  f.call('trpg_combat', { op: 'start', enemies: [{ id: 'dvalin', name: '风魔龙' }] })
  // 使用隔离测试存档的状态快照注入冻结，以验证敌方结算，不改真实存档。
  const s = f.read(), b = s.battle, e = b.enemies[0]
  const enemyIndex = b.order.findIndex(x => x.side === 'enemy')
  b.cursor = enemyIndex
  e.runtime.frozen = true
  const rng = { d6: () => 1, random: () => 0 }
  const first = enemyAction(s, rng)
  assert.ok(first.events.some(x => x.kind === 'aoe' && x.skipped === '冻结'))
  assert.equal(e.aoeEligible, true)
  b.cursor = b.order.length
  nextRound(s)
  b.cursor = enemyIndex
  const second = enemyAction(s, rng)
  assert.ok(second.events.some(x => x.kind === 'aoe' && !x.skipped && !x.telegraph))
})
