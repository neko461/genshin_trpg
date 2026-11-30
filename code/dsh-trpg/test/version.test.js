import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { spawnSync } from 'node:child_process'
import { Runtime, VERSION } from '../engine/runtime.js'
import { name as pluginName } from '../lib/index.js'
import { PACKAGE_VERSION, RULES_VERSION, SAVE_SCHEMA_VERSION, releaseInfo } from '../engine/version.js'
import { Journal } from '../engine/journal.js'
import { createCheckpoint, branchCheckpoint } from '../engine/checkpoints.js'

test('插件、运行时与发布目标以package.version为唯一对外版本', () => {
  const pkg = JSON.parse(fs.readFileSync(new URL('../package.json', import.meta.url), 'utf8'))
  const release = fs.readFileSync(new URL('../scripts/release.mjs', import.meta.url), 'utf8')
  assert.equal(VERSION, `${pkg.name}@${pkg.version}`)
  assert.equal(releaseInfo().productVersion, pkg.version)
  assert.equal('productVersion' in pkg.trpg, false)
  assert.equal(PACKAGE_VERSION, pkg.version)
  assert.equal(RULES_VERSION, pkg.trpg.rulesVersion)
  assert.equal(SAVE_SCHEMA_VERSION, pkg.trpg.saveSchemaVersion)
  assert.equal(pkg.name, 'genshin_trpg')
  assert.equal(pluginName, pkg.name)
  assert.equal(pkg.dsh.bundle.patch, './cordis.patch.yml')
  assert(pkg.files.includes('cordis.patch.yml'), 'npm打包必须包含bundle入口')
  assert.equal(pkg.peerDependencies['@deepseek-ai/dsh-tools'], '>=0.2.0-rc.2 <0.3.0')
  assert.equal(pkg.engines.node, '>=22')
  assert.equal(pkg.repository.url, 'git+https://github.com/neko461/genshin_trpg.git')
  const patch = fs.readFileSync(new URL('../cordis.patch.yml', import.meta.url), 'utf8')
  const client = fs.readFileSync(new URL('../lib/client.js', import.meta.url), 'utf8')
  assert.match(patch, /id: genshin_trpg/)
  assert.match(patch, /name: genshin_trpg/)
  assert.match(client, /id: 'genshin_trpg'/)
  assert.match(client, /localStorage.getItem\(`dsh-trpg-slot-\$\{sessionId\}`\)/, '仍能读取旧插件已记住的槽位')
  assert.match(pkg.description, /DSH GM/)
  assert.match(release, /pkg.name.*pkg.version/)
  assert.match(release, /HEAD:code\/dsh-trpg\/package.json/)
  assert.match(release, /packed.files/)
  assert.doesNotMatch(release, /genshin_trpg_v0\.01/)
})

function fixture(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'trpg-version-'))
  t.after(() => fs.rmSync(root, { recursive: true, force: true }))
  const runtime = new Runtime({ root })
  const call = (input, slot = 'version') => runtime.execute({ tool: 'trpg_save', input, mode: 'solo', slot })
  return { root, runtime, call, journal: new Journal(root, 'solo', 'version') }
}

test('版本查询和规则版本查询无需建档且与开场/读档识别一致', t => {
  const { root, runtime, call } = fixture(t)
  const release = call({ op: 'version' }).release
  assert.equal(release.packageVersion, PACKAGE_VERSION)
  assert.match(release.contentHash, /^[a-f0-9]{64}$/)
  assert.deepEqual(runtime.execute({ tool: 'trpg_rules', input: { scope: 'version' }, mode: 'solo', slot: 'version' }).release, release)
  assert.equal(fs.existsSync(path.join(root, 'save')), false)
  call({ op: 'new' })
  const loaded = call({ op: 'load' })
  assert.deepEqual(loaded.release, release)
  assert.equal(loaded.state.version, PACKAGE_VERSION)
  assert.equal(loaded.state.rules_version, RULES_VERSION)
  assert.equal(loaded.state.schema_version, SAVE_SCHEMA_VERSION)
  assert.equal(loaded.compatibility.legacy, false)
})

test('旧档缺独立规则版本时兼容读取/分支，保持原日志与历史版本', t => {
  const { root, call, journal } = fixture(t)
  call({ op: 'new' })
  const state = journal.load()
  state.version = '0.0.1'
  delete state.rules_version
  delete state.schema_version
  state.revision++
  journal.appendRawForTest(state)
  const before = fs.readFileSync(journal.file)
  const loaded = call({ op: 'load' })
  assert.equal(loaded.compatibility.legacy, true)
  assert.equal(loaded.compatibility.rulesVersion, null)
  assert.equal(loaded.state.version, '0.0.1')
  assert.equal('rules_version' in loaded.state, false)
  assert.equal('schema_version' in loaded.state, false)
  const checkpoint = createCheckpoint(root, 'solo', 'version', '旧版本')
  const branch = branchCheckpoint(root, 'solo', 'version', checkpoint.id, 'branch')
  assert.equal(branch.state.version, '0.0.1')
  assert(fs.readFileSync(journal.file).equals(before))
})

test('不兼容格式或规则版本拒绝读写和回溯，不更改存档字节', t => {
  for (const key of ['schema_version', 'rules_version']) {
    const { root, call, journal } = fixture(t)
    call({ op: 'new' })
    const state = journal.load()
    state[key] = '999'
    state.revision++
    journal.appendRawForTest(state)
    const before = fs.readFileSync(journal.file)
    assert.throws(() => call({ op: 'load' }), /不兼容/)
    assert.throws(() => journal.commit('update', {}, () => { throw new Error('不应执行') }), /不兼容/)
    assert.throws(() => createCheckpoint(root, 'solo', 'version', '禁止'), /不兼容/)
    assert(fs.readFileSync(journal.file).equals(before))
    assert.equal(fs.existsSync(path.join(journal.dir, '.transaction.lock')), false)
    assert.equal(fs.existsSync(path.join(root, 'save/checkpoints')), false)
  }
})

test('发布指纹跨换行一致，错包或混装在启动前拒绝', t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'trpg-identity-'))
  t.after(() => fs.rmSync(root, { recursive: true, force: true }))
  const source = fileURLToPath(new URL('..', import.meta.url))
  function copy(name) {
    const from = path.join(source, name), to = path.join(root, name)
    if (fs.statSync(from).isDirectory()) {
      fs.mkdirSync(to, { recursive: true })
      for (const child of fs.readdirSync(from)) copy(path.join(name, child))
    } else fs.writeFileSync(to, fs.readFileSync(from))
  }
  for (const name of ['engine', 'lib', 'data', 'prompt', 'server', 'web', 'package.json', 'cordis.patch.yml']) copy(name)
  const launch = () => spawnSync(process.execPath, ['--input-type=module', '-e', 'import {Runtime} from "./engine/runtime.js"; import {releaseInfo} from "./engine/version.js"; new Runtime(); console.log(JSON.stringify(releaseInfo()))'], { cwd: root, encoding: 'utf8' })
  const first = launch()
  assert.equal(first.status, 0, first.stderr)
  assert.deepEqual(JSON.parse(first.stdout), releaseInfo())
  const file = path.join(root, 'engine/campaign.js')
  fs.writeFileSync(file, fs.readFileSync(file, 'utf8').replaceAll('\r\n', '\n').replaceAll('\n', '\r\n'))
  fs.writeFileSync(path.join(root, 'RELEASE.json'), JSON.stringify(releaseInfo()))
  assert.equal(launch().status, 0)
  fs.appendFileSync(file, '\n// mixed installation\n')
  const mixed = launch()
  assert.notEqual(mixed.status, 0)
  assert.match(mixed.stderr, /RELEASE.json 不匹配/)
})
