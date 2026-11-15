import fs from 'node:fs'
import { validateEnemyProfiles } from '../engine/enemy-profiles.js'
import { COMBAT_TEMPLATES } from '../engine/enemies.js'

const source = new URL('../../../light_rule/enemies.json', import.meta.url)
const target = new URL('../data/enemies.json', import.meta.url)
const markdown = new URL('../../../light_rule/enemy_setting.md', import.meta.url)
const raw = fs.readFileSync(source, 'utf8')
const doc = validateEnemyProfiles(JSON.parse(raw))
const bossIndex = doc.entries.filter(e => e.mainline).map(({ id, name, aliases, element, combatTemplate, mainline }) => ({ id, name, aliases, element, combatTemplate, mainline }))
const clean = text => text.replaceAll('|', '｜').replace(/\r?\n/g, '<br>')
const regular = doc.entries.filter(e => e.section === 'regular')
const bosses = doc.entries.filter(e => ['boss', 'legend'].includes(e.section))
const additional = doc.entries.filter(e => e.section === 'additional')
const template = e => e.combatTemplate ? `${e.combatTemplate}（${COMBAT_TEMPLATES[e.combatTemplate].label}）` : '待确认，不自动套用'
const table = entries => '| 名称 | 资料类别 | 战斗模板 | 外观正文（text） |\n|---|---|---|---|\n'
  + entries.map(e => `| ${e.name} | ${e.kind === 'family' ? '通称/家族，具体变体须另查' : e.kind === 'variant' ? '独立变体' : '独立敌种'} | ${template(e)} | ${clean(e.text) || '待补充'} |`).join('\n')
const block = `${table(regular)}\n\n### 主线首领外观与背景资料\n\n正文为参考资料转述与待复核外观简述；各条sources保留官方入口及来源类型，不把官方站点的社区条目或公告转载冒充官网原文。后文主线首领表说明交战目标及跑团简化。\n\n${table(bosses)}\n\n### 独立敌种与变体补充\n\n这些条目从原来一句话提到的对象中拆出，不表示它们是某个旧具名模板的成员。未核实的外观、关系与模板均待补充；不自动继承别条目的text。\n\n${table(additional)}`
const before = fs.readFileSync(markdown, 'utf8')
const begin = '<!-- ENEMY_PROFILES_BEGIN -->', end = '<!-- ENEMY_PROFILES_END -->'
const start = before.indexOf(begin), stop = before.indexOf(end)
if (start < 0 || stop < start) throw new Error('缺少敌种资料镜像边界，拒绝覆盖其他规则')
let next = before.slice(0, start + begin.length) + '\n' + block + '\n' + before.slice(stop)
const bossBegin = '<!-- MAINLINE_BOSSES_BEGIN -->', bossEnd = '<!-- MAINLINE_BOSSES_END -->'
const bossStart = next.indexOf(bossBegin), bossStop = next.indexOf(bossEnd)
if (bossStart < 0 || bossStop < bossStart) throw new Error('缺少主线首领说明边界，拒绝覆盖其他规则')
const bossTable = '| 名称 | 主线地区 | 主机制 | 本场目标 | 跑团改编与实现边界 |\n|---|---|---|---|---|\n'
  + doc.entries.filter(e => e.mainline).map(e => `| ${e.name} | ${e.mainline.region} | ${COMBAT_TEMPLATES[e.combatTemplate].mechanic} | ${clean(e.mainline.objective)} | ${clean(e.mainline.adaptation)} |`).join('\n')
const sources = doc.entries.filter(e => e.mainline).map(e => `- **${e.name}**：${e.sources.map(s => `[${s.title}](${s.url})`).join('；')}。`).join('\n')
next = next.slice(0, bossStart + bossBegin.length) + '\n' + bossTable + '\n\n### 名称及描述参考\n\n以下链接区分官方发布、官方站点资料与公告转载。正文为本项目转述，不是官方原文；链接可核验名称及背景，不代表所有细部外观和本跑团数值都已获官方确认。猎月人及月之权能博士的细部外观仍待逐画面复核。\n\n' + sources + '\n' + next.slice(bossStop)
fs.writeFileSync(target, raw)
fs.writeFileSync(new URL('../data/mainline-bosses.json', import.meta.url), JSON.stringify(bossIndex, null, 2) + '\n')
if (next !== before) fs.writeFileSync(markdown, next)
console.log(`敌种资料构建完成：${doc.entries.length}条、主线首领${bossIndex.length}条；text逐字复制，仅更新MD两个标记区。`)
