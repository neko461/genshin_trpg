import { startCombat, enemyAttackRoll, pickTarget, advanceRound } from './combat.js'
import { resolveDamage, findReaction, REACTIONS } from './damage.js'
import { DOT, INDEPENDENT_SOLO, ATTACK_PATTERNS, SOLO_BOSS_HP } from './rules.js'
import { applyDelta } from './character.js'
import { actorOf, activeScene, integer, nonempty, requireValue as need, checkActor, living, heal, refreshAll } from './campaign.js'
import { battleCharacters } from './participation.js'
import { d6 } from './rng.js'

const success = (r) => !['failure', 'critical_failure'].includes(r.tier)
export function battleOf(s) { need(s.battle && !s.battle.over, '没有正在进行的战斗'); return s.battle }
export function currentTurn(s) {
  const b = battleOf(s)
  return b.order[b.cursor]
}
export function requireTurn(s, id) {
  const t = currentTurn(s)
  need(t?.side === 'party' && t.id === id, `当前行动者是 ${t?.id ?? '未知'}，不是 ${id}`)
  const actor = actorOf(s, id)
  need(!s.battle.deferredJoins?.includes(id), '新入场角色从下一轮开始行动')
  need(battleCharacters(s).some(a => a.id === id), '行动者不在本场战斗')
  need(!actor.inSideLane, '行动者正在副线，不能在主战场行动')
  need(actor.state.hp > 0 && !actor.state.status.includes('重伤'), '该角色无法行动')
  return actor
}
function mergeLane(s, lane) {
  for (const id of lane.party) {
    if (s.characters[id]) s.characters[id].inSideLane = false
    const member = s.battle.party.find(p => p.id === id)
    if (member) member.inSideLane = false
  }
  for (const enemy of s.battle.enemies) if (lane.enemies.includes(enemy.id)) enemy.inSideLane = false
}
export function finish(s, outcome) {
  const participants = battleCharacters(s)
  s.battle.over = true; s.battle.outcome = outcome
  for (const a of participants) {
    if (a.derived?.two === '沉沦之心') heal(a, 15)
    a.state.status = a.state.status.filter((x) => !['冻结', '结晶护盾'].includes(x))
    a.crystal = false; a.assist = false; a.pendingSupport = false
    a.inSideLane = false
  }
  for (const p of s.battle.party) {
    p.inSideLane = false
    if (s.characters[p.id]) s.characters[p.id].inSideLane = false
  }
  for (const e of s.battle.enemies) e.inSideLane = false
  s.battle.lanes = []
}
export function joinBattle(s, actorId) {
  const b = battleOf(s), actor = actorOf(s, actorId), scene = activeScene(s)
  need(actor.state.hp > 0 && !actor.state.status.includes('重伤') && actor.power?.status !== 'pending', '该角色倒下、重伤或能力未审核，无法参战')
  need(!b.party.some(p => p.id === actorId), '该角色已在战斗中')
  need(actor.derived && Number.isFinite(actor.derived.initiative), '该角色缺少可用战斗数据')
  scene.members ??= battleCharacters(s).map(a => a.id)
  const initiative = actor.derived.initiative
  const member = { id: actorId, name: actor.name, initiative, stance: '攻击' }
  b.party.push(member)
  // Keep the current turn and acted prefix stable; reinforcements act next round.
  b.order.push({ side: 'party', id: actorId, initiative })
  b.acted[actorId] = 1
  b.deferredJoins ??= []; b.deferredJoins.push(actorId)
  if (s.support?.id === actorId) s.support = null
  if (!scene.members.includes(actorId)) scene.members.push(actorId)
  actor.stance = '攻击'; actor.inSideLane = false; actor.guard = null; actor.assist = false; actor.pendingSupport = false
  const note = `${actor.name}加入战斗，从下一轮开始行动；当前回合顺序与敌人血量保持不变。`
  b.roundEvents.push({ action: 'join', actor: actorId })
  skipInactive(s)
  return { success: true, publicSummary: note, note, order: b.order, cursor: b.cursor }
}
function terminal(s) {
  const b = s.battle
  if (!battleCharacters(s).some(a => a.type === 'player' && a.state.hp > 0)) { finish(s, 'defeat'); return true }
  if (!b.enemies.some(e => e.hp > 0)) { finish(s, 'victory'); return true }
  if (!b.enemies.some(e => e.hp > 0 && !e.inSideLane)) {
    for (const lane of b.lanes ?? []) mergeLane(s, lane)
    b.lanes = []
  }
  return false
}
export function endAction(s, actorId, { extra = false } = {}) {
  const b = s.battle
  if (terminal(s)) return
  b.acted[actorId] = (b.acted[actorId] ?? 0) + 1
  if (extra && b.acted[actorId] === 1) return
  b.cursor++
  skipInactive(s)
}
function skipInactive(s) {
  const b = s.battle
  while (!b.over && b.cursor < b.order.length) {
    const t = b.order[b.cursor]
    const inSideLane = t.side === 'party' ? s.characters[t.id]?.inSideLane : b.enemies.find(e => e.id === t.id)?.inSideLane
    if (inSideLane || (t.side === 'party' && b.deferredJoins?.includes(t.id))) { b.cursor++; continue }
    const alive = t.side === 'party' ? s.characters[t.id]?.state.hp > 0 && !s.characters[t.id].state.status.includes('重伤') : b.enemies.find((e) => e.id === t.id)?.hp > 0
    if (alive) return
    b.cursor++
  }
}
export function tacticalSplit(s, actorId, targetIds) {
  const b = battleOf(s)
  const actor = requireTurn(s, actorId)
  need(actor.type === 'companion', '自动副线仅用于同行同伴；玩家角色保留主战场与玩家投骰')
  need(actor.power?.status !== 'pending', '同伴能力尚未审核')
  need(!(b.lanes ?? []).some(l => l.party.includes(actorId)), '该同伴已在副线')
  need(Array.isArray(targetIds) && targetIds.length >= 1 && targetIds.length <= 2 && new Set(targetIds).size === targetIds.length, '须指定1–2名不同的存活主战场敌人')
  const targets = targetIds.map(id => {
    const enemy = b.enemies.find(e => e.id === id)
    need(enemy && enemy.hp > 0 && !enemy.inSideLane, `敌人${id}不在主战场或已倒下`)
    return enemy
  })
  for (const enemy of targets) enemy.inSideLane = true
  actor.inSideLane = true
  b.party.find(p => p.id === actorId).inSideLane = true
  actor.guard = null; actor.assist = false; actor.pendingSupport = false
  const lane = { party: [actorId], enemies: [...targetIds], rounds: 0, maxRounds: 2 }
  b.lanes ??= []; b.lanes.push(lane)
  const note = `${actor.name}引开了${targetIds.length}名敌人，消耗本次行动。`
  b.roundEvents.push({ actor: actorId, action: 'split', targets: [...targetIds] })
  endAction(s, actorId)
  const merged = !b.lanes.includes(lane)
  return { success: true, note, publicSummary: note + (merged ? '主战场已无其他敌人，双方立即合流，敌人血量不变。' : ''), merged,
    remainingEnemies: b.enemies.filter(e => e.hp > 0 && !e.inSideLane).map(e => e.id) }
}
export function openBattle(s, input) {
  const scene = activeScene(s)
  need(!s.battle || s.battle.over, '已有战斗未结束')
  refreshAll(s)
  const pcs = Object.values(s.characters).filter((a) => a.type === 'player')
  need(s.mode === 'solo' ? pcs.length === 1 : pcs.length >= 3 && pcs.length <= 4, '单人须建 1 名玩家，多人须建 3–4 名玩家')
  need(pcs.every((a) => a.state.hp > 0 && !a.state.status.includes('重伤')), '有倒下或重伤玩家，先处理伤势')
  need(pcs.every((a) => a.power?.status !== 'pending'), '有特殊能力待设定审核，须先在场景外完成确认')
  const party = living(s).map((a) => ({ id: a.id, name: a.name, initiative: a.derived.initiative }))
  need(Array.isArray(input.enemies) && input.enemies.length > 0, '请指定敌人')
  const allowed = new Set(['id', 'name', 'template', 'element'])
  for (const e of input.enemies) need(Object.keys(e).every((k) => allowed.has(k)), '试玩版敌人只接收 id/name/template/element，不接受外传 HP 或等级')
  const b = startCombat({ partyN: pcs.length, soloMode: s.mode === 'solo', party, enemies: input.enemies, phases: input.phases ?? 1 })
  b.independentSolo = s.mode === 'solo' && !party.some(a => a.id === 'traveler')
  const soloModeName = s.mode === 'solo' ? (b.independentSolo ? 'independent' : 'accompanied') : null
  if (soloModeName) b.soloScaling = { mode: soloModeName, bossHp: SOLO_BOSS_HP[soloModeName] }
  // 独行只缩HP；不能再把伤害同时压低到固定减伤以下。
  if (b.independentSolo) for (const e of b.enemies) {
    e.hp = e.max_hp = Math.max(INDEPENDENT_SOLO.hpFloors[e.threat], Math.floor(e.max_hp * INDEPENDENT_SOLO.hpFactor / 5) * 5)
    if (e.single > 0) e.single = Math.max(INDEPENDENT_SOLO.minimumSingleDamage, e.single)
  }
  // 单人档首领 HP 只由“本场战斗名单是否有旅行者”决定（数值定稿 8.2.1）：独行65、同行110。
  // 开战锁定，之后不因加入/离场/失能重算；这里只做一致性断言，防止规则与实现漂移。
  if (soloModeName) for (const e of b.enemies) if (e.threat === 3) {
    need(e.max_hp === SOLO_BOSS_HP[soloModeName], `单人档首领HP与规则不符：${soloModeName} 应为 ${SOLO_BOSS_HP[soloModeName]}，实际 ${e.max_hp}`)
  }
  const ids = new Set()
  for (const e of b.enemies) {
    need(!ids.has(e.id) && !s.characters[e.id], '敌人 id 重复或与角色冲突'); ids.add(e.id)
    e.effects = []; e.runtime = {}; e.reduction = e.mechanic === '护甲' ? 10 : 0
  }
  Object.assign(b, { id: `B${++s.battleSerial}`, rulesVersion: 2, cursor: 0, tick: 1, acted: {}, supportUsed: false, used: {}, roundEvents: [], history: [] })
  for (const a of living(s)) { a.stance = '攻击'; a.moved = false; a.guard = null; a.pendingSupport = false; a.inSideLane = false }
  scene.hadBattle = true
  s.world.safe = false
  s.battle = b
  const partyElements = [...new Set(living(s).map(a => a.element).filter(Boolean))]
  const review = b.enemies.filter(e => e.mechanic === '护甲' && !partyElements.some(el => el !== e.element))
  if (review.length) b.warnings = [{ kind: 'mechanism_solution_required', enemies: review.map(e => e.id), partyElements,
    text: '请核对护甲/特殊机制的可用解。护甲模板已有interact拆解；元素属性不等于元素盾。若额外设定元素盾、飞行或无敌，必须提供实际可用的角色能力、环境交互或撤离路径，并用工具落实效果，不能凭叙事制造绝对免疫。' }]
  skipInactive(s)
  return { battle: b, ...(b.warnings ? { warnings: b.warnings } : {}) }
}
export function playerAction(s, input, rng) {
  for (const forbidden of ['tier', 'targetHp', 'weaponDamage', 'weaponQuality', 'base', 'bonus', 'round', 'damageScale']) need(input[forbidden] === undefined, `不接受调用方传入 ${forbidden}`)
  const actor = requireTurn(s, input.actor)
  need(actor.power?.status !== 'pending', '特殊能力角色尚待设定审核与玩家确认；拒绝行动')
  if (input.action === 'skill' || input.action === 'heal') need(actor.element, '角色没有已确认的元素能力，不能发动元素技或能量治疗')
  const b = s.battle
  const allyOf = id => {
    const ally = actorOf(s, id)
    need(battleCharacters(s).some(a => a.id === ally.id), '目标不在本场战斗')
    need(!ally.inSideLane, '目标正在副线，不能跨线协助、治疗或保护')
    return ally
  }
  const action = input.action ?? 'attack'
  const pattern = input.pattern ?? 'single'
  need(Object.hasOwn(ATTACK_PATTERNS, pattern), '攻击pattern须为single/sweep/area')
  const patternRule = ATTACK_PATTERNS[pattern]
  let attackTargets
  if (['attack', 'skill'].includes(action)) {
    if (pattern === 'single') {
      need(input.targets === undefined && input.scopeReason === undefined, '单体攻击使用target；多目标须显式指定pattern及targets/scopeReason')
      attackTargets = [input.target]
    } else {
      need(input.target === undefined, '多目标攻击只传targets，不同时传target')
      need(Array.isArray(input.targets) && input.targets.length >= 2 && input.targets.length <= patternRule.maxTargets, `${patternRule.label}须选择2–${patternRule.maxTargets}个目标`)
      need(new Set(input.targets).size === input.targets.length, '多目标id不能重复')
      nonempty(input.scopeReason, '范围覆盖依据：目标位置、武器/能力与遮挡')
      need(input.forceReaction === undefined, '强制反应仅限单体元素技，不能复制到多个目标')
      if (pattern === 'sweep') need(action === 'attack' && ['单手剑', '双手剑', '长枪'].includes(actor.derived.weapon.type), '横扫仅限近战武器普通攻击；弓不能凭动作描述变成多重射击')
      else need(action === 'skill', '范围元素技须使用skill并有已确认的范围能力依据')
      need(input.difficulty === undefined || ['困难', '极难'].includes(input.difficulty), '多目标攻击至少为困难；不再因目标数量重复扣处境')
      attackTargets = input.targets
    }
    need(attackTargets.every(id => b.enemies.some(e => e.id === id && e.hp > 0 && !e.inSideLane)), '须选择存活的主战场敌人 id')
  } else need(pattern === 'single' && input.targets === undefined && input.scopeReason === undefined, '该动作不支持多目标攻击参数')
  actor.moved = input.move === true
  actor.stance = '攻击'
  const used = (key) => b.used[`${actor.id}:${key}`] === true
  const mark = (key) => { b.used[`${actor.id}:${key}`] = true }
  let result
  if (action === 'defend') {
    actor.stance = '防御'; result = { stance: '防御', targetBonus: 2 }
  } else if (action === 'switch') {
    need(actor.id === 'traveler', '仅旅行者可切换元素')
    need(actor.unlockedElements.includes(input.element), '尚未共鸣该元素')
    actor.element = input.element; result = { element: actor.element, note: '切换消耗整次行动' }
  } else if (action === 'assist') {
    const ally = allyOf(input.target); need(ally.id !== actor.id && ally.state.hp > 0, '协助须选另一名可行动队友')
    need(!ally.assist, '该队友已有待用协助'); ally.assist = true; result = { target: ally.id, assistance: 1 }
  } else if (action === 'retreat') {
    const cost = input.retreatCost
    if (b.rulesVersion >= 2 || cost !== undefined) {
      need(cost && typeof cost === 'object' && !Array.isArray(cost), '撤退须事前声明retreatCost：补给、物品或具体位置损失；完整成功不收额外代价')
      need(['supplies', 'item', 'position'].includes(cost.type), '撤退代价type须为supplies/item/position')
      need(typeof cost.reason === 'string' && cost.reason.trim().length > 0 && cost.reason.length <= 500, '撤退代价须说明与现场有关的具体后果')
      if (cost.type === 'supplies') {
        integer(cost.quantity, 1, 6, '撤退补给代价'); need(s.supplies >= cost.quantity, '不足以承担已声明的撤退补给代价')
      } else if (cost.type === 'item') {
        integer(cost.quantity, 1, 1000, '撤退物品代价'); need(s.inventory[cost.item]?.quantity >= cost.quantity, '不足以承担已声明的撤退物品代价')
      }
    }
    const roll = checkActor(actor, input, rng.d6)
    let paidCost = null
    if (roll.tier === 'success_cost' && cost) {
      if (cost.type === 'supplies') s.supplies -= cost.quantity
      else if (cost.type === 'item') s.inventory[cost.item].quantity -= cost.quantity
      else s.world.known_facts.push(`撤退后的位置损失：${cost.reason.trim()}`)
      paidCost = structuredClone(cost)
      b.retreatCost = paidCost
    }
    if (success(roll)) finish(s, 'retreated')
    result = { check: roll, paidCost, note: success(roll) ? '队伍成功脱离；任务结果另按已发生事实结算' : '撤退失败，仍占一次行动；敌人按正常顺序行动' }
  } else if (action === 'heal') {
    need(!used('heal'), '每场战斗只能能量治疗一次')
    need(actor.state.elemental_energy >= 1, '元素能量不足')
    const ally = allyOf(input.target ?? actor.id)
    actor.state.elemental_energy--; mark('heal'); result = { healing: heal(ally, Math.floor(ally.state.max_hp * 0.2)) }
  } else if (action === 'transfer') {
    need(actor.derived.three === '流放者' && !used('transfer'), '需要流放者三件套且本战未使用')
    const ally = allyOf(input.target); need(ally.id !== actor.id && ally.state.hp > 0, '须选择另一名队友')
    mark('transfer'); result = { transfer: applyDelta(ally, { energy: 1 }) }
  } else if (action === 'guard') {
    need(actor.derived.three === '悠古的磐岩' && !used('guard'), '需要悠古的磐岩三件套且本战未使用')
    need(input.target !== actor.id && allyOf(input.target).state.hp > 0, '须保护另一名队友')
    actor.guard = input.target; mark('guard'); result = { guarded: input.target }
  } else {
    const target = b.enemies.find((e) => e.id === (attackTargets?.[0] ?? input.target))
    need(target && target.hp > 0, '须选择存活敌人 id')
    need(!target.inSideLane, '敌人正在副线，不能跨线攻击或交互')
    const rollInput = { ...input, difficulty: input.difficulty ?? patternRule.minimumDifficulty ?? '普通' }
    if (actor.assist) { actor.pendingSupport = true; actor.assist = false }
    const roll = checkActor(actor, rollInput, rng.d6)
    if (action === 'interact') {
      const key = target.mechanic
      need(['护甲', '核心', '蓄力', '召唤', '锚点'].includes(key), '该敌人没有可拆解的机制')
      need(!target.runtime.interacted, '本场已破解该敌人的主机制，不能重复取消行动')
      if (success(roll)) {
        target.runtime.interacted = true
        if (key === '护甲') target.reduction = 0
        if (['核心', '锚点'].includes(key)) target.runtime.cancelSingle = true
        if (key === '核心') target.runtime.expose = b.tick + 1
        if (['蓄力', '召唤'].includes(key)) target.runtime.cancelAoe = true
      }
      result = { check: roll, mechanic: key, cleared: success(roll) }
    } else {
      need(['attack', 'skill'].includes(action), '未知战斗动作')
      let element = action === 'skill' || actor.derived.weapon.type === '法器' ? actor.element : null
      if (action === 'skill') {
        need(element, '没有可用元素')
        const free = ['学士', '沉沦之心'].includes(actor.derived.three) && !used('freeSkill')
        need(free || actor.state.elemental_energy >= 1, '元素能量不足')
        if (free) mark('freeSkill'); else actor.state.elemental_energy--
      }
      // 同一次攻击共享一个骰面；附着取动作开始时快照，避免目标顺序制造额外反应。
      const attachedBefore = new Map(b.enemies.map(e => [e.id, e.attached_element]))
      const hits = []
      for (const targetId of attackTargets) {
        const target = b.enemies.find(e => e.id === targetId)
        let attached = attachedBefore.get(target.id)
        if (input.forceReaction) {
          const available = actor.derived.three === '翠绿之影' || actor.derived.weapon.trait === '元素亲和'
          need(action === 'skill' && available && !used('forceReaction'), '无视附着需要元素技及相应特效，每战一次')
          const def = REACTIONS.find((r) => r.name === input.forceReaction && r.pair.includes(element) && !r.pair.includes('*'))
          need(def, '该元素不能直接触发指定反应'); attached = def.pair.find((e) => e !== element); mark('forceReaction')
        }
        const reaction = success(roll) ? findReaction(element, attached) : null
        if (success(roll) && target.mechanic === '护甲' && (reaction || actor.derived.weapon.type === '双手剑')) target.reduction = 0
        let bonus = actor.derived.reactionBonus && reaction ? actor.derived.reactionBonus : 0
        if (actor.derived.three === '战狂' && actor.state.hp < actor.state.max_hp / 2) bonus += 20
        if (actor.derived.three === '角斗士的终幕礼' && !actor.moved) bonus += 20
        if (actor.derived.three === '角斗士的终幕礼' && roll.tier === 'critical_success') bonus += 30
        if (['草', '雷'].includes(element) && target.runtime.quicken) { bonus += 20; if (success(roll)) target.runtime.quicken = false }
        if (element === '火' && target.runtime.core) { bonus += 20; if (success(roll)) target.runtime.core = false }
        let damage = actor.derived.damage
        const out = resolveDamage({ weaponDamage: damage, bonusDamage: bonus, attackerElement: element, attachedElement: attached,
          targetReduction: target.runtime.expose >= b.tick ? 0 : target.reduction,
          catalystAffinity: actor.derived.weapon.trait === '元素亲和', firstRound: b.tick === 1, weaponTrait: actor.derived.weapon.trait, tier: roll.tier, damageScale: patternRule.damageScale })
        if (b.tick === 1 && actor.derived.three === '如雷的盛怒' && b.acted[actor.id] === 1) {
          out.final = Math.floor(out.final / 2)
          out.notes.push('如雷的盛怒第二次攻击：最终伤害减半')
        }
        target.hp = Math.max(0, target.hp - out.final)
        if (success(roll)) {
          target.reduction = Math.max(-30, target.reduction + out.targetReductionDelta)
          target.attached_element = out.consumesAttached ? null : element && !['风', '岩'].includes(element) ? element : target.attached_element
          if (out.reaction === '冻结' && target.runtime.lastFrozen !== b.tick) { target.runtime.frozen = true; target.runtime.lastFrozen = b.tick }
          if (out.reaction === '结晶') actor.crystal = true
          if (out.reaction === '激化') target.runtime.quicken = true
          if (out.reaction === '绽放') target.runtime.core = true
          if (out.reaction === '扩散') {
            if (pattern === 'single') {
              for (const e of b.enemies) if (e.id !== target.id && e.hp > 0 && !e.inSideLane) e.attached_element = attached
            } else out.notes.push('范围扩散已逐目标结算：不串连覆盖其他目标附着，也不扩大已声明目标列表')
          }
          if (out.dot) target.effects = [{ type: out.reaction, turns: actor.derived.three === '翠绿之影' ? 3 : 2, damage: out.dot.damagePerRound }]
          if (target.runtime.expose) delete target.runtime.expose
        }
        hits.push({ target: target.id, damage: out, hp: target.hp })
      }
      if (action === 'skill' && actor.derived.three === '游医') heal(actor, Math.floor((actor.state.max_hp - actor.state.hp) * 0.2))
      result = pattern === 'single' ? { check: roll, ...hits[0] }
        : { check: roll, pattern, scopeReason: input.scopeReason.trim(), hits, damageScale: patternRule.damageScale }
    }
  }
  b.roundEvents.push({ actor: actor.id, action, result })
  if (!b.over) endAction(s, actor.id, { extra: b.tick === 1 && actor.derived.three === '如雷的盛怒' && ['attack', 'skill'].includes(action) })
  return { ...result, battleOver: b.over, outcome: b.outcome }
}

export function enemyAction(s, rng) {
  const turn = currentTurn(s); need(turn?.side === 'enemy', '当前不是敌人行动')
  const b = s.battle, e = b.enemies.find((enemy) => enemy.id === turn.id)
  need(e && !e.inSideLane, '该敌人正在副线，不能在主战场行动')
  const events = []
  const attacks = e.aoeEligible ? ['aoe', 'single'] : ['single']
  for (const kind of attacks) {
    if (terminal(s)) break
    if (e.runtime.frozen) { e.runtime.frozen = false; events.push({ kind, skipped: '冻结' }); continue }
    const cancel = kind === 'aoe' ? 'cancelAoe' : 'cancelSingle'
    if (e.runtime[cancel]) { e.runtime[cancel] = false; events.push({ kind, skipped: '机制已破解' }); continue }
    if (kind === 'aoe' && e.mechanic === '蓄力' && !e.runtime.charged) { e.runtime.charged = true; events.push({ kind, telegraph: '蓄力：下轮群攻，可打断或撤退' }); continue }
    if (kind === 'aoe' && e.mechanic === '蓄力') e.runtime.charged = false
    const candidates = living(s).filter(a => !a.inSideLane)
    if (!candidates.length) break
    const draw = kind === 'single' ? rng.random() : null
    const selection = kind === 'single' ? { ...pickTarget(candidates.map((a) => ({ id: a.id, threat: a.derived.threat })), () => draw), random: draw } : null
    const targets = selection ? [actorOf(s, selection.target.id)] : candidates
    for (const original of targets) {
      let target = original
      const guard = living(s).find((a) => !a.inSideLane && a.guard === original.id)
      if (guard) { target = guard; guard.guard = null }
      const roll = enemyAttackRoll(e, { stance: target.stance, gearTargetBonus: target.crystal ? 1 : 0 }, rng.d6)
      if (roll.hit) {
        let reduction = target.derived.reduction + (guard ? 10 : 0)
        if (target.derived.weapon.trait === '拒马' && !target.moved) reduction += 15
        const remembrance = `${target.id}:remembrance`
        if (target.derived.three === '追忆之注连' && !b.used[remembrance]) { reduction += 15; b.used[remembrance] = true }
        // 元素敌人与玩家侧对称：命中即按附着结算反应、加成与后续状态。
        // 未命中（false）时 resolveDamage 直接返回 0 伤害且不消耗附着。
        const attached = target.state.attached_element
        const out = resolveDamage({ weaponDamage: e[kind] ?? 0, attackerElement: e.element, attachedElement: attached,
          targetReduction: reduction, tier: roll.hit ? 'success' : 'failure' })
        // 护盾只在护住时消耗，未命中的攻击不夺走它。
        applyDelta(target, { hp: -out.final, ...(e.element ? { attachedElement: e.element } : {}) })
        if (out.consumesAttached) target.state.attached_element = null
        target.derived.reduction = Math.max(-30, target.derived.reduction + out.targetReductionDelta)
        if (out.statuses.includes('冻结') && target.runtime.lastFrozen !== b.tick) { target.runtime.frozen = true; target.runtime.lastFrozen = b.tick }
        if (out.reaction === '结晶') e.runtime.crystal = b.tick
        if (out.dot && target.state.hp > 0) target.effects = [{ type: out.reaction, turns: DOT.defaultRounds, damage: DOT.damagePerRound }]
        events.push({ kind, actor: e.id, target: target.id, selection, roll, damage: out.final, reaction: out.reaction,
          reactionBonus: out.reactionBonus, reduction, statuses: out.statuses, attached: out.consumesAttached ? null : target.state.attached_element,
          hp: target.state.hp })
        target.crystal = false
      } else events.push({ kind, target: target.id, selection, roll, damage: 0, reaction: null })
    }
  }
  b.roundEvents.push({ actor: e.id, events })
  if (!b.over) endAction(s, e.id)
  return { events, battleOver: b.over, outcome: b.outcome }
}

function resolveSideLanes(s, rng) {
  const b = s.battle, events = []
  for (let i = (b.lanes?.length ?? 0) - 1; i >= 0; i--) {
    const lane = b.lanes[i]
    const party = lane.party.map(id => actorOf(s, id)).filter(a => a.state.hp > 0 && !a.state.status.includes('重伤'))
    const enemies = lane.enemies.map(id => b.enemies.find(e => e.id === id)).filter(e => e?.hp > 0)
    const event = { laneParty: [...lane.party], laneEnemies: [...lane.enemies], partyDamage: [], enemyDamage: [], rounds: lane.rounds }
    if (party.length && enemies.length) {
      lane.rounds++
      const dice = [rng?.d6?.() ?? d6(), rng?.d6?.() ?? d6()]
      need(dice.every(n => Number.isInteger(n) && n >= 1 && n <= 6), '副线骰面须为1–6')
      Object.assign(event, { dice, roll: dice[0] + dice[1], rounds: lane.rounds })
      event.isSuccess = event.roll >= 8
      if (event.isSuccess) for (const enemy of enemies) {
        const before = enemy.hp
        enemy.hp = Math.max(0, before - 15)
        event.enemyDamage.push({ id: enemy.id, before, dmg: before - enemy.hp, hp: enemy.hp })
      }
      else for (const actor of party) {
        const before = actor.state.hp
        applyDelta(actor, { hp: -10 })
        event.partyDamage.push({ id: actor.id, before, dmg: before - actor.state.hp, hp: actor.state.hp })
      }
    }
    const defeated = lane.enemies.every(id => !b.enemies.find(e => e.id === id)?.hp)
    const disabled = lane.party.every(id => s.characters[id].state.hp <= 0 || s.characters[id].state.status.includes('重伤'))
    if (defeated || disabled || lane.rounds >= lane.maxRounds) {
      mergeLane(s, lane); b.lanes.splice(i, 1)
      event.merged = true
      event.reason = defeated ? '副线敌人已倒下' : disabled ? '同伴失能' : '达到两轮上限'
    }
    events.push(event)
  }
  return events
}
export function nextRound(s, rng) {
  const b = battleOf(s)
  need(b.cursor >= b.order.length, '本轮还有未行动单位，不能跳过')
  if (terminal(s)) return { over: true, outcome: b.outcome, laneEvents: [] }
  for (const e of b.enemies) for (const dot of e.effects) if (dot.turns > 0 && e.hp > 0) {
    e.hp = Math.max(0, e.hp - dot.damage); dot.turns--; b.roundEvents.push({ dot: dot.type, target: e.id, damage: dot.damage, hp: e.hp })
  }
  const laneEvents = resolveSideLanes(s, rng)
  b.history.push({ tick: b.tick, events: b.roundEvents, ...(laneEvents.length ? { lanes: laneEvents } : {}) }); b.roundEvents = []
  if (terminal(s)) return { over: true, outcome: b.outcome, laneEvents }
  const result = advanceRound(b)
  if (result.over) finish(s, result.outcome)
  else {
    b.tick++; b.cursor = 0; b.acted = {}; b.deferredJoins = []
    b.order.sort((a, z) => z.initiative - a.initiative || (a.side === z.side ? 0 : a.side === 'party' ? -1 : 1))
    for (const a of battleCharacters(s)) { a.stance = '攻击'; a.moved = false }
    skipInactive(s)
  }
  return { ...result, laneEvents }
}
