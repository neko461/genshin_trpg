import fs from 'node:fs'

const gmURL = new URL('../prompt/gm-system.md', import.meta.url)
const mainURL = new URL('../prompt/mainline-rules.md', import.meta.url)
// 每次读取 manifest：提示词热更新后无需重启插件即可反映章节映射变化。
function loadManifest() {
  return JSON.parse(fs.readFileSync(new URL('../data/guidance-manifest.json', import.meta.url), 'utf8'))
}

// These two partitions include every byte of the authoritative sources. IDs are
// independent of line numbers; a new source heading must update this manifest.
export function guidanceSections(sources = {}) {
  const gm = sources.gm ?? fs.readFileSync(gmURL, 'utf8')
  const main = sources.mainline ?? fs.readFileSync(mainURL, 'utf8')
  const partition = (source, text, pattern) => {
    const definitions = loadManifest().filter(section => section.source === source && !section.parent)
    const starts = [...text.matchAll(pattern)].map(match => match.index)
    if (starts[0] !== 0) starts.unshift(0)
    if (starts.length !== definitions.length) throw new Error(`主持资料${source}章节结构变化，请更新固定ID映射`)
    return starts.map((start, index) => {
      const textPart = text.slice(start, starts[index + 1] ?? text.length)
      if (textPart.match(/^#{1,3} (.+)/m)?.[1] !== definitions[index].heading) throw new Error(`主持资料固定章节变更：${definitions[index].id}`)
      return { id: definitions[index].id, source, text: textPart }
    })
  }
  return [
    ...partition('gm', gm, /^# /gm),
    ...partition('mainline', main, /^## /gm),
  ]
}

// Child IDs are views into a parent, not duplicate parts of the byte partition.
export function guidanceSubsections(sections = guidanceSections()) {
  return loadManifest().filter(section => section.parent).map(definition => {
    const parent = sections.find(section => section.id === definition.parent)
    if (!parent || parent.source !== definition.source) throw new Error(`主持资料子节父ID无效：${definition.id}`)
    return { id: definition.id, source: definition.source, parent: definition.parent,
      topic: definition.topic, text: subsection(sections, definition.parent, definition.heading) }
  })
}

const excludeLegacy = text => text.split(/\r?\n\s*\r?\n/).filter(p => !/adventure_01|米娜/.test(p)).join('\n\n')
const sectionResult = (id, text) => ({ id, heading: text.match(/^#{1,3} (.+)/m)?.[1] ?? id, paragraphs: text.trim().split(/\r?\n\s*\r?\n/) })

function subsection(sections, id, heading) {
  const source = sections.find(section => section.id === id)?.text
  const matches = [...(source ?? '').matchAll(/^### (.+)\r?$/gm)].filter(match => match[1].trim() === heading)
  if (matches.length !== 1) throw new Error(`主持资料固定章节缺失或重复：${id}/${heading}`)
  const start = matches[0].index
  return source.slice(start).split(/\r?\n#{1,3} /, 1)[0]
}

function chapterText(sections, station, playableEncounter) {
  const text = sections.find(section => section.id === 'mainline.chapters').text
  const row = text.split(/\r?\n/).find(line => line.startsWith(`| ${station}（`))
  if (!row) throw new Error('当前站点没有对应章节，请核对station')
  const header = text.split(/\r?\n/).find(line => line.startsWith('| 地区'))
  const calls = subsection(sections, 'mainline.continuity', '地区称号与民间称呼对照（2026-10-28）')
  const localStation = station === '回蒙德·风花节' ? '蒙德' : station
  const localRow = calls.split(/\r?\n/).find(line => line.startsWith(`| ${localStation} |`))
  if (!localRow) throw new Error('当前站点缺少地区称呼规范')
  const localCalls = `当地称号与民间称呼（仅GM候选，不是已获得清单）：以本档授予/接触及公开传播事实为准，优先当地日常叫法；组织头衔和个人昵称限于对应使用者，未知或未发生时不预发。${station === '回蒙德·风花节' ? '重访沿用蒙德已有称呼，不重新授衔。' : ''}\n| 地区 | 日常优先用法 | 限定称号与使用者 | 生效条件与禁用范围 |\n${localRow}`
  const chapter = `${header ?? '| 地区 | 进入状态 | 参与方向 | 收束依据 |'}\n${row}\n\n${localCalls}\n\n${playableEncounter}`
  if (station === '纳塔') return `${chapter}\n\n${subsection(sections, 'mainline.chapters', '纳塔夜神之国、古名与还魂边界（2026-10-29）')}`
  if (station === '挪德卡莱') return `${chapter}\n\n${subsection(sections, 'mainline.chapters', '挪德卡莱人物出场与月之权能阶段（2026-10-29）')}`
  return station === '蒙德' ? `${chapter}\n\n${subsection(sections, 'mainline.chapters', '蒙德关键进程与原创调查的边界')}\n\n${subsection(sections, 'mainline.chapters', '不依赖旅行者入队的参与路径')}` : chapter
}

export function readGuidance(input, { slot, station = '蒙德' } = {}) {
  const sections = guidanceSections()
  const children = guidanceSubsections(sections)
  const available = [...sections, ...children]
  const topic = input.topic
  let selected
  if (input.sectionId) {
    const legacyGM = ['gm.writing-full', 'gm.geography', 'gm.difficulty', 'gm.companions'].includes(input.sectionId)
    const found = available.find(section => section.id === input.sectionId)
      ?? (legacyGM ? { ...sections.find(s => s.id === 'gm.hosting'), id: input.sectionId } : null)
    if (!found) throw new Error('未知sectionId；请先guidance topic:catalog读取固定ID')
    if (found.id === 'mainline.legacy' && slot !== 'adventure_01') throw new Error('旧槽位特例仅适用于adventure_01')
    selected = [{ ...found, text: slot === 'adventure_01' ? found.text : excludeLegacy(found.text) }]
  } else if (topic === 'catalog') {
    return { audience: 'GM', topic, sections: available.map(({ id, text, parent }) => ({ id, ...(parent ? { parent } : {}), heading: text.match(/^#{1,3} (.+)/m)?.[1] ?? id })),
      topics: ['core', 'mainline', 'chapter', 'mondstadt', 'continuity', 'writing', 'writing-full', 'geography', 'difficulty', 'companions', 'creation', 'legacy', ...children.map(s => s.topic).filter(Boolean)] }
  } else if (topic === 'core') selected = [{ id: 'core', text: fs.readFileSync(gmURL, 'utf8') }]
  else if (topic === 'mainline') selected = sections.filter(s => ['mainline.intro', 'mainline.causality', 'mainline.direction', 'mainline.play', 'mainline.growth'].includes(s.id))
  else if (topic === 'chapter') {
    const encounter = children.find(section => section.id === 'mainline.chapters.playable-encounter')
    if (!encounter) throw new Error('主持资料缺少实机角色相遇规则')
    selected = [{ id: `chapter.${station}`, text: chapterText(sections, station, encounter.text) }]
  } else if (topic === 'mondstadt') selected = [{ id: 'chapter.mondstadt', text: subsection(sections, 'mainline.chapters', '蒙德关键进程与原创调查的边界') }]
  else if (topic === 'continuity') selected = sections.filter(s => s.id === 'mainline.continuity')
  else if (children.some(s => s.topic === topic && topic)) selected = children.filter(s => s.topic === topic)
  else if (topic === 'writing') {
    const host = sections.find(s => s.id === 'gm.hosting')
    selected = host.text.includes('### 关键场景对话自检（后台执行）')
      ? [{ id: 'writing.check', text: subsection(sections, 'gm.hosting', '关键场景对话自检（后台执行）') }] : [host]
  }
  else if (['writing-full', 'geography', 'difficulty', 'companions'].includes(topic)) {
    selected = sections.filter(s => s.id === `gm.${topic}`)
    // The current compact system prompt replaces the former five GM documents.
    // Old topic names remain valid, but must not return empty or stale text.
    if (!selected.length) selected = sections.filter(s => s.id === 'gm.hosting')
  }
  else if (topic === 'creation') {
    const text = sections.find(s => s.id === 'gm.hosting').text
    const start = text.indexOf('## 零基础引导'), end = text.indexOf('## 开局与每轮')
    selected = [{ id: 'creation', text: start >= 0 && end > start ? text.slice(start, end) : text }]
  } else if (topic === 'legacy' && slot === 'adventure_01') {
    selected = [{ id: 'legacy.adventure-01', text: sections.map(s => s.text).join('\n').split(/\r?\n\s*\r?\n/).filter(p => /adventure_01|米娜/.test(p)).join('\n\n') }]
  } else throw new Error('guidance topic无效或旧槽位特例不适用于本档；请查询catalog')
  return { audience: 'GM', topic: topic ?? input.sectionId, sections: selected.map(({ id, text }) => sectionResult(id, slot === 'adventure_01' || topic === 'legacy' ? text : excludeLegacy(text))) }
}

export function stagedOpening(station, slot) {
  const chapter = readGuidance({ topic: 'chapter' }, { station, slot })
  return {
    gmInstructions: fs.readFileSync(gmURL, 'utf8'),
    gmMainline: chapter.sections.flatMap(section => section.paragraphs).join('\n\n'),
    guidancePlan: {
      profile: 'staged-v1', chapter: station,
      beforeCreation: 'creation', beforeCombat: ['difficulty', 'companions'], beforeRoute: 'geography',
      beforeKeyDialogue: ['writing', 'companions'], beforeChapterClosure: ['mainline', 'continuity', 'chapter'],
      rulesOnDemand: Object.fromEntries(['creation', 'checks', 'combat', 'equipment', 'recovery']
        .map(scope => [scope, { tool: 'trpg_rules', input: { scope } }])),
      beforeNPC: 'trpg_char profile(query:角色名)，多义时search再profile(id)；只读取当前需要扮演者的text，不加载全体角色。',
      reuse: '已读取且仍在当前上下文中的相同规则可沿用，不逐回合重复加载；主题缺失或不确定才补读。',
      recovery: '上下文压缩或规则不确定时按topic重读；profile:full可完整读取两份原始主持资料。',
      ...(slot === 'adventure_01' ? { slotSpecific: 'legacy' } : {}),
    },
  }
}
