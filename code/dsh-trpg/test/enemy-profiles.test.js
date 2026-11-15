import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { Runtime } from '../engine/runtime.js'
import { enemyProfiles, validateEnemyProfiles } from '../engine/enemy-profiles.js'
import { resolveEnemy, COMBAT_TEMPLATES } from '../engine/enemies.js'
import { startCombat } from '../engine/combat.js'

const profileFixture = { schemaVersion: 1, entries: [
  { id: 'example-family', name: '示例族群', kind: 'family', text: '只有族群层面的通用描述', combatTemplate: 'minion-melee', element: null, reviewStatus: 'user-draft' },
  { id: 'example-child', name: '示例族群·变体', kind: 'variant', parentId: 'example-family', text: '', combatTemplate: null, element: null, reviewStatus: 'pending' },
] }

test('敌种正本与插件副本逐字一致，变体独立保留text与待确认模板', () => {
  const source = fs.readFileSync(new URL('../../../light_rule/enemies.json', import.meta.url), 'utf8')
  assert.equal(fs.readFileSync(new URL('../data/enemies.json', import.meta.url), 'utf8'), source)
  const doc = validateEnemyProfiles(JSON.parse(source))
  assert.ok(doc.entries.length >= 24)
  assert.ok(doc.entries.every(e => typeof e.text === 'string'))
  assert.notEqual(doc.entries.find(e => e.id === 'fatui-skirmisher').id, doc.entries.find(e => e.id === 'cicin-mage').id)
})

test('搜索只给候选元数据，单条读取不拼接外观或继承家族描述', () => {
  const found = enemyProfiles({ op: 'search', query: '示例族群' }, profileFixture)
  assert.equal(found.matches.length, 2)
  assert.ok(found.matches.every(e => !Object.hasOwn(e, 'text')))
  const variant = enemyProfiles({ op: 'profile', id: 'example-child' }, profileFixture)
  assert.equal(variant.enemy.text, '')
  assert.equal(variant.template, null)
  assert.match(variant.notice, /不继承父类外观/)
  const family = enemyProfiles({ op: 'profile', query: '示例族群' }, profileFixture)
  assert.equal(family.enemy.kind, 'family')
  assert.equal(family.enemy.text, profileFixture.entries[0].text)
  const missing = enemyProfiles({ op: 'profile', query: '不存在的敌种' })
  assert.equal(missing.enemy, undefined)
  assert.match(missing.notice, /不能.*自动归入/)
})

test('敌种查询拒绝路径、外传正文与模板覆盖，资料引用必须有效', () => {
  for (const extra of [{ file: '../secret' }, { path: '../secret' }, { text: '伪造' }, { combatTemplate: 'boss-core' }, { id: '../secret' }, { limit: 100 }]) {
    assert.throws(() => enemyProfiles({ op: 'profile', query: '丘丘人', ...extra }))
  }
  const base = { id: 'example', name: '示例', text: '', kind: 'enemy', combatTemplate: 'bad', element: null, reviewStatus: 'pending' }
  assert.throws(() => validateEnemyProfiles({ schemaVersion: 1, entries: [base] }), /不存在的战斗模板/)
  assert.throws(() => validateEnemyProfiles({ schemaVersion: 1, entries: [{ ...base, combatTemplate: null, parentId: 'gone' }] }), /parentId/)
})

test('同一中性模板可以保留不同实际敌名，数值不叠加且不获得默认元素', () => {
  const enemies = ['对象甲', '对象乙'].map(name => ({ name, template: 'elite-armor' }))
  const battle = startCombat({ partyN: 1, enemies })
  assert.deepEqual(battle.enemies.map(e => e.name), ['对象甲', '对象乙'])
  assert.deepEqual(battle.enemies.map(e => e.template), ['elite-armor', 'elite-armor'])
  assert.deepEqual(battle.enemies.map(e => e.hp), [40, 40])
  assert.ok(battle.enemies.every(e => e.element === null && e.mechanic === '护甲'))
  for (const template of Object.keys(COMBAT_TEMPLATES)) assert.throws(() => resolveEnemy({ template }), /实际敌人name/)
  assert.throws(() => resolveEnemy({ name: '示例', template: 'minion-elemental' }), /指定实际元素/)
  assert.equal(resolveEnemy({ name: '示例', template: 'boss-core', element: '雷' }).element, '雷')
  assert.equal(resolveEnemy({ name: '风魔龙' }).element, '风')
})

test('未建档可读敌种与中性模板，开战仍通过原事务与预算校验', t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'trpg-enemy-profile-'))
  t.after(() => fs.rmSync(root, { recursive: true, force: true }))
  const runtime = new Runtime({ root, d6Source: () => 4 })
  const call = (tool, input) => runtime.execute({ tool, input, mode: 'solo', slot: 'case' })
  assert.equal(call('trpg_combat', { op: 'profile', query: '野伏众' }).enemy.name, '野伏众')
  assert.ok(call('trpg_combat', { op: 'roster' }).templates.some(e => e.id === 'elite-armor'))
  assert.deepEqual(fs.readdirSync(root), [])
  call('trpg_save', { op: 'new' })
  call('trpg_char', { op: 'create', id: 'pc' })
  call('trpg_scene', { op: 'open', goal: '应对现场敌人' })
  const input = { op: 'start', enemies: [{ name: '本团具名敌人', template: 'elite-core' }] }
  const result = call('trpg_combat', input)
  assert.equal(result.state.battle.enemies[0].name, '本团具名敌人')
  assert.equal(result.state.battle.enemies[0].hp, 30)
  const loaded = new Runtime({ root }).execute({ tool: 'trpg_save', mode: 'solo', slot: 'case', input: { op: 'load' } })
  assert.equal(loaded.state.battle.enemies[0].template, 'elite-core')
})
