import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { PROMPT_SOURCES, promptRevision, readPromptSources, watchPromptSources } from '../engine/prompt-source.js'

function fixture(t) {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'trpg-prompt-'))
  t.after(() => fs.rmSync(base, { recursive: true, force: true }))
  for (const relative of PROMPT_SOURCES) {
    const file = path.join(base, relative)
    fs.mkdirSync(path.dirname(file), { recursive: true })
    fs.writeFileSync(file, `# ${relative}\n`)
  }
  return base
}

test('提示词源清单可从插件根一次读全，内容变化会改变修订指纹', t => {
  const base = fixture(t)
  const sources = readPromptSources(base)
  assert.deepEqual(Object.keys(sources), [...PROMPT_SOURCES])
  const first = promptRevision(base)
  fs.writeFileSync(path.join(base, PROMPT_SOURCES[0]), '# 改动\n')
  const second = promptRevision(base)
  assert.notEqual(first, second)
  fs.writeFileSync(path.join(base, PROMPT_SOURCES[3]), '[{"id":"gm.x"}]\n')
  assert.notEqual(second, promptRevision(base))
})

test('提示词监视器在内容变化后回调一次，卸载后不再触发', async t => {
  const base = fixture(t)
  const events = []
  const dispose = watchPromptSources(event => events.push(event), { base, interval: 100 })
  t.after(dispose)
  fs.writeFileSync(path.join(base, PROMPT_SOURCES[1]), '# 热更新\n')
  const event = await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('等待提示词热更新超时')), 3000)
    const poll = setInterval(() => {
      if (!events.length) return
      clearInterval(poll)
      clearTimeout(timer)
      resolve(events[0])
    }, 50)
  })
  assert.notEqual(event.previous, event.revision)
  assert.match(event.revision, /^[0-9a-f]{64}$/)
  assert.match(event.base, /trpg-prompt-/)
  dispose()
  const count = events.length
  fs.writeFileSync(path.join(base, PROMPT_SOURCES[2]), '# 再改\n')
  await new Promise(resolve => setTimeout(resolve, 400))
  assert.equal(events.length, count)
})
