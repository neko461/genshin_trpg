import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { createHash } from 'node:crypto'

const root = fileURLToPath(new URL('..', import.meta.url))
const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'))
export const PACKAGE_VERSION = pkg.version
export const RULES_VERSION = pkg.trpg.rulesVersion
export const SAVE_SCHEMA_VERSION = pkg.trpg.saveSchemaVersion
export const VERSION = `${pkg.name}_v${pkg.trpg.productVersion}`

let release
export function releaseInfo() {
  if (release) return release
  const files = ['package.json', 'cordis.patch.yml']
  function collect(relative) {
    for (const entry of fs.readdirSync(path.join(root, relative), { withFileTypes: true })) {
      const name = `${relative}/${entry.name}`
      if (entry.isSymbolicLink()) throw new Error(`运行资料包含符号链接 ${name}`)
      if (entry.isDirectory()) collect(name)
      else files.push(name)
    }
  }
  for (const dir of ['engine', 'lib', 'data', 'prompt', 'server', 'web']) collect(dir)
  const hash = createHash('sha256')
  for (const name of files.sort()) {
    // Git checkouts may use CRLF on Windows; identity describes content, not line endings.
    const raw = fs.readFileSync(path.join(root, name))
    const bytes = /\.(js|mjs|json|md|yml|css|html)$/.test(name) ? Buffer.from(raw.toString('utf8').replaceAll('\r\n', '\n')) : raw
    hash.update(`${name}\0${bytes.length}\0`).update(bytes)
  }
  release = Object.freeze({ name: pkg.name, packageVersion: PACKAGE_VERSION,
    productVersion: pkg.trpg.productVersion, rulesVersion: RULES_VERSION,
    saveSchemaVersion: SAVE_SCHEMA_VERSION, contentHash: hash.digest('hex') })
  const manifest = path.join(root, 'RELEASE.json')
  if (fs.existsSync(manifest)) {
    const expected = JSON.parse(fs.readFileSync(manifest, 'utf8'))
    if (Object.keys(expected).length !== Object.keys(release).length || Object.entries(release).some(([key, value]) => expected[key] !== value)) {
      release = null
      throw new Error('安装内容与 RELEASE.json 不匹配，请重新安装完整发布包')
    }
  }
  return release
}

export function saveCompatibility(state) {
  const schema = state.schema_version ?? '0.01'
  if (schema !== SAVE_SCHEMA_VERSION) throw new Error(`存档格式 ${schema} 与当前支持的 ${SAVE_SCHEMA_VERSION} 不兼容，请使用匹配版本或先迁移`)
  if (state.rules_version !== undefined && state.rules_version !== RULES_VERSION) {
    throw new Error(`存档规则 ${state.rules_version} 与当前规则 ${RULES_VERSION} 不兼容，请使用匹配版本或先迁移`)
  }
  return { createdWith: state.version ?? null, schemaVersion: schema,
    rulesVersion: state.rules_version ?? null, legacy: state.rules_version === undefined,
    note: state.rules_version === undefined ? '旧档未记录独立规则版本，继续采用当前兼容规则，历史版本字段保留。' : '存档格式及规则版本兼容。' }
}
