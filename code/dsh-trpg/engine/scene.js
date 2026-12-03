/**
 * 剧情轮次（解耦最终版）。
 * 核心哲学：骰子决定动作结果，GM 补充叙事后果；场景目标独立结算；危机钟有完整校验。
 */

import { check } from './dice.js'
import { SCENE_CHECKS_PER_SCENE, SCENE_HELP_BONUS, SCENE_HELP_MAX } from './rules.js'

export function openScene(input) {
  if (typeof input?.goal !== 'string' || input.goal.trim() === '') {
    throw new Error('openScene: 必须给出具体的 goal')
  }
  
  // 强制校验并初始化危机钟
  const clockMax = Number.isInteger(input.clockMax) && input.clockMax > 0 ? input.clockMax : 3
  const clockCurrent = Number.isInteger(input.clockCurrent) && input.clockCurrent >= 0 ? input.clockCurrent : 0

  return {
    goal: input.goal.trim(),
    location: input.location ?? '',
    lead: input.lead ?? null,
    helpers: [],
    checks: [],
    closed: false,
    goalAchieved: false, // ★ 场景最终目标是否达成，由独立的动作/结算更新
    consequences: [],    // ★ 附加后果
    clock: {
      name: input.clockName || '环境恶化',
      max: clockMax,
      current: Math.min(clockCurrent, clockMax),
      triggeredEvents: [] // ★ 记录已触发的事件，防重复触发
    }
  }
}

export function sceneCheck(scene, input) {
  if (scene.closed === true) throw new Error('sceneCheck: 这场戏已经结束了')
  
  // 兼容旧档
  if (!scene.clock) {
    scene.clock = { name: '环境恶化', max: 3, current: 0, triggeredEvents: [] }
  }
  if (!scene.consequences) scene.consequences = []

  // ★ 修改：更温和的软提醒，不再催促结束
  let warning = null
  if (scene.checks.length >= SCENE_CHECKS_PER_SCENE.max) {
    warning = `[提示] 本场已完成多次检定，请检查是否存在重复尝试。仅在已建立的耗时或风险条件触发时推进危机，否则可以继续。`
  }

  const helpCount = Array.isArray(input.helpers) ? input.helpers.length : (input.helpers ?? 0)
  const help = helpBonus(helpCount)

  const result = check(
    {
      attribute: input.attributeMod,
      tag: input.tagMod ?? 0,
      gear: input.gearMod ?? 0,
      circumstance: (input.circumstance ?? 0) + help.effective,
      difficulty: input.difficulty ?? 0,
    },
    input.d6Source,
  )

  const record = {
    attribute: input.attribute,
    purpose: input.purpose ?? '',
    helpers: helpCount,
    helpBonus: help.effective,
    helpCapped: help.capped,
    ...result,
  }
  scene.checks.push(record)

  // ★ 严格保留骰子结果，不再允许 input.goalOutcome 覆盖
  // 动作的成败只由 result.tier 决定，场景目标（goalAchieved）由 GM 在合适的时机通过其他工具或叙事单独结清

  // 1. 收集 GM 补充的叙事后果
  if (Array.isArray(input.consequences)) {
    scene.consequences.push(...input.consequences)
  }

  // 2. 危机钟严谨推进
  if (input.clockAdvance) {
    const advance = Math.floor(Number(input.clockAdvance))
    if (Number.isFinite(advance) && advance > 0) {
      // 每次最多推进 1 格，防 AI 一次爆表
      const effectiveAdvance = Math.min(advance, 1)
      scene.clock.current = Math.min(scene.clock.max, scene.clock.current + effectiveAdvance)
      
      if (scene.clock.current >= scene.clock.max) {
        warning = (warning ? warning + ' ' : '') + `【危机爆发】危机钟「${scene.clock.name}」已满！请立刻触发设定的阶段事件。`
      }
    }
  }

  return { check: record, warning, clock: scene.clock }
}

/**
 * ★ 新增：非检定行为推进危机钟
 */
export function advanceClock(scene, amount = 1, reason = '时间流逝') {
  if (!scene.clock) return null
  const adv = Math.floor(Number(amount))
  if (!Number.isFinite(adv) || adv <= 0) return null

  scene.clock.current = Math.min(scene.clock.max, scene.clock.current + adv)
  if (reason) scene.consequences.push(`[危机钟推进] ${reason}`)

  let warning = null
  if (scene.clock.current >= scene.clock.max) {
    warning = `【危机爆发】危机钟「${scene.clock.name}」已满！请立刻触发设定的阶段事件。`
  }
  return { clock: scene.clock, warning }
}

export function closeScene(scene, input = {}) {
  if (scene.closed === true) throw new Error('closeScene: 这场戏已经结束了')
  scene.closed = true

  // ★ 修复：把 finalConsequences 真正写回 scene
  if (Array.isArray(input.consequences)) {
    scene.consequences.push(...input.consequences)
  }
  
  // 允许在关场时明确场景目标是否达成
  if (typeof input.goalAchieved === 'boolean') {
    scene.goalAchieved = input.goalAchieved
  }

  scene.summary = input.summary ?? ''

  return {
    goalAchieved: scene.goalAchieved,
    consequences: scene.consequences,
    recovery: '短休：每名角色恢复最大 HP 的 10%',
    energyRestored: true,
    checkCount: scene.checks.length,
    clock: scene.clock,
    summary: scene.summary
  }
}

export function pickLead(party, attribute) {
  if (!Array.isArray(party) || party.length === 0) {
    throw new Error('pickLead: 队伍不能为空')
  }
  let best = null
  let bestScore = -Infinity
  for (const member of party) {
    const score = member?.attributes?.[attribute] ?? 0
    if (score > bestScore) {
      best = member
      bestScore = score
    }
  }
  return { lead: best, score: bestScore }
}

/**
 * 计算协助加值。
 *
 * 每名队友用**叙事方式**提供合理协助则 +1，**上限 +2**。
 *
 * @param {number} helperCount - 提供了合理协助的队友数量。
 * @returns {{ bonus: number, effective: number, capped: boolean }}
 */
export function helpBonus(helperCount) {
  if (!Number.isInteger(helperCount) || helperCount < 0) {
    throw new Error(`helpBonus: 协助人数必须是非负整数，收到 ${JSON.stringify(helperCount)}`)
  }
  const raw = helperCount * SCENE_HELP_BONUS
  const effective = Math.min(raw, SCENE_HELP_MAX)
  return { bonus: raw, effective, capped: raw > SCENE_HELP_MAX }
}

export function combinePartyAttribute(party, attribute, useWorst = false) {
  if (!Array.isArray(party) || party.length === 0) throw new Error('combinePartyAttribute: 队伍不能为空')
  let chosen = party[0]
  let best = chosen?.attributes?.[attribute] ?? 0
  for (const member of party) {
    const v = member?.attributes?.[attribute] ?? 0
    if (useWorst ? v < best : v > best) {
      chosen = member
      best = v
    }
  }
  return { id: chosen.id, value: best, mode: useWorst ? 'worst' : 'best' }
}

/**
 * 把一次需要多人分头做的行动拆成并行子场景。
 *
 * @param {Array<{id: string, goal?: string}>} tasks - 每名分头行动者的任务。
 * @returns {Array<object>} 子场景列表。
 */
export function splitParallelScenes(tasks) {
  if (!Array.isArray(tasks) || tasks.length === 0) throw new Error('splitParallelScenes: 任务列表不能为空')
  return tasks.map((t, i) => openScene({
    goal: t.goal ?? `并行子场景 ${i + 1}`,
    location: t.location ?? '',
    lead: t.id,
  }))
}
