import fs from 'node:fs'
import { COMBAT_TEMPLATES } from './enemies.js'

export function validateEnemyProfiles(doc) {
  if (doc?.schemaVersion !== 1 || !Array.isArray(doc.entries)) throw new Error('敌种资料格式无效')
  const ids = new Set()
  for (const entry of doc.entries) {
    if (!/^[a-z][a-z0-9-]+$/.test(entry.id) || ids.has(entry.id)) throw new Error('敌种id无效或重复')
    ids.add(entry.id)
    if (typeof entry.name !== 'string' || !entry.name.trim() || typeof entry.text !== 'string') throw new Error('敌种须有name及text正文')
    if (entry.aliases !== undefined && (!Array.isArray(entry.aliases) || entry.aliases.some(a => typeof a !== 'string' || !a.trim() || a.length > 80))) throw new Error('敌种aliases须为有效名称数组')
    if (entry.mainline !== undefined) {
      if (entry.section !== 'boss' || !['region', 'objective', 'adaptation'].every(k => typeof entry.mainline[k] === 'string' && entry.mainline[k].trim())) throw new Error('主线首领须声明地区、交战目标与改编边界')
      if (!entry.combatTemplate?.startsWith('boss-') || !entry.text.trim() || !Array.isArray(entry.sources) || !entry.sources.length) throw new Error('主线首领须有首领模板、text和来源')
    }
    if (!['family', 'enemy', 'variant'].includes(entry.kind)) throw new Error('敌种kind须为family/enemy/variant')
    if (entry.combatTemplate !== null && !Object.hasOwn(COMBAT_TEMPLATES, entry.combatTemplate)) throw new Error('敌种引用了不存在的战斗模板')
    if (!['user-draft', 'pending'].includes(entry.reviewStatus)) throw new Error('敌种资料审核状态无效')
    if (entry.element !== null && !['风', '岩', '雷', '草', '水', '火', '冰'].includes(entry.element)) throw new Error('敌种元素须为已知元素或null')
  }
  for (const entry of doc.entries) if (entry.parentId && (!ids.has(entry.parentId) || entry.parentId === entry.id)) throw new Error('敌种parentId须指向不同的现有条目')
  const names = new Set()
  for (const entry of doc.entries) for (const name of [entry.name, ...(entry.aliases ?? [])]) {
    if (names.has(name)) throw new Error('敌种名称或别名重复')
    names.add(name)
  }
  return doc
}

export function enemyProfiles(input, sourceDocument) {
  if (['file', 'path', 'text', 'combatTemplate'].some(key => input[key] !== undefined)) throw new Error('敌种查询不接受文件路径、外部正文或模板覆盖')
  const query = typeof input.query === 'string' ? input.query.trim() : ''
  if (input.id !== undefined && (typeof input.id !== 'string' || !/^[a-z][a-z0-9-]+$/.test(input.id))) throw new Error('敌种id无效')
  if (!input.id && (typeof query !== 'string' || !query || query.length > 80)) throw new Error('敌种查询须传1–80字query或id')
  const limit = input.limit ?? 5
  if (!Number.isInteger(limit) || limit < 1 || limit > 10) throw new Error('limit须为1–10')
  const doc = validateEnemyProfiles(sourceDocument ?? JSON.parse(fs.readFileSync(new URL('../data/enemies.json', import.meta.url), 'utf8')))
  const matches = doc.entries.filter(e => input.id ? e.id === input.id : [e.name, ...(e.aliases ?? [])].some(name => name.includes(query)))
  const metadata = ({ text, ...entry }) => entry
  const notice = '仅供GM：text为资料草稿，来源及核验范围见条目，不是官方原文；family不是具体外观。子项不继承父类外观，pending或无模板时先补充/确认，不凭空描写或开战；模板不自动授予额外能力，不代表实际在场。主线首领先核对章节与在世状态，胜利不自动完成危机，mainline.adaptation说明简化边界。'
  if (input.op === 'search') return { audience: 'GM', matches: matches.slice(0, limit).map(metadata), total: matches.length, notice }
  const exact = input.id ? matches[0] : matches.find(e => e.name === query || e.aliases?.includes(query))
  const entry = exact ?? (matches.length === 1 ? matches[0] : null)
  return entry ? { audience: 'GM', enemy: entry, template: entry.combatTemplate ? COMBAT_TEMPLATES[entry.combatTemplate] : null, notice }
    : { audience: 'GM', matches: matches.slice(0, limit).map(metadata), notice: matches.length ? '有多个敌种，先用id选择，不能拼接不同外观。' : '未找到敌种资料，不能将未知敌种自动归入已知模板。' }
}
