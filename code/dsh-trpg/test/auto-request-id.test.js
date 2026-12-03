import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import { Runtime } from '../engine/runtime.js'
import { createTools } from '../lib/tools.js'
import { normalizeRequestId } from '../lib/player-check.js'

const REQUEST_ID = /^[a-zA-Z0-9_-]{1,48}$/

function fixture(t, askPlayer) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'trpg-auto-id-'))
  t.after(() => fs.rmSync(root, { recursive: true, force: true }))
  const runtime = new Runtime({ root })
  const call = (tool, input) => runtime.execute({ tool, input, mode: 'solo', slot: 'test' })
  call('trpg_save', { op: 'demo' })
  call('trpg_scene', { op: 'open', goal: '追踪足迹' })
  const check = createTools({ root, askPlayer, d6Source: () => 4 }).find(t => t.name === 'trpg_check')
  return { root, call, check }
}

test('请求编号缺省或非法时生成合法 ASCII 编号，合法编号保持原样', () => {
  assert.equal(normalizeRequestId('check_003'), 'check_003')
  const generated = normalizeRequestId(undefined)
  assert.match(generated, REQUEST_ID)
  assert.match(generated, /^auto_trpg_check_/)
  const sanitized = normalizeRequestId('检定 第1次')
  assert.match(sanitized, REQUEST_ID)
  assert.match(sanitized, /^auto_/)
  const ids = new Set(Array.from({ length: 20 }, () => normalizeRequestId()))
  assert.equal(ids.size, 20)
})

test('缺省请求编号仍弹出玩家回答卡片并落档一次', async t => {
  let asked = 0
  let answer
  let cardId
  const f = fixture(t, request => {
    asked++
    cardId = request.questions[0].id
    return new Promise(resolve => { answer = resolve })
  })
  const pending = f.check.execute({
    mode: 'solo', slot: 'test',
    input: { actor: 'pc', attribute: '感知', tag: '野外追踪', purpose: '追踪足迹', waitForPlayer: true },
  }, {})
  await new Promise(resolve => setTimeout(resolve, 10))
  assert.equal(asked, 1)
  assert.match(cardId, REQUEST_ID)
  answer({ answers: [{ id: cardId, selected: [], custom: '4,3' }] })
  const result = await pending
  assert.deepEqual(result.check.dice, [4, 3])
  const journal = fs.readFileSync(path.join(f.root, 'save', 'slots', 'solo', 'test', 'journal.jsonl'), 'utf8')
  const event = JSON.parse(journal.trim().split(/\r?\n/).pop())
  assert.equal(event.requestId, cardId)
  assert.equal(f.call('trpg_save', { op: 'load' }).state.scene.checks.length, 1)
})
