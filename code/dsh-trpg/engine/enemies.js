import fs from 'node:fs'

/** 仅加载首领索引；长篇text由profile按需读取。数值不是原游戏复刻。 */
const mainlineBosses = JSON.parse(fs.readFileSync(new URL('../data/mainline-bosses.json', import.meta.url), 'utf8'))
export const ENCOUNTER_COST = Object.freeze({ 1: 1, 2: 2, 3: 4 })
export const ENCOUNTER_BUDGET = 4

const rows = [
  ['丘丘人', 1, null, '普通'],
  ['丘丘射手', 1, null, '远程'],
  ['史莱姆', 1, null, '元素'],
  ['盗宝团斥候', 1, null, '普通'],
  ['盗宝团药剂师', 1, null, '元素'],
  ['野伏众', 1, null, '普通'],
  ['蕈兽', 1, '草', '元素'],
  ['丘丘暴徒', 2, null, '蓄力'],
  ['愚人众先遣队', 2, null, '护甲'],
  ['镀金旅团术士', 2, null, '召唤'],
  ['发条机关', 2, null, '核心'],
  ['狂猎幽徒', 2, null, '锚点'],
  ['妖精戍卫', 2, '冰', '护甲'],
]

/** 中性模板直接声明威胁和机制，不依赖已移除的旧首领名称。 */
export const COMBAT_TEMPLATES = Object.freeze(Object.fromEntries([
  ['minion-melee', '杂兵·近战', 1, '普通'],
  ['minion-ranged', '杂兵·远程', 1, '远程'],
  ['minion-elemental', '杂兵·元素', 1, '元素'],
  ['elite-charge', '劲敌·蓄力', 2, '蓄力'],
  ['elite-armor', '劲敌·护甲', 2, '护甲'],
  ['elite-summon', '劲敌·召唤', 2, '召唤'],
  ['elite-core', '劲敌·核心', 2, '核心'],
  ['elite-anchor', '劲敌·锚点', 2, '锚点'],
  ['boss-core', '首领·核心', 3, '核心'],
  ['boss-charge', '首领·蓄力', 3, '蓄力'],
  ['boss-armor', '首领·护甲', 3, '护甲'],
  ['boss-summon', '首领·召唤', 3, '召唤'],
  ['boss-anchor', '首领·锚点', 3, '锚点'],
].map(([id, label, threat, mechanic]) => [id, Object.freeze({ id, label, threat, mechanic })])))
export function listCombatTemplates() { return Object.values(COMBAT_TEMPLATES) }

export const ENEMY_ROSTER = Object.freeze(Object.fromEntries([
  ...rows.map(([name, threat, element, mechanic]) => [name, Object.freeze({ name, threat, element, mechanic })]),
  ...mainlineBosses.map(boss => [boss.name, Object.freeze({ name: boss.name, threat: 3, element: boss.element,
    mechanic: COMBAT_TEMPLATES[boss.combatTemplate].mechanic,
    mainline: { profileId: boss.id, ...boss.mainline } })]),
]))

export function listEnemies() {
  // 名录只给轻量索引；单场目标与长篇改编说明按需profile/开战读取。
  return Object.values(ENEMY_ROSTER).map(({ mainline, ...e }) => ({ ...e, cost: ENCOUNTER_COST[e.threat],
    ...(mainline ? { mainline: { profileId: mainline.profileId, region: mainline.region } } : {}) }))
}

/** 别名仅定位同一首领；不恢复已移除的旧首领。 */
const aliases = Object.freeze({
  '盗宝团·斥候': '盗宝团斥候',
  '盗宝团·火之药剂师': '盗宝团药剂师',
  '盗宝团·雷之药剂师': '盗宝团药剂师',
  '盗宝团·水之药剂师': '盗宝团药剂师',
  '盗宝团·冰之药剂师': '盗宝团药剂师',
  '野伏·阵刀番': '野伏众',
  '荒野幽徒': '狂猎幽徒',
  ...Object.fromEntries(mainlineBosses.flatMap(boss => boss.aliases.map(alias => [alias, boss.name]))),
})

export function resolveEnemy(input) {
  if (!input || typeof input !== 'object') throw new Error('resolveEnemy: 敌人必须是对象')
  const requested = input.template ?? input.name
  const key = Object.hasOwn(aliases, requested) ? aliases[requested] : requested
  const generic = input.template !== undefined && Object.hasOwn(COMBAT_TEMPLATES, input.template) ? COMBAT_TEMPLATES[input.template] : undefined
  if (generic) {
    if (typeof input.name !== 'string' || !input.name.trim() || input.name.length > 120) throw new Error('中性模板须同时指定实际敌人name，不能把模板当作敌种')
    if (['minion-elemental'].includes(generic.id) && !input.element) throw new Error('元素模板须显式指定实际元素')
  }
  const def = generic ? { name: generic.id, threat: generic.threat, mechanic: generic.mechanic, element: null }
    : Object.hasOwn(ENEMY_ROSTER, key) ? ENEMY_ROSTER[key] : undefined
  if (input.template !== undefined && def === undefined) throw new Error(`未知敌人模板「${input.template}」`)
  if (def === undefined && input.threat === undefined) throw new Error('敌人必须指定已启用模板或显式 threat')
  if (def !== undefined && input.threat !== undefined && input.threat !== def.threat) {
    throw new Error(`敌人模板「${key}」的威胁等级为 ${def.threat}，不能另传 ${input.threat}`)
  }
  const threat = def?.threat ?? input.threat
  if (!Number.isInteger(threat) || !Object.hasOwn(ENCOUNTER_COST, threat)) throw new Error('敌人威胁必须为 1、2 或 3')
  const element = input.element ?? def?.element ?? null
  if (element !== null && !['风', '岩', '雷', '草', '水', '火', '冰'].includes(element)) {
    throw new Error('敌人元素必须是已知七元素之一；月矩力仅为能源描述')
  }
  return {
    ...input,
    name: def?.mainline ? def.name : input.name ?? def?.name,
    template: def?.name ?? null,
    threat,
    element,
    mechanic: def?.mechanic ?? '普通',
    ...(def?.mainline ? { mainline: structuredClone(def.mainline) } : {}),
  }
}

/** 限制整场预算，避免每个敌人都按完整首领预算叠加。 */
export const ENCOUNTER_LIMITS = Object.freeze({
  standard: Object.freeze({ budget: 4, maxUnits: 4 }),
  independent: Object.freeze({ budget: 2, maxUnits: 2, soloBossRules: true, allowBossOnly: true }),
  accompanied: Object.freeze({ budget: 3, maxUnits: 3, soloBossRules: true, allowBossOnly: true }),
})

export function validateEncounter(enemies, { budget = ENCOUNTER_BUDGET, maxUnits = 4, soloBossRules = false, allowBossOnly = false } = {}) {
  if (!Array.isArray(enemies) || enemies.length === 0) throw new Error('遭遇至少需要 1 个敌人单位')
  if (enemies.length > maxUnits) throw new Error(`本场遭遇最多 ${maxUnits} 个独立单位；更多敌人须作为背景威胁或分批登场`)
  const bossOnly = soloBossRules && allowBossOnly && enemies.length === 1 && enemies[0].threat === 3
  if (soloBossRules && enemies.some((enemy) => enemy.threat === 3) && !bossOnly) throw new Error('独行首领遭遇须为唯一敌方单位，不能额外附带其他敌人')
  const cost = enemies.reduce((sum, enemy) => sum + ENCOUNTER_COST[enemy.threat], 0)
  const effectiveBudget = bossOnly ? ENCOUNTER_COST[3] : budget
  if (!Number.isFinite(cost) || cost > effectiveBudget) throw new Error(`遭遇超出 ${effectiveBudget} 点预算：杂兵 1、劲敌 2、首领 4`)
  return { cost, budget: effectiveBudget }
}
