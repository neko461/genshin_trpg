import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import assert from 'node:assert/strict'
import { Runtime, VERSION } from '../engine/runtime.js'
import { BUILD_SCHEMES, validateBuild } from '../engine/rules.js'
import { createTools } from '../lib/tools.js'
import { listEnemies } from '../engine/enemies.js'
import { releaseInfo } from '../engine/version.js'
assert(Number(process.versions.node.split('.')[0]) >= 22, '需要 Node.js 22 或更高版本')
for (const p of ['gm-core.md', 'gm-system.md', 'mainline-rules.md']) assert(fs.existsSync(new URL(`../prompt/${p}`, import.meta.url)), `缺少 ${p}`)
const release = releaseInfo()
console.log(`插件 ${release.packageVersion} · 规则 ${release.rulesVersion} · 存档格式 ${release.saveSchemaVersion} · ${release.contentHash.slice(0, 12)}`)
for (const value of Object.values(BUILD_SCHEMES)) assert(validateBuild(value).ok)
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'trpg-doctor-'))
try {
  const r = new Runtime({ root: tmp, d6Source: () => 4 })
  const call = (tool, input) => r.execute({ tool, input, mode: 'solo', slot: 'doctor' })
  call('trpg_save', { op: 'demo' })
  call('trpg_scene', { op: 'open', goal: '环境自检' })
  call('trpg_scene', { op: 'check', actor: 'pc', attribute: '灵巧' })
  call('trpg_scene', { op: 'close' })
  assert(call('trpg_save', { op: 'verify' }).valid)
  console.log(`${VERSION} 自检通过：Node ${process.versions.node}，${createTools({ root: tmp }).length} 个工具，${listEnemies().length} 个具名敌怪入口，持久化/判定/关场/回放正常。`)
  console.log('本地试玩不需要 npm install 或模型密钥。DSH 本体未包含，插件宿主集成需在你的环境另测。')
} finally { fs.rmSync(tmp, { recursive: true, force: true }) }
