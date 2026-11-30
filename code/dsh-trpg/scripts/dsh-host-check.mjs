import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { pathToFileURL } from 'node:url'
import { parseArgs } from 'node:util'

const { values } = parseArgs({ options: {
  'dsh-root': { type: 'string' }, spec: { type: 'string' },
  'expect-version': { type: 'string' }, output: { type: 'string' },
} })
if (!values['dsh-root']) throw new Error('需要 --dsh-root 指向已安装的 @deepseek-ai/dsh 包目录；不读取玩家的DSH配置。')
const cli = path.resolve(values['dsh-root'])
const cliPackage = JSON.parse(fs.readFileSync(path.join(cli, 'package.json')))
assert.equal(cliPackage.name, '@deepseek-ai/dsh')
const own = JSON.parse(fs.readFileSync(new URL('../package.json', import.meta.url)))
const spec = values.spec ?? `${own.name}@${own.version}`
const expectedVersion = values['expect-version'] ?? own.version
const require = createRequire(path.join(cli, 'package.json'))
const load = name => import(pathToFileURL(require.resolve(name)))
const home = fs.mkdtempSync(path.join(os.tmpdir(), 'dsh-trpg-host-'))
process.env.DSH_HOME = home
process.env.TRPG_ROOT = path.join(home, 'game')
process.env.DSH_TELEMETRY_DISABLED = '1'
process.env.DSH_TOOLS_MODE = 'native'
process.env.TRPG_USAGE_LOG = '0'
const deadline = setTimeout(() => { console.error('宿主验收超时；仅使用隔离测试目录。'); process.exit(2) }, 240000)
deadline.unref()
let ctx
const samples = []
let serial = 0
const report = { format: 'trpg-host-acceptance-v1', testedAt: new Date().toISOString(),
  hostVersion: cliPackage.version, packageVersion: expectedVersion, transport: 'native',
  modelInvoked: false, providerTokens: null, checks: {}, samples }
try {
  const { createLaunchEnvironmentSnapshot } = await load('@deepseek-ai/dsh-launch-environment')
  const { evaluatePluginCompatibility, resolveBundleDir } = await load('@deepseek-ai/dsh-app-boot')
  const { initializeProfileFromDefault, runProfile } = await import(pathToFileURL(path.join(cli, 'lib/profile-boot.js')))
  // These are author range checks, not claims of per-version runtime testing.
  assert.equal(evaluatePluginCompatibility(own, {}, cliPackage.version), undefined, '宿主不在作者声明范围内')
  for (const denied of ['0.1.5', '0.3.0']) assert(evaluatePluginCompatibility(own, {}, denied))
  report.checks.peerBoundary = true
  initializeProfileFromDefault('acceptance', 'web', home)
  const dir = path.join(home, 'profiles/acceptance')
  fs.writeFileSync(path.join(dir, 'cordis.patch.yml'),
    '- id: webserver\n  config:\n    host: 127.0.0.1\n    port: 0\n' +
    '- id: web-runtime\n  config:\n    openBrowser: false\n    printUrl: false\n    surfaceContext: false\n' +
    '- id: plugin-manager\n  config:\n    registry: https://registry.npmjs.org\n    fallbackRegistries: []\n    idleTimeoutMs: 30000\n')
  async function boot() {
    const started = await runProfile({ environment: createLaunchEnvironmentSnapshot([{ source: 'process', values: { ...process.env } }]),
      profile: 'acceptance', patchFiles: [], args: ['--no-open'] })
    ctx = started.ctx
  }
  await boot()
  const inspected = await ctx.pluginManager.inspect(spec, { registry: 'https://registry.npmjs.org' })
  assert.equal(inspected.status, 'accepted', JSON.stringify(inspected))
  // Registry manifests are known before installation. A local TGZ is deliberately
  // unknown to inspect(); installBundle must validate its extracted manifest.
  assert.notEqual(inspected.bundle, false)
  if (inspected.kind === 'registry') assert.equal(inspected.bundle, true)
  report.inspectBundleKnown = inspected.bundle === true
  report.checks.managerInspect = true
  const installed = await ctx.pluginManager.installBundle(spec, { registry: 'https://registry.npmjs.org', requestId: 'trpg-acceptance' })
  assert.equal(installed.application, 'applied', JSON.stringify(installed))
  assert.equal(installed.bundle, own.name)
  const bundle = (await ctx.pluginManager.listBundles()).find(bundle => bundle.name === own.name)
  assert.equal(bundle.version, expectedVersion)
  assert.equal(bundle.enabled, true)
  assert.equal(bundle.error, undefined)
  report.checks.managerInstallAndActivate = true
  const packageDir = resolveBundleDir('acceptance', own.name, path.join(cli, 'package.json'), dir)
  const { applyStateDelta, wireState } = await import(pathToFileURL(path.join(packageDir, 'engine/state-delta.js')))
  const { TOOL_NAMES } = await import(pathToFileURL(path.join(packageDir, 'engine/runtime.js')))
  for (const name of TOOL_NAMES) assert(ctx.tools.get(name), `未注册 ${name}`)
  assert.equal(TOOL_NAMES.length, 19)
  report.checks.toolsRegistered = 19
  assert.equal((await ctx.pluginManager.setBundleEnabled(own.name, false)).application, 'applied')
  assert.equal(ctx.tools.get('trpg_save'), undefined)
  assert.equal((await ctx.pluginManager.setBundleEnabled(own.name, true)).application, 'applied')
  assert(ctx.tools.get('trpg_save'))
  report.checks.disableEnable = true

  async function call(name, input, extra = {}) {
    const result = await ctx.tools.execute({ callId: `acceptance_${++serial}`, name,
      arguments: { mode: 'solo', slot: 'host_contract', input, ...extra }, signal: new AbortController().signal })
    assert.equal(result.isError, false, JSON.stringify(result.content))
    const content = result.content.filter(block => block.type === 'text').map(block => block.text).join('')
    const model = JSON.parse(content)
    samples.push({ tool: name, op: input.op ?? null, rawChars: JSON.stringify(result.value).length,
      contentChars: content.length, contentBytes: Buffer.byteLength(content), providerTokens: null })
    return { raw: result.value, model }
  }
  const version = await call('trpg_save', { op: 'version' })
  assert.equal(version.raw.release.packageVersion, expectedVersion)
  report.contentHash = version.raw.release.contentHash
  assert.equal(fs.existsSync(path.join(home, 'game/save')), false)
  report.checks.readOnlyVersion = true
  const full = await call('trpg_char', { op: 'opening', profile: 'full' })
  const staged = await call('trpg_char', { op: 'opening' })
  const openingRatio = JSON.stringify(staged.model).length / JSON.stringify(full.model).length
  assert(openingRatio <= 0.5, `分层开场比例 ${openingRatio} 超过0.5`)
  report.openingRatio = openingRatio
  report.checks.stagedOpeningBudget = true
  const created = await call('trpg_save', { op: 'new', title: '宿主上下文协议验收' })
  let state = wireState(created.raw.state)
  for (let i = 0; i < 35; i++) {
    const result = await call('trpg_narrate', { text: `验收记录${i}：` + '风吹过城门，送货员收好纸笔，沿城墙继续走。'.repeat(30) })
    state = applyStateDelta(state, result.model.delta)
    assert.deepEqual(state, wireState(result.raw.state))
    assert.equal(result.model.stateComplete, false)
  }
  const last = await call('trpg_narrate', { text: '本次新记录：抵达城门。' })
  state = applyStateDelta(state, last.model.delta)
  const lastSample = samples.at(-1)
  assert(lastSample.contentChars <= lastSample.rawChars / 3)
  assert.doesNotMatch(JSON.stringify(last.model), /验收记录0：/)
  report.longNarrateRatio = lastSample.contentChars / lastSample.rawChars
  report.checks.nativeContentDeltaAndBudget = true
  const loaded = await call('trpg_save', { op: 'load' })
  assert.deepEqual(loaded.model.state, state)
  report.checks.fullLoadMatchesDeltas = true
  await ctx.fiber.dispose()
  ctx = undefined
  await boot()
  const restarted = await call('trpg_save', { op: 'load' })
  assert.deepEqual(restarted.model.state, state)
  report.checks.hostRestartRestore = true
  report.passed = true
  if (values.output) fs.writeFileSync(path.resolve(values.output), JSON.stringify(report, null, 2) + '\n')
  console.log(JSON.stringify({ ...report, samples: `${samples.length} measurements in output report` }, null, 2))
} finally {
  clearTimeout(deadline)
  if (ctx) await ctx.fiber.dispose()
  // Only remove the newly generated directory beneath the verified OS temp root.
  const tempRoot = path.resolve(os.tmpdir())
  assert.equal(path.dirname(path.resolve(home)), tempRoot)
  assert(path.basename(home).startsWith('dsh-trpg-host-'))
  fs.rmSync(home, { recursive: true, force: true })
}
