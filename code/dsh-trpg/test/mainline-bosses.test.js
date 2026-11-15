import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { Runtime } from '../engine/runtime.js'
import { Journal } from '../engine/journal.js'
import { listEnemies, resolveEnemy } from '../engine/enemies.js'
import { startCombat } from '../engine/combat.js'
import { enemyProfiles, validateEnemyProfiles } from '../engine/enemy-profiles.js'

const doc = JSON.parse(fs.readFileSync(new URL('../../../light_rule/enemies.json', import.meta.url), 'utf8'))
const bosses = doc.entries.filter(e => e.mainline)

test('七位主线首领索引由正本生成，别名在profile和开战中指向同一对象', () => {
  assert.equal(bosses.length, 7)
  assert.equal(doc.entries.length, 34)
  assert.deepEqual(bosses.map(e => e.id), ['dvalin', 'tartaglia', 'signora', 'all-devouring-narwhal', 'lord-of-eroded-primal-fire', 'rerir', 'dottore-lunar'])
  const index = JSON.parse(fs.readFileSync(new URL('../data/mainline-bosses.json', import.meta.url), 'utf8'))
  assert.deepEqual(index, bosses.map(({ id, name, aliases, element, combatTemplate, mainline }) => ({ id, name, aliases, element, combatTemplate, mainline })))
  assert.equal(listEnemies().filter(e => e.mainline).length, 7)
  for (const boss of bosses) {
    assert.ok(boss.sources.length > 0)
    for (const name of [boss.name, ...boss.aliases]) {
      assert.equal(enemyProfiles({ op: 'profile', query: name }).enemy.id, boss.id)
      for (const input of [{ name }, { template: name }]) {
        const resolved = resolveEnemy(input)
        assert.equal(resolved.name, boss.name)
        assert.equal(resolved.mainline.profileId, boss.id)
        assert.equal(resolved.threat, 3)
        assert.equal(resolved.mainline.objective, boss.mainline.objective)
      }
    }
    const state = startCombat({ soloMode: true, partyN: 1, enemies: [{ name: boss.aliases[0] }] })
    assert.equal(state.enemies[0].mainline.profileId, boss.id)
    assert.equal(state.enemies[0].hp, 110)
    assert.throws(() => startCombat({ enemies: [{ name: boss.name }, { name: '丘丘人' }] }), /预算/)
  }
})

test('旧首领退出敌种检索且不自动归为新首领；查询元数据不会泄露text', () => {
  for (const name of ['急冻树', '无相之雷', '古岩龙蜥', '魔偶剑鬼', '翠翎恐蕈', '铁甲熔火帝皇', '金焰绒翼龙暴君', '重拳出击鸭', '图帕尧的协辅', '望乡的孤狼', '西格德']) {
    assert.equal(enemyProfiles({ op: 'profile', query: name }).enemy, undefined)
    assert.throws(() => resolveEnemy({ name }))
    assert.throws(() => resolveEnemy({ template: name }))
  }
  const result = enemyProfiles({ op: 'search', query: '博士' })
  assert.equal(result.matches.length, 1)
  assert.equal(result.matches[0].id, 'dottore-lunar')
  assert.equal(Object.hasOwn(result.matches[0], 'text'), false)
})

test('主线首领资料拒绝冲突别名、缺失交战目标或缺失来源', () => {
  for (const mutate of [
    d => { d.entries[1].aliases = [d.entries[0].name] },
    d => { d.entries.find(e => e.mainline).mainline.objective = '' },
    d => { d.entries.find(e => e.mainline).sources = [] },
    d => { d.entries[0].aliases = [''] },
  ]) {
    const copy = structuredClone(doc); mutate(copy)
    assert.throws(() => validateEnemyProfiles(copy))
  }
  // 外部调用拿到的说明不能修改全局名录。
  const result = listEnemies().find(e => e.mainline)
  assert.equal(Object.hasOwn(result.mainline, 'adaptation'), false)
  result.mainline.region = '伪造'
  assert.notEqual(resolveEnemy({ name: result.name }).mainline.region, '伪造')
})

function fixture(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'trpg-mainline-boss-'))
  t.after(() => fs.rmSync(root, { recursive: true, force: true }))
  const runtime = new Runtime({ root, d6Source: () => 6, random: () => 0 })
  const call = (tool, input) => runtime.execute({ tool, input, mode: 'solo', slot: 'case' })
  call('trpg_save', { op: 'new' })
  call('trpg_char', { op: 'create', id: 'pc' })
  call('trpg_scene', { op: 'open', goal: '争取净化机会', location: '风龙废墟' })
  return { root, call, journal: new Journal(root, 'solo', 'case') }
}

test('具名首领可持久化恢复，击退不自动净化、杀死NPC或完成章节', t => {
  const f = fixture(t)
  const started = f.call('trpg_combat', { op: 'start', enemies: [{ id: 'boss', name: '风魔龙' }] }).state
  assert.equal(started.battle.enemies[0].hp, 65)
  assert.equal(started.battle.enemies[0].mainline.profileId, 'dvalin')
  const restored = new Runtime({ root: f.root }).execute({ tool: 'trpg_save', input: { op: 'load' }, mode: 'solo', slot: 'case' }).state
  assert.deepEqual(restored.battle, started.battle)
  for (let guard = 0; guard < 30; guard++) {
    const b = f.journal.load().battle
    if (b.over) break
    const turn = b.order[b.cursor]
    if (!turn) f.call('trpg_combat', { op: 'advance' })
    else if (turn.side === 'enemy') f.call('trpg_combat', { op: 'enemy' })
    else f.call('trpg_combat', { op: 'act', actor: turn.id, action: 'attack', target: 'boss', attribute: '体魄' })
  }
  const after = f.journal.load()
  assert.equal(after.battle.outcome, 'victory')
  assert.deepEqual(after.world.flags, started.world.flags)
  assert.equal(after.station, started.station)
  assert.deepEqual(after.scene, started.scene)
})

test('历史首领快照继续读取及行动，不按新名录重算HP或替换敌人', t => {
  const f = fixture(t)
  f.call('trpg_combat', { op: 'start', enemies: [{ id: 'legacy', name: '历史冰系首领', template: 'boss-core', element: '冰' }] })
  f.journal.commit('test_legacy_boss', {}, s => {
    const enemy = s.battle.enemies[0]
    enemy.name = enemy.template = '急冻树'
    enemy.hp = 53
    return { state: s, result: {} }
  })
  const before = f.journal.verify()
  const runtime = new Runtime({ root: f.root, d6Source: () => 6 })
  const call = (tool, input) => runtime.execute({ tool, input, mode: 'solo', slot: 'case' })
  const loaded = call('trpg_save', { op: 'load' }).state
  assert.deepEqual(f.journal.verify(), before)
  assert.equal(loaded.battle.enemies[0].hp, 53)
  assert.equal(loaded.battle.enemies[0].template, '急冻树')
  const turn = loaded.battle.order[loaded.battle.cursor]
  const result = turn.side === 'enemy' ? call('trpg_combat', { op: 'enemy' })
    : call('trpg_combat', { op: 'act', actor: turn.id, action: 'interact', target: 'legacy', attribute: '感知' })
  assert.equal(result.state.battle.enemies[0].name, '急冻树')
  assert.equal(result.state.battle.enemies[0].hp, 53)
  assert.equal(result.state.battle.enemies[0].max_hp, loaded.battle.enemies[0].max_hp)
})
