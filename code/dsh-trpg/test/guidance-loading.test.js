import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { guidanceSections, guidanceSubsections, readGuidance, stagedOpening } from '../engine/guidance.js'
import { Runtime } from '../engine/runtime.js'
import { createTools } from '../lib/tools.js'
import { STATIONS } from '../engine/campaign.js'

test('开场按需数值规则给出可直接执行的工具与scope，且只读', t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'trpg-plan-'))
  t.after(() => fs.rmSync(root, { recursive: true, force: true }))
  const runtime = new Runtime({ root })
  const plan = stagedOpening('蒙德', 'routing_case').guidancePlan
  const expected = { creation: 'schemes', checks: 'difficulty', combat: 'attackPatterns', equipment: 'weapons', recovery: 'recovery' }
  assert.deepEqual(Object.keys(plan.rulesOnDemand), Object.keys(expected))
  for (const [scope, request] of Object.entries(plan.rulesOnDemand)) {
    assert.equal(request.tool, 'trpg_rules')
    const result = runtime.execute({ ...request, mode: 'solo', slot: 'routing_case' })
    assert.ok(Object.hasOwn(result, expected[scope]), scope)
  }
  assert.equal(plan.beforeCreation, 'creation')
  assert.ok(readGuidance({ topic: plan.beforeCreation }).sections.length)
  assert.deepEqual(fs.readdirSync(root), [])
})

test('固定章节映射逐字覆盖两份权威提示词，发布镜像不丢段', () => {
  const sections = guidanceSections()
  assert.equal(new Set(sections.map(section => section.id)).size, sections.length)
  for (const [source, file] of [['gm', 'gm-system'], ['mainline', 'mainline-rules']]) {
    assert.equal(sections.filter(section => section.source === source).map(section => section.text).join(''), fs.readFileSync(new URL(`../prompt/${file}.md`, import.meta.url), 'utf8'))
  }
  for (const section of sections) {
    const output = readGuidance({ sectionId: section.id }, { slot: 'adventure_01' })
    assert.equal(output.sections[0].paragraphs.join('\n\n').replace(/\r\n/g, '\n'), section.text.trim().replace(/\r\n/g, '\n').replace(/\n\s*\n/g, '\n\n'))
  }
})

test('主线入口覆盖节奏/调查/自由行动，地区入口按站点隔离未来与旧档', () => {
  const mainline = JSON.stringify(readGuidance({ topic: 'mainline' }, { slot: 'new_case' }))
  assert.match(mainline, /主线节奏/)
  assert.match(mainline, /主线调查的揭示与支线纵深/)
  assert.match(mainline, /任务设计的三个底线/)
  assert.doesNotMatch(mainline, /adventure_01|米娜/)
  for (const station of STATIONS) {
    const chapter = JSON.stringify(readGuidance({ topic: 'chapter' }, { station, slot: 'new_case' }))
    assert.ok(chapter.includes(station))
    assert.match(chapter, /较早的一次实质行动中安排至少一位/)
    if (station === '蒙德') {
      assert.match(chapter, /净化/)
      assert.match(chapter, /不依赖旅行者入队/)
      assert.doesNotMatch(chapter, /芙宁娜|玛薇卡|米娜|须弥/)
    }
  }
  assert.throws(() => readGuidance({ topic: 'legacy' }, { slot: 'new_case' }), /topic/)
  assert.throws(() => readGuidance({ sectionId: 'mainline.legacy' }, { slot: 'new_case' }), /旧槽位/)
  assert.match(JSON.stringify(readGuidance({ topic: 'legacy' }, { slot: 'adventure_01' })), /米娜/)
  assert.throws(() => readGuidance({ topic: '../../hidden' }), /topic/)
})

test('DSH默认分层开场，完整接口仍兼容；阶段查询不会新建或移动存档', t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'trpg-guidance-v2-'))
  t.after(() => fs.rmSync(root, { recursive: true, force: true }))
  const tool = createTools({ root }).find(tool => tool.name === 'trpg_char')
  const base = { mode: 'solo', slot: 'case', input: { op: 'opening' } }
  const staged = tool.execute(base)
  const full = tool.execute({ ...base, input: { op: 'opening', profile: 'full' } })
  assert.ok(JSON.stringify(staged).length < JSON.stringify(full).length / 3)
  assert.equal(full.gmInstructions, fs.readFileSync(new URL('../prompt/gm-system.md', import.meta.url), 'utf8'))
  assert.equal(full.gmMainline, fs.readFileSync(new URL('../prompt/mainline-rules.md', import.meta.url), 'utf8'))
  assert.match(staged.gmInstructions, /400–700/)
  assert.match(staged.gmInstructions, /两项有依据的优势/)
  assert.match(staged.gmInstructions, /公平裁定/)
  assert.match(staged.gmMainline, /净化/)
  assert.match(staged.gmMainline, /地区行动中的实机角色相遇/)
  const selected = tool.execute({ ...base, input: { op: 'opening', startStation: '璃月' } })
  assert.match(selected.gmMainline, /请仙典仪/)
  assert.doesNotMatch(selected.gmMainline, /特瓦林|芙宁娜/)
  assert.deepEqual(fs.readdirSync(root), [])
  const runtime = new Runtime({ root })
  runtime.execute({ tool: 'trpg_save', mode: 'solo', slot: 'case', input: { op: 'new', startStation: '璃月' } })
  const request = { tool: 'trpg_char', mode: 'solo', slot: 'case', input: { op: 'guidance', topic: 'chapter' } }
  assert.match(JSON.stringify(runtime.execute(request)), /请仙典仪/)
  const loaded = runtime.execute({ ...request, tool: 'trpg_save', input: { op: 'load' } })
  assert.equal(loaded.state.revision, 1)
})


test('专题子节ID和topic经真实Runtime可读且不夹带相邻专题、不建档', t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'trpg-subsections-'))
  t.after(() => fs.rmSync(root, { recursive: true, force: true }))
  const runtime = new Runtime({ root })
  const children = guidanceSubsections()
  const catalog = readGuidance({ topic: 'catalog' })
  assert.equal(children.length, 7)
  assert.ok(children.some(child => child.topic === 'encounters' && child.id === 'mainline.chapters.playable-encounter'))
  for (const child of children) {
    assert.ok(catalog.sections.some(s => s.id === child.id && s.parent === child.parent))
    for (const selector of [{ topic: child.topic }, { sectionId: child.id }]) {
      const out = runtime.execute({tool:'trpg_char', mode:'solo', slot:'subsections', input:{op:'guidance', ...selector}})
      assert.equal(out.sections.length, 1)
      assert.equal(out.sections[0].id, child.id)
      const text = out.sections[0].paragraphs.join('\n\n')
      assert.match(text, /阶段锁定/)
      for (const other of children.filter(c => c.id !== child.id)) assert.ok(!text.includes(other.text.split('\n')[0]))
    }
  }
  assert.deepEqual(fs.readdirSync(root), [])
})

test('标题增删改名和子节漂移会被映射验收拒绝，正文编辑不影响固定ID', () => {
  const gm = fs.readFileSync(new URL('../prompt/gm-system.md', import.meta.url), 'utf8')
  const mainline = fs.readFileSync(new URL('../prompt/mainline-rules.md', import.meta.url), 'utf8')
  assert.throws(() => guidanceSections({gm: gm + '\n# 未映射标题\n'}), /章节结构变化/)
  assert.throws(() => guidanceSections({mainline: mainline.replace(/^## .+\r?\n/m, '')}), /章节结构变化/)
  assert.throws(() => guidanceSections({mainline: mainline.replace('## 五、阶段记录与知识隔离', '## 五、改名')}), /固定章节变更/)
  const heading = '### 深渊污染与禁忌知识的裁定边界（2026-10-29）'
  assert.throws(() => guidanceSubsections(guidanceSections({mainline: mainline.replace(heading, '### 改名')})), /缺失或重复/)
  assert.throws(() => guidanceSubsections(guidanceSections({mainline: mainline.replace(heading, heading + '\n\n' + heading)})), /缺失或重复/)
  assert.deepEqual(guidanceSections({mainline: mainline + '\n正文补充\n'}).map(s => s.id), guidanceSections().map(s => s.id))
})
