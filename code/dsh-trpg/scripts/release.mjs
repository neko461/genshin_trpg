import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { createHash } from 'node:crypto'
import { execFileSync } from 'node:child_process'

// Both channels come from one committed snapshot. Never package saves or a dirty tree.
const root = path.resolve(fileURLToPath(new URL('../../..', import.meta.url)))
const git = args => execFileSync('git', ['-c', `safe.directory=${root.replaceAll('\\', '/')}`, ...args], { cwd: root, maxBuffer: 32 * 1024 * 1024 })
const selected = ['code/dsh-trpg', 'center_setting', 'character_setting', 'world_setting', 'light_rule', 'docs', 'README.md', 'package.json', 'launch-first-test.cmd', 'launch-trpg.cmd']
git(['diff', '--exit-code', 'HEAD', '--', ...selected])
const untracked = git(['ls-files', '--others', '--exclude-standard', '--', ...selected]).toString().trim()
if (untracked) throw new Error(`发布资料尚未提交：\n${untracked}`)
const commit = git(['rev-parse', 'HEAD']).toString().trim()
const pkg = JSON.parse(git(['show', 'HEAD:code/dsh-trpg/package.json']))
const repositoryPackage = JSON.parse(git(['show', 'HEAD:package.json']))
if (repositoryPackage.name !== pkg.name || repositoryPackage.version !== pkg.version
  || repositoryPackage.dsh?.bundle?.patch !== `./code/dsh-trpg/${pkg.dsh.bundle.patch.replace(/^\.\//, '')}`
  || repositoryPackage.engines?.dsh !== pkg.peerDependencies['@deepseek-ai/dsh-tools']) {
  throw new Error('仓库根目录的 DSH 市场清单与发布包不同步')
}
const label = `${pkg.name}-${pkg.version}`
const readme = git(['show', 'HEAD:README.md']).toString()
if (!readme.includes(`dsh plugin --profile web add ${pkg.name}@${pkg.version}`)
  || !readme.includes(`releases/download/v${pkg.version}/${label}.zip`)) throw new Error('README安装/下载版本与package.version不一致')
const pluginReadme = git(['show', 'HEAD:code/dsh-trpg/README.md']).toString()
if (!pluginReadme.includes(`${pkg.name}@${pkg.version}`)) throw new Error('npm README版本与package.version不一致')
const out = path.join(root, 'releases', label)
if (fs.existsSync(out)) throw new Error(`发布目录已存在，不会覆盖：${out}`)
const project = path.join(out, label)
const plugin = path.join(project, 'code/dsh-trpg')
const tracked = git(['ls-tree', '-rz', '--name-only', 'HEAD', '--', ...selected]).toString().split('\0').filter(Boolean)
const allowed = name => /^code\/dsh-trpg\/(engine|lib|data|server|web|scripts|bin|prompt|test)\//.test(name)
  || /^code\/dsh-trpg\/(package.json|cordis.patch.yml|README.md|DESIGN.md)$/.test(name)
  || /^(center_setting|character_setting|world_setting|light_rule)\/.*\.(md|json)$/.test(name)
  || /^docs\/.*\.(md|png|json|txt)$/.test(name)
  || /^(README.md|package.json|launch-first-test.cmd|launch-trpg.cmd)$/.test(name)
fs.mkdirSync(project, { recursive: true })
for (const name of tracked.filter(allowed)) {
  const bytes = git(['show', `HEAD:${name}`])
  const destination = path.join(project, name)
  fs.mkdirSync(path.dirname(destination), { recursive: true })
  fs.writeFileSync(destination, bytes, { flag: 'wx' })
}
const { releaseInfo } = await import(pathToFileURL(path.join(plugin, 'engine/version.js')))
const release = releaseInfo()
fs.writeFileSync(path.join(plugin, 'RELEASE.json'), JSON.stringify(release, null, 2) + '\n')
const npmCli = process.env.npm_execpath
if (!npmCli || !fs.existsSync(npmCli)) throw new Error('请通过 npm run release:build 执行，以使用当前 npm CLI')
const packed = JSON.parse(execFileSync(process.execPath, [npmCli, 'pack', '--json', '--pack-destination', out, '--registry=https://registry.npmjs.org'], { cwd: plugin, encoding: 'utf8', maxBuffer: 8 * 1024 * 1024 }))[0]
if (packed.name !== release.name || packed.version !== release.packageVersion) throw new Error('npm 包身份不匹配')
const tgz = path.join(out, packed.filename)
const unpacked = fs.mkdtempSync(path.join(os.tmpdir(), 'trpg-release-'))
try {
  execFileSync('tar', ['-xzf', tgz, '-C', unpacked])
  for (const { path: name } of packed.files) {
    if (!fs.readFileSync(path.join(unpacked, 'package', name)).equals(fs.readFileSync(path.join(plugin, name)))) throw new Error(`npm/ZIP 文件不一致：${name}`)
  }
  const installed = await import(pathToFileURL(path.join(unpacked, 'package/engine/version.js')))
  if (installed.releaseInfo().contentHash !== release.contentHash) throw new Error('npm 运行资料指纹不一致')
} finally { fs.rmSync(unpacked, { recursive: true, force: true }) }
const files = []
function collect(dir, prefix = '') {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const name = prefix + entry.name
    if (entry.isDirectory()) collect(path.join(dir, entry.name), `${name}/`)
    else {
      const bytes = fs.readFileSync(path.join(dir, entry.name))
      files.push({ path: name, bytes: bytes.length, sha256: createHash('sha256').update(bytes).digest('hex') })
    }
  }
}
collect(project)
fs.mkdirSync(path.join(project, 'save'))
fs.writeFileSync(path.join(project, 'MANIFEST.json'), JSON.stringify({ release, commit, npm: { filename: packed.filename, integrity: packed.integrity, shasum: packed.shasum }, files }, null, 2) + '\n')
const zip = path.join(out, `${label}.zip`)
if (process.platform === 'win32') {
  const quote = value => `'${value.replaceAll("'", "''")}'`
  execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', `Compress-Archive -LiteralPath ${quote(project)} -DestinationPath ${quote(zip)} -CompressionLevel Optimal`])
} else execFileSync('zip', ['-q', '-r', zip, label], { cwd: out })
const sums = [zip, tgz].map(file => `${createHash('sha256').update(fs.readFileSync(file)).digest('hex')}  ${path.basename(file)}`).join('\n') + '\n'
fs.writeFileSync(path.join(out, 'SHA256SUMS'), sums)
console.log(JSON.stringify({ release, commit, output: out, files: files.length, npm: packed.filename, zip: path.basename(zip) }, null, 2))
