import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { Runtime } from '../engine/runtime.js'
import { Journal } from '../engine/journal.js'
import { finish, requireTurn } from '../engine/battle.js'

function fixture(t, enemy = { id: 'e', template: '丘丘人' }) {
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'trpg-join-'))
  t.after(()=>fs.rmSync(root,{recursive:true,force:true}))
  const runtime=new Runtime({root,d6Source:()=>4,random:()=>0})
  let n=0
  const call=(tool,input,extra={})=>runtime.execute({tool,input,mode:'solo',slot:'case',requestId:`join_${++n}`,...extra})
  call('trpg_save',{op:'new'});call('trpg_char',{op:'create',id:'pc',name:'林川'})
  call('trpg_scene',{op:'open',goal:'保护居民',location:'城门'})
  const opened=call('trpg_combat',{op:'start',enemies:[enemy]})
  const journal=new Journal(root,'solo','case')
  const read=()=>call('trpg_save',{op:'load'}).state
  const bytes=()=>fs.readFileSync(journal.file,'utf8')
  const join=(extra={},packet={})=>call('trpg_combat',{op:'join',actorId:'mengde-005',reason:'安柏已在现场，应声加入',...extra},packet)
  const round=()=>{
    let limit=0
    while(true){const b=read().battle,t=b.order[b.cursor];if(!t)break;assert(limit++<15)
      call('trpg_combat',t.side==='enemy'?{op:'enemy'}:{op:'act',actor:t.id,action:'defend'})
    }
    return call('trpg_combat_advance',{})
  }
  return {root,runtime,call,read,bytes,join,round,journal,opened}
}

test('普通NPC真实入场且不改变当前顺序/敌方HP，下轮有独立行动',t=>{
  const f=fixture(t)
  f.call('trpg_party',{op:'support',actor:'pc',npc:'mengde-005',name:'安柏',reason:'已在旁边远程支援'})
  const before=f.read(),result=f.join()
  const s=result.state,b=s.battle,a=s.characters['mengde-005']
  assert.equal(a.name,'安柏');assert.equal(a.element,'火');assert.equal(a.weapon,'弓')
  assert.deepEqual(b.order.slice(0,-1),before.battle.order)
  assert.equal(b.cursor,before.battle.cursor)
  assert.deepEqual(b.enemies,before.battle.enemies)
  assert.equal(b.partyN,before.battle.partyN)
  assert.equal(s.support,null)
  assert(s.scene.members.includes(a.id))
  const probe=f.journal.load();probe.battle.cursor=probe.battle.order.findIndex(x=>x.id===a.id)
  assert.throws(()=>requireTurn(probe,a.id),/下一轮/)
  const next=f.round().state.battle
  assert.deepEqual(next.deferredJoins,[])
  assert(next.order.some(x=>x.id===a.id))
  const recovered=new Runtime({root:f.root}).execute({tool:'trpg_save',mode:'solo',slot:'case',input:{op:'load'}}).state
  assert.equal(recovered.characters[a.id].combatProfile,'standard-reinforcement-v1')
  assert.equal(f.journal.verify().valid,true)
})

test('入场事务幂等，重复入场/未来角色/无依据/过期请求不留半张卡',t=>{
  const f=fixture(t);const before=f.bytes()
  assert.throws(()=>f.join({reason:''}),/依据/)
  assert.throws(()=>f.join({actorId:'fengdan-002'}),/当前阶段/)
  assert.throws(()=>f.join({}, {expectedRevision:0}),/刷新/)
  assert.equal(f.bytes(),before)
  f.join({}, {requestId:'once'})
  assert.equal(f.join({}, {requestId:'once'}).replayed,true)
  const after=f.bytes();assert.throws(()=>f.join(),/已在战斗/)
  assert.equal(f.bytes(),after)
  assert.equal(f.read().battle.party.filter(p=>p.id==='mengde-005').length,1)
})

test('临时角色战后不自动常驻，再次加入保留伤势；首领HP不重算',t=>{
  const f=fixture(t,{id:'boss',name:'风魔龙'}),hp=f.read().battle.enemies[0].hp
  f.join();assert.equal(f.read().battle.enemies[0].hp,hp)
  f.journal.commit('test_finish',{},s=>{s.characters['mengde-005'].state.hp=7;finish(s,'retreated');return{state:s,result:{}}})
  assert(!f.call('trpg_party',{op:'status'}).present.includes('mengde-005'))
  f.call('trpg_combat',{op:'start',enemies:[{id:'new',template:'丘丘人'}]})
  assert(!f.read().battle.party.some(p=>p.id==='mengde-005'))
  assert.equal(f.join().state.characters['mengde-005'].state.hp,7)
})

test('轮末到场不会卡住轮转，未确认同行的旅行者不能凭空加入',t=>{
  const f=fixture(t)
  assert.throws(()=>f.join({actorId:'traveler'}),/同行/)
  let b=f.read().battle
  while(b.cursor<b.order.length){const turn=b.order[b.cursor];f.call('trpg_combat',turn.side==='enemy'?{op:'enemy'}:{op:'act',actor:turn.id,action:'defend'});b=f.read().battle}
  const joined=f.join().state.battle
  assert.equal(joined.cursor,joined.order.length)
  assert.equal(f.call('trpg_combat_advance',{}).state.battle.tick,2)
})

test('支援无需关系阶级，仍要求依据',t=>{
  const f=fixture(t)
  const support={op:'support',actor:'pc',npc:'mengde-005',name:'安柏',reason:'她在现场掩护居民并配合林川'}
  assert.equal(f.call('trpg_party',support).support.id,'mengde-005')
  assert.equal(f.read().characters.pc.relations['mengde-005'],undefined)
  assert.throws(()=>f.call('trpg_party',{...support,reason:''}),/依据/)
})

test('护甲风险提醒不阻止开战，普通元素杂兵不被误报元素盾',t=>{
  const f=fixture(t,{id:'armor',name:'测试冰系护甲敌人',template:'elite-armor',element:'冰'})
  assert.equal(f.opened.warnings[0].kind,'mechanism_solution_required')
  assert.match(f.opened.warnings[0].text,/不等于元素盾/)
  assert.equal(f.read().battle.over,false)
  const ordinary=fixture(t,{id:'slime',name:'测试火史莱姆',template:'minion-elemental',element:'火'})
  assert(!ordinary.opened.warnings?.some(w=>w.kind==='mechanism_solution_required'))
})
