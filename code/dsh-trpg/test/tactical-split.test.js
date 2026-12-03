import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { Runtime } from '../engine/runtime.js'
import { Journal } from '../engine/journal.js'
import { finish, enemyAction, nextRound, playerAction, tacticalSplit } from '../engine/battle.js'
import { battleView } from '../lib/model-output.js'

function fixture(t, { boss = false, hp } = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'trpg-lanes-'))
  t.after(() => fs.rmSync(root, { recursive: true, force: true }))
  let face = 4, draws = 0, serial = 0
  const runtime = new Runtime({ root, d6Source: () => { draws++; return face }, random: () => 0 })
  const call = (tool, input, extra = {}) => runtime.execute({ tool, input, mode: 'solo', slot: 'case', requestId: `lane_${++serial}`, ...extra })
  const read = () => call('trpg_save', { op: 'load' }).state
  call('trpg_save', { op: 'demo' })
  if (hp) call('trpg_apply', { actor: 'traveler', damage: read().characters.traveler.state.hp - hp, reason: '已有伤势' })
  call('trpg_scene', { op: 'open', goal: '牵制敌人保护居民', location: '旧塔' })
  call('trpg_combat', { op: 'start', enemies: boss ? [{ id: 'boss', name: '风魔龙' }] : [{ id: 'e1', template: '丘丘人' }, { id: 'e2', template: '丘丘人' }] })
  const turn = () => { const b = read().battle; return b.order[b.cursor] }
  const advanceAction = () => {
    const current = turn()
    if (current.side === 'enemy') return call('trpg_combat', { op: 'enemy' })
    return call('trpg_combat', { op: 'act', actor: current.id, action: 'defend' })
  }
  const toTraveler = () => { let n = 0; while (turn()?.id !== 'traveler') { assert(n++ < 12); advanceAction() } }
  const endRound = (tool = 'trpg_combat_advance') => {
    let n = 0; while (turn()) { assert(n++ < 12); advanceAction() }
    return call(tool, tool === 'trpg_combat' ? { op: 'advance' } : {})
  }
  const split = (targets = ['e2'], extra = {}) => call('trpg_combat', { op: 'split', actorId: 'traveler', targetIds: targets }, extra)
  const journal = new Journal(root, 'solo', 'case')
  const bytes = () => fs.readFileSync(journal.file, 'utf8')
  return { root, runtime, call, read, turn, advanceAction, toTraveler, endRound, split, journal, bytes,
    face: n => { face = n }, draws: () => draws }
}

test('分线消耗本人行动，真实事务落档；重试、读档与视图保留同一战线', t => {
  const f = fixture(t); f.toTraveler()
  const result = f.split(['e2'], { requestId: 'split_once' })
  assert.equal(result.state.battle.acted.traveler, 1)
  assert.equal(result.state.characters.traveler.inSideLane, true)
  assert.deepEqual(result.state.battle.lanes[0].enemies, ['e2'])
  assert.notEqual(f.turn()?.id, 'traveler')
  const replay = f.split(['e2'], { requestId: 'split_once' })
  assert.equal(replay.replayed, true)
  assert.equal(replay.state.battle.lanes.length, 1)
  const recovered = new Runtime({ root: f.root }).execute({ tool: 'trpg_save', mode: 'solo', slot: 'case', input: { op: 'load' } }).state
  assert.deepEqual(recovered.battle.lanes, result.state.battle.lanes)
  assert.equal(battleView(recovered.battle).sideLanes[0].enemies[0].id, 'e2')
  assert.equal(f.journal.verify().valid, true)
})

test('引开唯一首领立即合流，不清血、不赠胜利、不刷新HP或行动', t => {
  const f = fixture(t, { boss: true }); f.toTraveler()
  const hp = f.read().battle.enemies[0].hp
  const result = f.split(['boss'])
  assert.equal(result.merged, true)
  assert.equal(result.state.battle.enemies[0].hp, hp)
  assert.equal(result.state.battle.over, false)
  assert.deepEqual(result.state.battle.lanes, [])
  assert.equal(result.state.characters.traveler.inSideLane, false)
  assert.equal(result.state.battle.acted.traveler, 1)
})

test('非本人回合、重复目标、部分非法目标与玩家自动分线均原子拒绝', t => {
  const f = fixture(t)
  let before = f.bytes()
  assert.throws(() => f.split(), /当前行动者/)
  assert.throws(() => f.call('trpg_combat', { op: 'split', actorId: 'pc', targetIds: ['e2'] }), /仅用于同行同伴/)
  assert.equal(f.bytes(), before)
  f.toTraveler(); before = f.bytes()
  for (const targets of [[], ['e1', 'e1'], ['e1', 'missing'], ['e1','e2','missing']]) assert.throws(() => f.split(targets))
  assert.equal(f.bytes(), before)
  f.split(); before = f.bytes()
  assert.throws(() => f.split(['e1']))
  assert.equal(f.bytes(), before)
})

test('倒下、重伤、离场、未参战同伴不能分线', t => {
  const f = fixture(t); f.toTraveler()
  for (const kind of ['down', 'injured', 'absent', 'not_in_battle']) {
    const state = structuredClone(f.journal.load())
    if (kind === 'down') state.characters.traveler.state.hp = 0
    if (kind === 'injured') state.characters.traveler.state.status.push('重伤')
    if (kind === 'absent') state.party.traveler.present = false
    if (kind === 'not_in_battle') state.battle.party = state.battle.party.filter(p => p.id !== 'traveler')
    assert.throws(() => tacticalSplit(state, 'traveler', ['e2']))
    assert(!state.battle.enemies.find(e => e.id === 'e2').inSideLane)
  }
})

test('副线成功只扣真实HP，记录骰面并在两轮后合流；重试轮末不重复掷骰', t => {
  const f = fixture(t); f.toTraveler(); f.split()
  const before = f.read().battle.enemies.find(e => e.id === 'e2').hp
  const first = f.endRound()
  assert.deepEqual(first.laneEvents[0].dice, [4,4])
  assert.equal(first.state.battle.enemies.find(e => e.id === 'e2').hp, Math.max(0, before - 15))
  assert.equal(first.state.battle.history.at(-1).lanes[0].roll, 8)
  assert.match(first.publicSummary, /副线/)
  const draws = f.draws()
  const event = f.journal.records().at(-1)
  const replay = f.call('trpg_combat_advance', {}, { requestId: event.requestId })
  assert.equal(replay.replayed, true)
  assert.equal(f.draws(), draws)
  const second = f.endRound('trpg_combat')
  assert.equal(second.laneEvents[0].merged, true)
  assert.deepEqual(second.state.battle.lanes, [])
  assert.equal(second.state.characters.traveler.inSideLane, false)
})

test('副线失败伤害真实落卡，失能后合流且不妨碍仍存活玩家继续', t => {
  const f = fixture(t, { hp: 5 }); f.toTraveler(); f.split(); f.face(1)
  const result = f.endRound()
  assert.equal(result.state.characters.traveler.state.hp, 0)
  assert(result.state.characters.traveler.state.status.includes('重伤'))
  assert.equal(result.laneEvents[0].partyDamage[0].dmg, 5)
  assert.equal(result.laneEvents[0].reason, '同伴失能')
  assert.equal(result.state.battle.over, false)
  assert.equal(result.state.characters.traveler.inSideLane, false)
})

test('主线索敌与攻击、治疗、物品、保护、扩散均不能跨线', t => {
  const f = fixture(t); f.toTraveler(); f.split()
  let s = f.journal.load()
  const e1 = s.battle.enemies.find(e => e.id === 'e1')
  s.battle.cursor = s.battle.order.findIndex(x => x.id === 'e1')
  const hp = s.characters.traveler.state.hp
  const result = enemyAction(s, { d6: () => 6, random: () => 0.99 })
  assert(result.events.every(e => !e.target || e.target === 'pc'))
  assert.equal(s.characters.traveler.state.hp, hp)
  assert(e1.hp > 0)
  s = f.journal.load(); s.battle.cursor = s.battle.order.findIndex(x => x.id === 'pc')
  assert.throws(() => playerAction(s, { actor: 'pc', action: 'attack', target: 'e2' }, {d6:()=>4}), /主战场/)
  assert.throws(() => playerAction(s, { actor: 'pc', action: 'assist', target: 'traveler' }, {d6:()=>4}), /跨线/)
  s.characters.pc.element = '水'
  assert.throws(() => playerAction(s, { actor: 'pc', action: 'heal', target: 'traveler' }, {d6:()=>4}), /跨线/)
  s.characters.pc.derived.three = '悠古的磐岩'
  assert.throws(() => playerAction(s, { actor: 'pc', action: 'guard', target: 'traveler' }, {d6:()=>4}), /跨线/)
  s.characters.pc.element = '风'
  s.battle.enemies.find(e=>e.id==='e1').attached_element = '水'
  s.battle.enemies.find(e=>e.id==='e1').hp = 100
  s.battle.enemies.find(e=>e.id==='e2').attached_element = '火'
  playerAction(s,{actor:'pc',action:'skill',target:'e1'},{d6:()=>4})
  assert.equal(s.battle.enemies.find(e=>e.id==='e2').attached_element,'火')
  f.journal.commit('test_turn', {}, state => { state.battle.cursor = state.battle.order.findIndex(x=>x.id==='pc'); return {state,result:{}} })
  const before = f.bytes()
  assert.throws(() => f.call('trpg_item',{op:'use',actor:'pc',target:'traveler',item:'potion'}),/跨线/)
  assert.equal(f.bytes(),before)
})

test('主线最后敌人倒下强制合流，保留副线敌人HP与既定群攻资格', t => {
  const f = fixture(t); f.toTraveler(); f.split()
  const s = f.journal.load(), b=s.battle
  const e=b.enemies.find(e=>e.id==='e2'), hp=e.hp, eligibility=e.aoeEligible
  b.enemies.find(e=>e.id==='e1').hp=1
  b.cursor=b.order.findIndex(x=>x.id==='pc')
  const result=playerAction(s,{actor:'pc',action:'attack',target:'e1'},{d6:()=>6})
  assert.equal(result.battleOver,false)
  assert.equal(e.hp,hp)
  assert.equal(e.aoeEligible,eligibility)
  assert.equal(s.characters.traveler.inSideLane,false)
  assert.deepEqual(b.lanes,[])
})

test('胜利、战败、撤退与超时均清理所有分线标记，历史HP不伪造', t => {
  const f=fixture(t);f.toTraveler();f.split()
  for(const outcome of ['victory','defeat','retreated','stalemate']) {
    const s=f.journal.load(), hp=s.battle.enemies.find(e=>e.id==='e2').hp
    finish(s,outcome)
    assert(s.battle.party.every(p=>!p.inSideLane))
    assert(s.battle.enemies.every(e=>!e.inSideLane))
    assert.equal(s.characters.traveler.inSideLane,false)
    assert.equal(s.battle.enemies.find(e=>e.id==='e2').hp,hp)
    assert.deepEqual(s.battle.lanes,[])
  }
})

test('全部玩家倒下时立即战败，副线不会自动替玩家继续通关', t => {
  const f=fixture(t);f.toTraveler();f.split()
  const s=f.journal.load();s.characters.pc.state.hp=0
  s.battle.cursor=s.battle.order.length
  const result=nextRound(s,{d6:()=>{throw Error('战败后不应再投副线骰')}})
  assert.equal(result.outcome,'defeat')
  assert.equal(s.characters.traveler.inSideLane,false)
})
