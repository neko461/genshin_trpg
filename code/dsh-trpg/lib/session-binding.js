import fs from 'node:fs'
import path from 'node:path'
import { createHash } from 'node:crypto'
import { safeId } from '../engine/journal.js'

function bindingPath(root, sessionId) {
  const key = createHash('sha256').update(sessionId).digest('hex')
  return path.join(root, 'save', 'session-bindings', key + '.json')
}

export function createSessionBindings(root) {
  const progress = new WeakMap()
  function get(sessionId) {
    if (typeof sessionId !== 'string' || !sessionId) return null
    let body
    try {
      body = JSON.parse(fs.readFileSync(bindingPath(root, sessionId), 'utf8'))
    } catch (error) {
      if (error.code === 'ENOENT') return null
      throw new Error('无法读取本会话的跑团槽位绑定。请修复绑定后再继续。', { cause: error })
    }
    if (!['solo', 'multi'].includes(body?.mode)) throw new Error('跑团会话绑定的模式无效')
    safeId(body.slot, '绑定槽位')
    return body
  }

  function bind(sessionId, mode, slot) {
    if (typeof sessionId !== 'string' || !sessionId) throw new Error('DSH 未返回新会话编号')
    if (!['solo', 'multi'].includes(mode)) throw new Error('跑团会话绑定的模式无效')
    safeId(slot, '绑定槽位')
    const file = bindingPath(root, sessionId)
    fs.mkdirSync(path.dirname(file), { recursive: true })
    fs.writeFileSync(file, JSON.stringify({ mode, slot }) + '\n', { flag: 'wx', flush: true })
  }

  function recoveryState(session) {
    let state = progress.get(session)
    if (!state) {
      state = { scanned: 0, summary: -1, loaded: null }
      progress.set(session, state)
    }
    // DSH logs a summary when it replaces part of the conversation context.
    // Scan only newly added events after the first tool call or system prompt.
    if (typeof session.eventAt === 'function' && Number.isSafeInteger(session.seq)) {
      const end = session.seq
      for (let seq = end - 1; seq >= state.scanned; seq--) {
        const event = session.eventAt(seq)
        if (event?.type === 'compaction/summary' || event?.type === 'compaction/prune') {
          state.summary = seq
          break
        }
      }
      state.scanned = end
    }
    return state
  }

  function requireSlot(binding, mode, slot) {
    if (mode !== binding.mode || slot !== binding.slot) {
      throw new Error(`本会话已绑定 ${binding.mode}/${binding.slot}。请使用该槽位；本次操作未执行。`)
    }
  }

  function prompt(session) {
    const binding = get(session?.id)
    if (!binding) return ''
    const state = recoveryState(session)
    const target = `mode:"${binding.mode}",slot:"${binding.slot}"`
    const recovery = state.loaded !== state.summary
      ? `开场或上下文压缩后，先用 trpg_save(${target},input:{op:"load"}) 取得完整状态、核心规则和当前章节指引，再叙事或执行行动。`
      : '继续沿用该槽位及最近读取的状态。'
    return `本 DSH 会话已绑定跑团槽位 ${target}。历史聊天里的旧槽位仅作回溯依据。\n${recovery}`
  }

  function beforeTool(session, tool, args) {
    const binding = get(session?.id)
    if (!binding) return null
    requireSlot(binding, args.mode, args.slot)
    if (tool === 'trpg_save' && args.input.op === 'version') return null
    const load = tool === 'trpg_save' && args.input.op === 'load'
    if (tool === 'trpg_save' && ['new', 'demo', 'branch'].includes(args.input.op)) {
      throw new Error('本会话已有绑定存档。请在新会话开档，或用界面读取回溯点创建新分支。')
    }
    const state = recoveryState(session)
    if (state.loaded === state.summary) return null
    if (!load) throw new Error(`请先调用 trpg_save load 读取已绑定的 ${binding.mode}/${binding.slot}，再继续。`)
    return () => { state.loaded = state.summary }
  }

  return { bind, get, prompt, beforeTool, requireSlot }
}
