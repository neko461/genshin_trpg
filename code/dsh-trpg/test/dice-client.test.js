import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import vm from 'node:vm'

function client() {
  let current
  const registered = new Map(), timers = new Map()
  let serial = 0, reduced = false
  const React = {
    createElement: (type, props, ...children) => ({ type, props: { ...props, children } }),
    useRef(value) { const i = current.index++; return current.hooks[i] ??= { current: value } },
    useState(value) { const instance = current, i = instance.index++; if (!(i in instance.hooks)) instance.hooks[i] = value; return [instance.hooks[i], next => { instance.hooks[i] = next }] },
    useEffect(fn, deps) { const i = current.index++, old = current.hooks[i]; if (!old || deps.some((d, n) => !Object.is(d, old[n]))) { current.hooks[i] = deps; current.effects.push(fn) } },
  }
  vm.runInNewContext(fs.readFileSync(new URL('../lib/client.js', import.meta.url), 'utf8'), {
    window: { matchMedia: () => ({ matches: reduced }), __ModuleLoader__: { load(module) {
      module.factory(() => React).apply({ sessions: {}, uiWorkspace: {}, effect() {}, slots: {
        inject(name, fn) { fn() }, register(spec, component) { registered.set(spec.key ?? spec.id, component) },
      } })
    } } },
    setTimeout(fn) { timers.set(++serial, fn); return serial }, clearTimeout(id) { timers.delete(id) },
  })
  function mount(name) {
    const instance = { hooks: [] }
    return props => { current = instance; instance.index = 0; instance.effects = []; const view = registered.get(name)(props); for (const effect of instance.effects) effect(); return view }
  }
  return { mount, registered, timers, reduce: () => { reduced = true }, finish() { for (const fn of timers.values()) fn(); timers.clear() } }
}
const check = { dice: [4, 3], total: 8, tier: 'partial', tierLabel: '代价成功', breakdown: { attribute: 1, tag: 0, gear: 0, circumstance: 0, difficulty: 0 } }
const done = (id = 'roll1', value = { check, revision: 1 }) => ({ kind: 'tool-result', callId: id,
  call: { name: 'trpg_check', argsRaw: JSON.stringify({ input: { purpose: '观察道路' } }) },
  content: [{ type: 'text', text: JSON.stringify(value) }] })

test('直接挂载完成结果也播放动画，同一调用重新挂载不重复自动播放', () => {
  const c = client(), block = done(), render = c.mount('trpg_check')
  render({ block })
  assert.equal(render({ block }).props['data-rolling'], true)
  assert.equal(c.timers.size, 1)
  c.finish()
  assert.equal(render({ block }).props['data-rolling'], false)
  assert.equal(c.mount('trpg_check')({ block }).props['data-rolling'], false)
  assert.equal(c.timers.size, 0)
})

test('从等待到结算触发动画，手动回放只改变前端状态', () => {
  const c = client(), render = c.mount('trpg_check'), block = done('transition')
  render({ block: { phase: 'start', name: 'trpg_check', callId: 'transition', argsRaw: '{"input":{"waitForPlayer":true}}' } })
  assert.equal(c.timers.size, 0)
  render({ block })
  assert.equal(render({ block }).props['data-rolling'], true)
  c.finish()
  const before = JSON.stringify(block)
  const view = render({ block })
  view.props.children.find(child => child?.type === 'button').props.onClick()
  assert.equal(render({ block }).props['data-rolling'], true)
  assert.equal(JSON.stringify(block), before)
})

test('取消、错误及减少动画设置不播放，场景检定也有骰卡入口', () => {
  const c = client()
  c.mount('trpg_check')({ block: { ...done('error'), isError: true } })
  c.mount('trpg_check')({ block: done('cancel', { cancelled: true }) })
  assert.equal(c.timers.size, 0)
  c.reduce()
  c.mount('trpg_check')({ block: done('reduced') })
  assert.equal(c.timers.size, 0)
  const scene = c.mount('trpg_scene')({ block: done('scene') })
  assert.equal(typeof scene.type, 'function')
  const noDice = c.mount('trpg_scene')({ block: done('open', { scene: {} }) })
  assert.equal(noDice.type, 'details')
})
