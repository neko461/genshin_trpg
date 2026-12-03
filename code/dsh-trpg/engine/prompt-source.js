import fs from 'node:fs'
import path from 'node:path'
import { createHash } from 'node:crypto'
import { fileURLToPath } from 'node:url'

/** 插件根目录：lib/ 与 engine/ 的上一级。 */
export const PLUGIN_ROOT = fileURLToPath(new URL('..', import.meta.url))

/** 提示词热更新监视的唯一清单；新增提示词源时只改这里。 */
export const PROMPT_SOURCES = Object.freeze([
  'prompt/gm-system.md',
  'prompt/gm-core.md',
  'prompt/mainline-rules.md',
  'data/guidance-manifest.json',
  'prompt/immersion-guard.md',
])

export function promptFiles(base = PLUGIN_ROOT) {
  return PROMPT_SOURCES.map(relative => path.join(base, relative))
}

/** 读取全部提示词源；读取失败时保留错误信息，供 watcher 记录。 */
export function readPromptSources(base = PLUGIN_ROOT) {
  const result = {}
  for (const relative of PROMPT_SOURCES) {
    try {
      result[relative] = fs.readFileSync(path.join(base, relative), 'utf8')
    } catch (error) {
      result[relative] = { error: error.message }
    }
  }
  return result
}

/** 提示词内容指纹：任一源文件增删改都会改变返回值。 */
export function promptRevision(base = PLUGIN_ROOT) {
  const hash = createHash('sha256')
  for (const relative of PROMPT_SOURCES) {
    hash.update(relative)
    hash.update('\0')
    try {
      hash.update(fs.readFileSync(path.join(base, relative)))
    } catch {
      hash.update('missing')
    }
    hash.update('\0')
  }
  return hash.digest('hex')
}

/**
 * 监视提示词源；内容变化去抖后回调一次。
 * 用 fs.watchFile 轮询，兼容 Windows 与编辑器先写临时文件再改名。
 * @returns {() => void} 释放函数，插件卸载时调用。
 */
export function watchPromptSources(onChange, { base = PLUGIN_ROOT, interval = 300 } = {}) {
  if (typeof onChange !== 'function') throw new Error('watchPromptSources 需要 onChange 回调')
  const every = Math.max(100, interval)
  let revision = promptRevision(base)
  let timer = null
  const listeners = new Map()
  const check = () => {
    const next = promptRevision(base)
    if (next === revision) return
    const previous = revision
    revision = next
    try {
      onChange({ revision: next, previous, base })
    } catch (error) {
      // 回调失败不得打断 watcher；由调用方记录日志。
      onChange(error)
    }
  }
  const schedule = () => {
    clearTimeout(timer)
    timer = setTimeout(check, every)
  }
  for (const file of promptFiles(base)) {
    fs.watchFile(file, { interval: every, persistent: false }, schedule)
    listeners.set(file, schedule)
  }
  return () => {
    clearTimeout(timer)
    for (const [file, listener] of listeners) fs.unwatchFile(file, listener)
    listeners.clear()
  }
}
