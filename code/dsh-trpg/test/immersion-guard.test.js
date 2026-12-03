import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createImmersionGuard } from '../lib/immersion-guard.js'
import { apply } from '../lib/index.js'

test('新跑团预设首轮生效，每次组装重新读取；普通会话不注入', () => {
  let source = 'first'
  const guard = createImmersionGuard({ read: () => source })
  const game = { session: { header: { agentPreset: 'trpg' } } }
  const normal = { session: { header: { agentPreset: 'default' } } }
  assert.equal(guard.text(game), 'first')
  source = 'updated'
  assert.equal(guard.text(game), 'updated')
  assert.equal(guard.text(normal), '')
  assert.equal(guard.text(undefined), '')
})

test('当前预设投影优先于旧header；工具调用及持久绑定只影响呈现范围', () => {
  let selected = 'trpg'
  const guard = createImmersionGuard({ binding: id => id === 'bound', read: () => 'guard' })
  guard.connect({ snapshot: () => ({ values: { agentPreset: selected } }) })
  const agent = { session: { header: { agentPreset: 'default' } } }
  assert.equal(guard.text(agent), 'guard')
  assert.match(guard.deny({ agent, name: 'read_file' }), /只允许/)
  selected = 'default'
  assert.equal(guard.text(agent), '')
  guard.track(agent)
  assert.equal(guard.text(agent), 'guard')
  assert.equal(guard.deny({ agent, name: 'read_file' }), undefined)
  assert.equal(guard.text({ session: { id: 'bound' } }), 'guard')
  assert.equal(guard.text({ session: { id: 'other' } }), '')
})

test('跑团模式拒绝其他工具、假trpg工具与PTC内层越权，保留本插件与传输', () => {
  const guard = createImmersionGuard()
  const agent = { session: { header: { agentPreset: 'trpg' } } }
  for (const name of ['read_file', 'terminal', 'web_search', 'trpg_fake']) {
    assert.match(guard.deny({ agent, name }), /只允许/)
  }
  for (const name of ['trpg_check', 'trpg_save', 'trpg_char', 'run_code']) {
    assert.equal(guard.deny({ agent, name }), undefined)
  }
  assert.equal(guard.deny({ name: 'read_file' }), undefined)
})

test('插件真实接线注册非complete的每轮section和执行guard，非游戏保持原样', () => {
  const sections = [], registered = [], guards = []
  apply({
    effect() {},
    tools: { register(tool) { registered.push(tool) }, guard(fn) { guards.push(fn) } },
    inject(deps, callback) {
      if (deps.includes('systemPrompt')) callback({ systemPrompt: { section(section) { sections.push(section) } } })
    },
  })
  const section = sections.find(s => s.name === 'genshin-trpg:immersion-guard')
  assert.equal(section.order, 0)
  assert.equal(section.interpolate, false)
  assert.notEqual(section.complete, true)
  const agent = { session: { header: { agentPreset: 'trpg' } } }
  assert.match(section.text({ agent }), /骰子卡片/)
  assert.match(section.text({ agent }), /opening/)
  assert.equal(section.text({ agent: { session: { header: { agentPreset: 'default' } } } }), '')
  assert.match(guards[0]({ agent, name: 'terminal' }), /只允许/)
  assert.equal(guards[0]({ agent, name: 'trpg_combat' }), undefined)
  assert(registered.some(t => t.name === 'trpg_check'))
})
