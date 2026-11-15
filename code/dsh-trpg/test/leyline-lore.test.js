import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { searchLore } from '../engine/lore.js'
import { readGuidance } from '../engine/guidance.js'

test('地脉及世界树基础资料分别按事实与地区解锁，不从原稿公开后期焚树和灵魂真相', () => {
  const state = (index, flags = {}, max = '剧情') => ({ timeline: { index }, world: { flags }, settings: { spoiler_max: max } })
  const query = (s, text) => searchLore(s, { query: text }).hits
  assert.deepEqual(query(state(1), '地脉'), [])
  const early = state(1, { leyline_basics_known: true, irminsul_basics_known: true })
  assert.deepEqual(query(early, '地脉').map(e => e.id), ['leyline-basics'])
  assert.deepEqual(query(early, '世界树'), [])
  const later = state(4, { leyline_basics_known: true, irminsul_basics_known: true })
  assert.deepEqual(query(later, '世界树').map(e => e.id), ['irminsul-basics'])
  assert.doesNotMatch(JSON.stringify(query(later, '地脉')), /火神之心|焚烧|阿如|灵魂最终|天理强迫/)
  assert.deepEqual(query(state(9, later.world.flags, '公开'), '世界树'), [])
  const original = structuredClone(later)
  query(later, '忍冬之树')
  assert.deepEqual(later, original)
})

test('连续性指引包含地脉读取与后期状态边界，来源更正同步到主线正本和人物资料', () => {
  const continuity = JSON.stringify(readGuidance({ topic: 'continuity' }))
  assert.match(continuity, /地脉记录与世界树的阶段边界/)
  assert.match(continuity, /不能一概标为同人/)
  assert.match(continuity, /不创造未知记录/)
  const source = fs.readFileSync(new URL('../../../docs/rules/mainline-rules.md', import.meta.url), 'utf8')
  assert.equal(source, fs.readFileSync(new URL('../prompt/mainline-rules.md', import.meta.url), 'utf8'))
  const timeline = fs.readFileSync(new URL('../../../docs/rules/timeline.md', import.meta.url), 'utf8')
  assert.match(timeline, /判断撤销/)
  assert.doesNotMatch(timeline, /“世界树污染、阿如替代、借火神之心焚树”等同人后续/)
  const doc = JSON.parse(fs.readFileSync(new URL('../data/characters/zhidong.json', import.meta.url), 'utf8'))
  assert.match(doc.entries.find(e => e.id === 'zhidong-011').text, /不再整体归为同人/)
})
