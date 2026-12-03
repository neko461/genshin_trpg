import { Runtime, normalizeToolInput } from '../engine/runtime.js'
import { Journal, safeId } from '../engine/journal.js'
import { playerAction } from '../engine/battle.js'

const pending = new Set()
const ROLL_CHOICE = '听从命运的骰子'
const CANCEL_CHOICE = '再做准备'
let autoSequence = 0

export function normalizeRequestId(value, tool = 'trpg_check') {
  try { return safeId(value, '玩家检定请求编号') } catch {}
  const prefix = (typeof value === 'string' ? value.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 20) : '') || tool
  return `auto_${prefix}_${Date.now().toString(36)}_${(++autoSequence).toString(36)}`.slice(0, 48)
}

export function parsePlayerDice(text) {
  if (typeof text !== 'string') throw new Error('请提交两个骰面，例如 4,3，不能只填合计')
  const match = /^\s*([1-6])\s*[,，、+\s]\s*([1-6])\s*$/.exec(text)
  if (!match) throw new Error('请提交两个1–6的骰面，例如 4,3，不能只填合计')
  return [Number(match[1]), Number(match[2])]
}

export async function playerCheck(runtime, args, exec, askPlayer, options, tool = 'trpg_check') {
  args = { ...args, requestId: normalizeRequestId(args.requestId, tool), input: normalizeToolInput(args.input) }
  if (!askPlayer) throw new Error('当前宿主没有玩家回答入口；本次未掷骰或执行检定')
  safeId(args.requestId, '玩家检定请求编号')
  const { waitForPlayer, ...input } = args.input
  if (input.dice !== undefined) throw new Error('骰面必须由玩家提交，不能由GM在工具参数中代填')
  const combat = tool !== 'trpg_check'
  const request = { ...args, tool, input }
  const journal = new Journal(runtime.root, args.mode, args.slot)
  if (journal.records().some(event => event.requestId === args.requestId)) return runtime.execute(request)
  const key = `${runtime.root}|${args.mode}|${args.slot}`
  if (pending.has(key)) throw new Error('该战役已有等待玩家回答的检定，请先处理它')
  pending.add(key)
  try {
    const state = journal.load()
    if (args.expectedRevision !== undefined && args.expectedRevision !== state.revision) throw new Error('状态已更新，请先重新读取并说明检定条件')
    // Validate on a clone with fixed probe faces; no real RNG, journal writes, or resource changes.
    const probe = new Runtime({ root: runtime.root, d6Source: () => 3 })
    if (combat && state.characters[input.actor]?.type !== 'player') throw new Error('玩家提交入口仅用于玩家角色，队友按主持约定行动')
    const previewResult = (combat
      ? playerAction(structuredClone(state), { ...input, action: input.action ?? 'attack' }, probe.rng)
      : probe.scene(structuredClone(state), { ...input, op: 'check' }))
    const preview = previewResult.check
    if (!preview) throw new Error('该动作不需要掷骰，请直接使用战斗动作工具')
    const b = preview.breakdown
    const signed = value => value >= 0 ? `+${value}` : String(value)
    const details = [
      input.purpose ?? (combat ? `战斗行动：${input.action ?? 'attack'} → ${input.targets?.join('、') ?? input.target ?? '脱离战斗'}` : state.scene.goal),
      `角色：${state.characters[input.actor].name}；${input.attribute ?? '灵巧'} ${signed(b.attribute)}`,
      input.tag ? `标签：${input.tag} ${signed(b.tag)}` : '不使用标签',
      `难度：${input.difficulty ?? (previewResult.hits ? '困难' : '普通')} ${signed(b.difficulty)}；协助/处境 ${signed(b.circumstance)}；有效总修正 ${signed(Math.min(5, b.sum))}`,
      ...(previewResult.hits ? [`多目标覆盖依据：${input.scopeReason}。共用一次2d6，每个目标分别按自身附着和减伤结算，减伤前总伤害×${previewResult.damageScale}，仅消耗一次行动及一次技能费用。`] : []),
      input.risk ? `可预见风险：${input.risk}` : '风险按GM刚才的公开说明；不在提交后临时追加条件。',
      ...(!combat && input.consequences?.length ? [`声明的叙事后果：${input.consequences.join('；')}。资源变化仍须由对应工具实际结算。`] : []),
      ...(!combat && previewResult.clock && previewResult.clock.current !== (state.scene.clock?.current ?? 0)
        ? [`危机钟「${previewResult.clock.name}」：本次提交后从${state.scene.clock?.current ?? 0}推进至${previewResult.clock.current}/${previewResult.clock.max}；取消不推进。`] : []),
      ...(input.retreatCost ? [`仅代价成功时额外支付：${input.retreatCost.reason}${input.retreatCost.quantity ? `（${input.retreatCost.quantity}份）` : ''}。完整成功不支付此项；撤退本身的任务取舍另算。`] : []),
      ...(combat ? ['提交后按真实战斗规则结算命中、伤害、资源与回合；取消不消耗行动。'] : []),
      `选择“${ROLL_CHOICE}”由引擎生成两个d6；也可在自定义回答中提交实体骰的两个骰面，例如 4,3。`,
    ].join('\n\n')
    const response = await askPlayer({
      questions: [{ id: args.requestId, header: '玩家检定', question: details, options: [
        { label: ROLL_CHOICE, description: '双手握紧，向未知的结果发起挑战。' },
        { label: CANCEL_CHOICE, description: '暂时退却，寻找其他破局的方法。' },
      ] }],
      ...(exec?.agent ? { agent: exec.agent } : {}), signal: exec?.signal,
    })
    if (exec?.signal?.aborted) throw new Error('检定已取消，未提交结果')
    const answer = response.answers?.find(a => a.id === args.requestId)
    const custom = answer?.custom?.trim()
    const rollSelected = answer?.selected?.some(label => label === ROLL_CHOICE || label === '掷骰')
    if (!custom && !rollSelected) return { cancelled: true, note: '玩家未掷骰，未消耗检定次数、战斗行动或资源。' }
    const faces = custom ? parsePlayerDice(custom) : null
    const dice = faces ? [...faces] : null
    const resolved = new Runtime({ ...options, root: runtime.root, ...(dice ? { d6Source: () => dice.shift() } : {}) })
    // Freeze conditions at the version shown to the player; a concurrent change cannot silently alter the roll.
    return resolved.execute({ ...request, expectedRevision: state.revision })
  } finally { pending.delete(key) }
}
