import fs from 'node:fs'
import { TOOL_NAMES } from '../engine/runtime.js'

const guardFile = new URL('../prompt/immersion-guard.md', import.meta.url)
const gameTools = new Set(TOOL_NAMES)

export function createImmersionGuard({ binding, read = () => fs.readFileSync(guardFile, 'utf8') } = {}) {
  const tracked = new WeakSet()
  let projections
  function preset(agent) {
    const session = agent?.session
    if (!session) return undefined
    return projections?.snapshot(session, ['agentPreset'])?.values?.agentPreset ?? session.header?.agentPreset
  }
  function active(agent) {
    return !!agent && (preset(agent) === 'trpg' || tracked.has(agent) || !!binding?.(agent.session?.id))
  }
  return {
    connect(service) { projections = service },
    track(agent) { if (agent && typeof agent === 'object') tracked.add(agent) },
    text(agent) { return active(agent) ? read() : '' },
    deny(execution) {
      // run_code is DSH's sandboxed PTC transport; its nested tool calls still pass this guard.
      if (preset(execution.agent) === 'trpg' && execution.name !== 'run_code' && !gameTools.has(execution.name)) {
        return 'TRPG 跑团模式只允许本插件的 trpg_* 工具；文件、命令和联网工具请在其他模式使用。'
      }
    },
  }
}
