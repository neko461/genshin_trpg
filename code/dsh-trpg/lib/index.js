import { fileURLToPath } from 'node:url'
import { defineTool } from '@deepseek-ai/dsh-tools'
import { createTools } from './tools.js'
import { Runtime } from '../engine/runtime.js'
import { branchCheckpoint, createCheckpoint, listCheckpoints } from '../engine/checkpoints.js'
import { createUsageMetrics } from './usage-metrics.js'
import { createSessionBindings } from './session-binding.js'
import { releaseInfo } from '../engine/version.js'
export const name = 'genshin_trpg'
export const inject = ['tools', 'userQuestions', 'connection']
export function apply(ctx) {
  const root = process.env.TRPG_ROOT || fileURLToPath(new URL('../../..', import.meta.url))
  const askPlayer = ctx.userQuestions ? (request) => ctx.userQuestions.ask(request) : undefined
  const metrics = createUsageMetrics(root, { enabled: process.env.TRPG_USAGE_LOG !== '0' })
  const sessionBindings = createSessionBindings(root)
  let forkSession
  ctx.inject?.(['sessionController'], (scope) => scope.effect(() => {
    forkSession = (request) => scope.sessionController.fork(request)
    return () => { forkSession = undefined }
  }, 'genshin_trpg: chat fork service'))
  ctx.inject?.(['systemPrompt'], (scope) => scope.systemPrompt.section({
    name: 'genshin-trpg:session-binding',
    order: 100,
    interpolate: false,
    text: ({ agent }) => sessionBindings.prompt(agent?.session),
  }))
  if (typeof ctx.on === 'function') ctx.on('agent/assistant-stream', payload => metrics.observe(payload))
  for (const tool of createTools({ root, askPlayer, sessionBindings, onToolCall: agent => metrics.track(agent) })) ctx.tools.register(defineTool(tool))
  if (ctx.connection?.fetch) {
    const runtime = new Runtime({ root })
    ctx.effect(() => ctx.connection.fetch.register({
      path: '/api/trpg-checkpoints', methods: ['POST'], requestBody: 'buffered',
      fetch: async (request) => {
        try {
          const body = await request.json()
          if (!body || typeof body !== 'object' || Array.isArray(body)) throw new Error('请求必须是JSON对象')
          const { op, mode, slot } = body
          let result
          if (op === 'slots') {
            const slots = runtime.execute({ tool: 'trpg_save', mode, slot: slot || 'dsh_ui', input: { op: 'list' } })
            result = { slots: slots[mode] ?? [], binding: sessionBindings.get(body.sessionId), release: releaseInfo() }
          } else if (op === 'list') result = { checkpoints: listCheckpoints(root, mode, slot) }
          else if (op === 'save') {
            const binding = sessionBindings.get(body.conversation?.sessionId ?? body.sessionId)
            if (binding) sessionBindings.requireSlot(binding, mode, slot)
            result = { checkpoint: createCheckpoint(root, mode, slot, body.name, body.description, body.conversation) }
          } else if (op === 'branch') {
            if (body.playerConfirmed !== true) throw new Error('读取回溯点会切换当前测试槽位，须由玩家明确确认')
            result = branchCheckpoint(root, mode, slot, body.checkpointId, body.targetSlot)
            if (body.openChat === true && result.conversation) {
              try {
                if (!forkSession) throw new Error('当前 DSH 宿主未提供聊天分支服务')
                const child = await forkSession({ ...result.conversation, increaseTitle: true })
                if (child.sessionId === result.conversation.sessionId) throw new Error('DSH 未创建独立的新会话')
                sessionBindings.bind(child.sessionId, mode, result.state.slot)
                result.chatSessionId = child.sessionId
              } catch (error) {
                result.chatWarning = error.message
              }
            }
          }
          else throw new Error('未知存档操作')
          return Response.json({ ok: true, result })
        } catch (error) {
          return Response.json({ ok: false, error: error.message }, { status: 400 })
        }
      },
    }), 'genshin_trpg: save checkpoint route')
  }
}
