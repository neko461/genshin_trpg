import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { Runtime } from '../engine/runtime.js'
import { Journal } from '../engine/journal.js'
import { readGuidance } from '../engine/guidance.js'
import { STATIONS } from '../engine/campaign.js'

function fixture(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'trpg-honors-'))
  t.after(() => fs.rmSync(root, { recursive: true, force: true }))
  const r = new Runtime({ root })
  let serial = 0
  const call = (tool, input, extra = {}) => r.execute({ tool, mode: 'solo', slot: 'case', input, requestId: `h_${++serial}`, ...extra })
  const read = () => call('trpg_save', { op: 'load' }).state
  call('trpg_save', { op: 'new' })
  const fact = '旅行者完成特瓦林净化，骑士团公开感谢其协助平息风灾，并授予本团称号“风灾协助者”。'
  call('trpg_state', { op: 'addFact', text: fact })
  const input = { op: 'awardHonor', subject: 'traveler', title: '风灾协助者', issuer: '西风骑士团', recognition: 'official', deed: '净化特瓦林，协助平息风灾', channels: ['骑士团公开通告', '冒险家协会来往信函'], evidence: [{ factIndex: 1, expectedText: fact }] }
  const award = (patch = {}, args = {}) => call('trpg_state', { ...input, ...patch }, { expectedRevision: read().revision, ...args })
  return { root, r, call, read, award, input }
}

test('旅行者未结识也能记录公开认可，不生成角色或改变同行；读称号不写档', t => {
  const f = fixture(t), before = f.read()
  const out = f.award()
  assert.equal(out.honor.subject, 'traveler')
  assert.equal(out.honor.evidence[0].text, f.input.evidence[0].expectedText)
  assert.deepEqual(out.state.characters, before.characters)
  assert.deepEqual(out.state.party, before.party)
  const settled = f.read()
  assert.equal(f.call('trpg_state', { op: 'honors', subject: 'traveler' }).honors.length, 1)
  assert.deepEqual(f.read(), settled)
})

test('称号随换国、重启和读取分支持久保留；不把下一国视为已获认可', t => {
  const f = fixture(t)
  f.award()
  const out = f.call('trpg_state', { op: 'nextStation', reason: '危机已解决且实际交代余波' })
  assert.equal(out.timeline.name, '璃月')
  assert.equal(out.warnings.length, 0)
  assert.equal(out.state.world.honors[0].station, '蒙德')
  const restarted = new Runtime({ root: f.root })
  assert.deepEqual(restarted.execute({ tool: 'trpg_save', mode: 'solo', slot: 'case', input: { op: 'load' } }).state.world.honors, out.state.world.honors)
  const cp = f.call('trpg_save', { op: 'checkpoint', name: '称号回溯', description: '已抵璃月' })
  const checkpointId = cp.checkpoint?.id ?? cp.id
  assert.ok(checkpointId)
  f.call('trpg_save', { op: 'branch', checkpointId, targetSlot: 'branch', playerConfirmed: true })
  const branch = restarted.execute({ tool: 'trpg_save', mode: 'solo', slot: 'branch', input: { op: 'load' } })
  assert.deepEqual(branch.state.world.honors, out.state.world.honors)
})

test('称号不提前授予、不重复领取、证据错误/过期均原子拒绝', t => {
  const f = fixture(t), before = f.read()
  for (const patch of [{ station: '璃月' }, { station: '回蒙德·风花节' }, { subject: 'npc' }, { recognition: 'god' }, { channels: [] }, { evidence: [] }, { evidence: [{ factIndex: 1, expectedText: '捏造事迹' }] }, { damage: 50 }]) {
    assert.throws(() => f.award(patch))
    assert.deepEqual(f.read(), before)
  }
  assert.throws(() => f.call('trpg_state', f.input), /expectedRevision/)
  assert.throws(() => f.award({}, { expectedRevision: before.revision - 1 }), /状态已更新/)
  const out = f.award({}, { requestId: 'one_honor' })
  assert.equal(f.award({}, { requestId: 'one_honor' }).replayed, true)
  assert.throws(() => f.award(), /已有称号/)
  assert.deepEqual(f.read(), out.state)
})

test('旧档没有honors只读为空；漏记提醒不阻止旧档换站或自动补奖', t => {
  const f = fixture(t)
  const journal = new Journal(f.root, 'solo', 'case')
  const legacy = structuredClone(journal.records().at(-1).after)
  delete legacy.world.honors
  legacy.revision++
  journal.appendRawForTest(legacy)
  assert.deepEqual(f.call('trpg_state', { op: 'honors' }).honors, [])
  assert.equal(f.read().world.honors, undefined)
  const out = f.call('trpg_state', { op: 'nextStation', reason: '旧档已实际完成' })
  assert.equal(out.timeline.name, '璃月')
  assert.equal(out.warnings[0].kind, 'chapter_honor_missing')
  assert.equal(out.warnings[0].station, '蒙德')
  assert.equal(out.state.world.honors, undefined)
})

test('结章宣告提示漏记；实际登记后不重复提示，风花节不重复索取', t => {
  const f = fixture(t)
  let out = f.call('trpg_narrate', { text: '蒙德篇结束。' })
  assert.ok(out.warnings.some(w => w.kind === 'chapter_honor_missing'))
  f.award()
  out = f.call('trpg_narrate', { text: '蒙德篇结束。' })
  assert.ok(!out.warnings.some(w => w.kind === 'chapter_honor_missing'))
  f.call('trpg_save', { op: 'new', startStation: '回蒙德·风花节' }, { slot: 'festival' })
  out = f.call('trpg_state', { op: 'nextStation', reason: '节庆结束' }, { slot: 'festival' })
  assert.equal(out.warnings.length, 0)
})

test('自机可分别登记实际贡献，不提升数值或顶替旅行者称号', t => {
  const f = fixture(t)
  f.call('trpg_char', { op: 'create', id: 'pc', name: '自机' })
  f.call('trpg_state', { op: 'addFact', text: '自机保护净化现场，获守卫们称为“旧城守护者”。' })
  const before = f.read()
  const out = f.award({ subject: 'pc', title: '旧城守护者', recognition: 'public', issuer: '现场守卫', deed: '保护净化现场', channels: ['现场守卫口耳相传'], evidence: [{ factIndex: 2, expectedText: before.world.known_facts[1] }] })
  assert.deepEqual(out.state.characters, before.characters)
  assert.deepEqual(out.state.relations, before.relations)
  assert.deepEqual(f.call('trpg_state', { op: 'honors', subject: 'traveler' }).honors, [])
  assert.equal(f.call('trpg_state', { op: 'nextStation', reason: '已完成' }).warnings[0].kind, 'chapter_honor_missing')
})

test('分层主持与连续性入口均能读到称号检查，不依赖全量提示词', () => {
  for (const topic of ['core', 'mainline', 'continuity']) {
    const output = JSON.stringify(readGuidance({ topic }, { slot: 'new_case' }))
    assert.match(output, /awardHonor/)
    assert.match(output, /honors/)
  }
})

test('各地区分层指引提供当前民间称呼与限用条件，不加载其他地区称号表', () => {
  const expected = { 蒙德: '荣誉骑士', 璃月: '璃月的大英雄', 稻妻: '剑鱼二番队队长', 须弥: '最初的贤者', 枫丹: '荣誉高级研究员', 纳塔: '杜麦尼', '回蒙德·风花节': '荣誉骑士', 挪德卡莱: '不编“狂猎终结者”', 至冬: '不提前编女皇敕封' }
  for (const station of STATIONS) {
    const chapter = JSON.stringify(readGuidance({ topic: 'chapter' }, { slot: 'new_case', station }))
    assert.ok(chapter.includes(expected[station]), station)
    assert.match(chapter, /仅GM候选，不是已获得清单/)
    assert.match(chapter, /日常优先用法/)
    const otherStation = station === '蒙德' ? '须弥' : '蒙德'
    if (station !== '回蒙德·风花节') assert.ok(!chapter.includes(`| ${otherStation} |`), '不得加载他国称号行')
  }
  const festival = JSON.stringify(readGuidance({ topic: 'chapter' }, { station: '回蒙德·风花节' }))
  assert.match(festival, /不重新授衔/)
  const inazuma = JSON.stringify(readGuidance({ topic: 'chapter' }, { station: '稻妻' }))
  assert.match(inazuma, /不让全稻妻居民、幕府军都按反抗军军衔称呼或服从/)
  const fontaine = JSON.stringify(readGuidance({ topic: 'chapter' }, { station: '枫丹' }))
  assert.match(fontaine, /科学院头衔不是预言主线自动奖励/)
})
