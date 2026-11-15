import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readGuidance } from '../engine/guidance.js'
import { searchLore } from '../engine/lore.js'

test('纳塔章节按需提供入域、界门和还魂条件，其他章节不混入这些规则', () => {
  const local = JSON.stringify(readGuidance({ topic: 'chapter' }, { station: '纳塔' }))
  assert.match(local, /纳塔夜神之国、古名与还魂边界/)
  assert.match(local, /实体进入须有特殊依据/)
  assert.match(local, /古名破碎不由一次比赛败北/)
  assert.match(local, /不自动给玩家复制/)
  assert.doesNotMatch(local, /挪德卡莱人物出场与月之权能阶段/)
  for (const station of ['蒙德', '璃月', '挪德卡莱']) {
    assert.doesNotMatch(JSON.stringify(readGuidance({ topic: 'chapter' }, { station })), /纳塔夜神之国、古名与还魂边界/)
  }
})

test('纳塔玩家资料须在本章实际说明后分别解锁，不预公开深层结局或授予复活能力', () => {
  const state = (index, flags = {}, max = '剧情') => ({ timeline: { index }, world: { flags }, settings: { spoiler_max: max } })
  const lore = (s, query) => searchLore(s, { query }).hits
  const both = { natlan_night_realm_briefed: true, natlan_ancient_name_briefed: true }
  for (const query of ['夜神之国', '古名']) {
    assert.deepEqual(lore(state(5, both), query), [])
    assert.deepEqual(lore(state(6), query), [])
    assert.deepEqual(lore(state(6, both, '公开'), query), [])
  }
  const entry = lore(state(6, { natlan_night_realm_briefed: true }), '夜神之国')
  assert.equal(entry[0].id, 'natlan-night-realm')
  assert.deepEqual(lore(state(6, { natlan_night_realm_briefed: true }), '古名'), [])
  const learned = lore(state(6, both), '古名')
  assert.equal(learned[0].id, 'natlan-ancient-name')
  assert.match(learned[0].text, /相关战争中战死、队伍凯旋并且仪式能够响应/)
  assert.doesNotMatch(JSON.stringify([...entry, ...learned]), /队长.*牺牲|若娜瓦|玛薇卡.*代价|加\d+|HP[＋+]\d/)
  const unchanged = state(6, both)
  const before = structuredClone(unchanged)
  lore(unchanged, '还魂诗')
  assert.deepEqual(unchanged, before)
})
