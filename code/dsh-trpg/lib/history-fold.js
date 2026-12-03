const MARKER = 'trpg-history-fold-v1'
const ownCall = block => block.type === 'tool-call' && (/trpg_/.test(block.name) || /trpg_/.test(block.arguments ?? ''))
const textOf = message => message.content.filter(b => b.type === 'text').map(b => b.text).join('\n')
const parse = text => { try { return JSON.parse(text) } catch { return null } }
const gameResult = event => {
  if (event.type !== 'tool/result') return false
  const value = parse(textOf(event.data.message))
  return value?.folded === MARKER || value?.view === 'trpg-model-v1' || value?.delta?.format === 'trpg-state-delta-v1'
}

export function planHistoryFold(events, keepRounds = 3) {
  if (!Number.isInteger(keepRounds) || keepRounds < 1) throw Error('keepRounds须为正整数')
  const calls = new Map(), rounds = [], seen = new Set()
  for (const event of events) {
    if (!['assistant/message', 'tool/result'].includes(event.type)) continue
    const key = `${event.data.turn}:${event.data.step}`
    if (!seen.has(key)) { seen.add(key); rounds.push(key) }
    for (const block of event.data.message.content) if (block.type === 'tool-call') calls.set(block.id, block.name)
  }
  const recent = new Set(rounds.slice(-keepRounds)), plan = []
  for (const event of events) {
    if (event.type !== 'tool/result' || recent.has(`${event.data.turn}:${event.data.step}`)) continue
    const message = event.data.message, value = parse(textOf(message))
    if (value?.folded === MARKER) continue
    const summary = { folded: MARKER, status: message.isError || value?.ok === false || value?.success === false || value?.error ? 'error' : value?.cancelled ? 'cancelled' : 'completed',
      tool: calls.get(message.source.callId) ?? 'tool',
      note: '历史工具结果已折叠，非当前状态；需要事实/数值时先trpg_save load或recap，规则按需guidance读取。' }
    for (const key of ['revision', 'eventId']) if (typeof value?.[key] === 'number' || typeof value?.[key] === 'string') summary[key] = value[key]
    if (summary.status === 'error') summary.reason = String(value?.error?.message ?? value?.error ?? textOf(message)).slice(0, 240)
    const content = [{ type: 'text', text: JSON.stringify(summary) }]
    const before = JSON.stringify(message.content).length, after = JSON.stringify(content).length
    if (after >= before) continue
    plan.push({ event, content, charsBefore: before, charsAfter: after })
  }
  return plan
}

export function createHistoryFolder({ keepRounds = 3 } = {}) {
  const active = new WeakSet()
  return {
    track(agent) { if (agent?.session) active.add(agent.session) },
    async fold({ agent, signal }, query, meter) {
      const session = agent?.session
      if (!session || signal?.aborted || typeof query?.readSurface !== 'function' || typeof meter?.estimateMessage !== 'function') return { folded: 0, unavailable: true }
      const snapshot = await query.readSurface(session.id)
      if (signal?.aborted || session.seq !== (snapshot.capturedThroughSeq ?? -1) + 1) return { folded: 0, stale: true }
      if (!active.has(session) && !snapshot.events.some(e => e.type === 'assistant/message' && e.data.message.content.some(ownCall)) && !snapshot.events.some(gameResult)) return { folded: 0 }
      active.add(session)
      const plan = planHistoryFold(snapshot.events, keepRounds)
      let folded = 0, charsRemoved = 0
      for (const item of plan) {
        if (signal?.aborted) break
        const { event, content } = item
        if (!session.surface.nodes.includes(event.seq)) continue
        const original = session.deriveEventMessage(event)
        if (!original) continue
        if (JSON.stringify(content).length >= JSON.stringify(original.content).length) continue
        // Durable surface replacement keeps raw transcript and provider replay reconstructable.
        session.append('compaction/prune', { shadowedRange: { start: event.seq, end: event.seq }, shadowedSeqs: [event.seq], shadowedTokenCount: meter.estimateMessage(original) })
        session.append('tool/result', { ...event.data, message: { ...original, content } }, {
          surfaceOp: { op: 'replace', startSeq: event.seq, endSeq: event.seq }, sourceEventSeqs: [event.seq],
        })
        folded++; charsRemoved += item.charsBefore - item.charsAfter
      }
      return { folded, charsRemoved }
    },
  }
}
