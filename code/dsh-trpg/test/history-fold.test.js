import { test } from 'node:test'
import assert from 'node:assert/strict'
import { Session } from '@deepseek-ai/dsh-session'
import { createAssistantMessage, createToolResultMessage, createUserMessage } from '@deepseek-ai/dsh-llm'
import { planHistoryFold, createHistoryFolder } from '../lib/history-fold.js'
import { apply } from '../lib/index.js'

function fixture({ name = 'trpg_check', steps = 6 } = {}) {
  const session = Session.create('history_test'), events = []
  const append = session.append.bind(session)
  session.append = (...args) => { const event = append(...args); events.push(event); return event }
  const user = createUserMessage({ source: { kind: 'user' }, content: [{type:'text',text:'我从窗口查看守卫。'}] })
  session.append('user/message', user, {surfaceOp:'append'})
  for (let i=1;i<=steps;i++) {
    session.append('assistant/message', {turn:1,step:i,stream:[],message:createAssistantMessage({source:{provider:'test',model:'test'},content:[
      {type:'text',text:`场景叙事${i}`},{type:'tool-call',id:`c${i}`,name,arguments:'{}'},
    ]})}, {surfaceOp:'append'})
    const value=i===1?{error:'确实失败：'+ '失败依据'.repeat(2000)}:i===2?{cancelled:true,pad:'取消'.repeat(2000)}:{revision:i,state:{notes:['资料'.repeat(5000)]}}
    session.append('tool/result',{turn:1,step:i,message:createToolResultMessage({callId:`c${i}`,isError:i===1,content:[{type:'text',text:JSON.stringify(value)}]})}, {surfaceOp:'append'})
  }
  const query = {readSurface:async()=>({capturedThroughSeq:session.seq-1,events:session.surface.nodes.map(seq=>events.find(e=>e.seq===seq))})}
  const meter = {estimateMessage:message=>Math.ceil(JSON.stringify(message).length/3)}
  return {session,events,query,meter,agent:{session}}
}

test('同一用户回合内超过三轮也折叠，最近三轮原样保留，旧失败/取消不变成功',async()=>{
  const f=fixture(),folder=createHistoryFolder(),before=f.session.deriveMessages()
  const result=await folder.fold({agent:f.agent},f.query,f.meter)
  assert.equal(result.folded,3)
  assert(result.charsRemoved>20000)
  const after=f.session.deriveMessages()
  assert.equal(after.length,before.length)
  assert.deepEqual(after.filter(m=>m.role!=='tool'),before.filter(m=>m.role!=='tool'))
  const tools=after.filter(m=>m.role==='tool'),old=before.filter(m=>m.role==='tool')
  assert.equal(JSON.parse(tools[0].content[0].text).status,'error')
  assert.equal(tools[0].isError,true)
  assert.equal(JSON.parse(tools[1].content[0].text).status,'cancelled')
  for(let i=0;i<6;i++) assert.equal(tools[i].source.callId,old[i].source.callId)
  assert.deepEqual(tools.slice(-3),old.slice(-3))
  assert.equal((await folder.fold({agent:f.agent},f.query,f.meter)).folded,0)
})

test('真实Session替换可回放，原始工具消息和叙事仍留在日志；恢复后不重复折叠',async()=>{
  const f=fixture(),raw=f.events.filter(e=>e.type==='tool/result')
  await createHistoryFolder().fold({agent:f.agent},f.query,f.meter)
  assert.equal(raw[0].data.message.content[0].text.length>1000,true)
  const restored=Session.create('restored_history',f.events)
  assert.deepEqual(restored.deriveMessages(),f.session.deriveMessages())
  assert.equal(f.events.filter(e=>e.type==='tool/result'&&e.surfaceOp==='append').length,6)
  assert.equal(f.events.filter(e=>e.type==='compaction/prune').length,3)
})

test('其它会话不受影响，已通过跑团工具绑定的PTC会话也折叠旧外层结果',async()=>{
  const f=fixture({name:'node_repl_js'}),folder=createHistoryFolder()
  assert.equal((await folder.fold({agent:f.agent},f.query,f.meter)).folded,0)
  folder.track(f.agent)
  assert.equal((await folder.fold({agent:f.agent},f.query,f.meter)).folded,3)
})

test('等待读取时的新增事件、取消或缺少宿主服务均不修改历史',async()=>{
  const f=fixture(),folder=createHistoryFolder(),before=f.session.seq
  const abort=new AbortController();abort.abort()
  await folder.fold({agent:f.agent,signal:abort.signal},f.query,f.meter)
  await folder.fold({agent:f.agent},undefined,f.meter)
  assert.equal(f.session.seq,before)
  const query={readSurface:async()=>{
    const result=await f.query.readSurface()
    f.session.append('user/message',createUserMessage({source:{kind:'user'},content:[{type:'text',text:'稍等'}]}),{surfaceOp:'append'})
    return result
  }}
  assert.equal((await folder.fold({agent:f.agent},query,f.meter)).stale,true)
  assert.equal(f.events.filter(e=>e.type==='compaction/prune').length,0)
})

test('不膨胀短结果、不折叠未完成工具调用，并检查保留轮数',()=>{
  const f=fixture({steps:3})
  assert.equal(planHistoryFold(f.events).length,0)
  assert.throws(()=>planHistoryFold(f.events,0),/正整数/)
  const first=f.events.find(e=>e.type==='tool/result')
  const short={...first,data:{...first.data,message:{...first.data.message,content:[{type:'text',text:'ok'}]}}}
  const later=fixture({steps:6}).events
  const plan=planHistoryFold(later.map(e=>e.type==='tool/result'&&e.data.step===1?short:e))
  assert(!plan.some(p=>p.event.data.step===1))
})

test('真实插件pre-step接线在下一次模型历史读取之前完成折叠',async()=>{
  const f=fixture(),listeners={}
  apply({ effect(){}, tools:{register(){}}, on(){}, inject(deps,callback){
    if(deps.includes('sessionQuery')) callback({sessionQuery:f.query,tokenMeter:f.meter,on(name,handler){listeners[name]=handler}})
  } })
  assert.equal(typeof listeners['agent/pre-step'],'function')
  let called=0
  const decision=await listeners['agent/pre-step']({agent:f.agent},async()=>{
    called++
    assert.equal(JSON.parse(f.session.deriveMessages().filter(m=>m.role==='tool')[0].content[0].text).folded,'trpg-history-fold-v1')
    return {kind:'enter',messages:[]}
  })
  assert.equal(called,1)
  assert.equal(decision.kind,'enter')
})
