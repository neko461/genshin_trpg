// Campaign identity is independent of meeting, friendship and party presence.
export const TRAVELER_QUESTION = '在这个世界里，那个带着派蒙在提瓦特旅行的金发旅行者，是哥哥空，还是妹妹荧？'
const genders = { 空: '男', 荧: '女' }
const factPattern = /^【本档事实】旅行者为\[?(空|荧)\]?，性别为\[?(男|女)\]?[。.]?$/u
const fail = message => { throw new Error(message) }

export function identityFromFact(text) {
  const match = typeof text === 'string' && text.trim().match(factPattern)
  if (!match) return null
  if (genders[match[1]] !== match[2]) fail('旅行者姓名与性别不一致：空为男，荧为女')
  return { name: match[1], gender: match[2] }
}

export function travelerIdentity(state) {
  const saved = state.world.travelerIdentity
  const facts = state.world.known_facts.map(identityFromFact).filter(Boolean)
  const actor = state.characters.traveler
  if (actor && Object.hasOwn(genders, actor.name)) facts.push({ name: actor.name, gender: actor.gender ?? genders[actor.name] })
  if (saved) facts.push(saved)
  if (facts.some(x => !Object.hasOwn(genders, x.name) || genders[x.name] !== x.gender)
    || new Set(facts.map(x => x.name)).size > 1) fail('旅行者身份记录冲突；保留原档，先核对已有事实，不能重新随机')
  return saved ?? (facts[0] ? { ...facts[0], source: 'legacy' } : null)
}

export function creationStatus(state) {
  const players = Object.values(state.characters).filter(a => a.type === 'player')
  const pending = players.filter(a => a.power?.status === 'pending').map(a => a.id)
  const identity = travelerIdentity(state)
  const step = !players.length ? 'create_character' : pending.length ? 'approve_power' : !identity ? 'choose_traveler' : 'ready'
  return { step, complete: state.world.creationComplete === true, pendingActors: pending, travelerIdentity: identity,
    ...(step === 'choose_traveler' ? { question: TRAVELER_QUESTION,
      next: { tool: 'trpg_state', input: { op: 'setTraveler', playerConfirmed: true }, choiceOptions: ['空', '荧', 'random'] },
      instruction: '先询问一次；玩家明确选择空/荧，或明确说无所谓/你定/跳过后才调用。random由引擎内部抛硬币，不用玩家检定、不消耗行动。不等于与旅行者见面。' } : {}),
    ...(step === 'ready' && state.world.creationComplete !== true ? { next: { tool: 'trpg_char', input: { op: 'finalize' } } } : {}) }
}

export function setTravelerIdentity(state, input, coin) {
  if (!Object.keys(input).every(k => ['op', 'choice', 'playerConfirmed'].includes(k))) fail('setTraveler仅接收choice/playerConfirmed；性别由姓名确定')
  if (!['空', '荧', 'random'].includes(input.choice)) fail('choice须为空、荧或random')
  if (input.playerConfirmed !== true) fail('须先取得玩家选择或明确授权随机，再传playerConfirmed:true')
  if (!Object.values(state.characters).some(a => a.type === 'player')) fail('先完成玩家建卡，再询问旅行者身份')
  const current = travelerIdentity(state)
  if (current && input.choice !== 'random' && input.choice !== current.name) fail(`本档旅行者已确定为空/荧中的${current.name}，不能更换身份`)
  // A retry with a new request ID must never flip the coin again.
  const name = current?.name ?? (input.choice === 'random' ? (coin() === 0 ? '空' : '荧') : input.choice)
  const identity = current ?? { name, gender: genders[name], source: input.choice === 'random' ? 'random' : 'player' }
  const fact = `【本档事实】旅行者为${name}，性别为${identity.gender}`
  state.world.travelerIdentity = identity
  if (!state.world.known_facts.some(text => identityFromFact(text))) state.world.known_facts.push(fact)
  return { travelerIdentity: identity, fact, publicSummary: `本档旅行者是${name}，${identity.gender === '男' ? '男性' : '女性'}。`,
    note: '身份已固定；不登记结识、同行或在场，不透露其血亲去向。' }
}

export function guardIdentityFact(state, before, after) {
  const current = travelerIdentity(state)
  const previous = identityFromFact(before)
  const replacement = identityFromFact(after)
  if (previous && current && (!replacement || replacement.name !== current.name)) fail('本档旅行者身份已固定，不能删除或改成另一人')
  if (replacement && !current) fail('请用trpg_state setTraveler记录玩家选择，同步身份与known_facts')
  if (replacement && current && replacement.name !== current.name) fail('新增事实与本档已固定的旅行者身份冲突')
}
