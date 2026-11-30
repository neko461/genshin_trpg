import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import assert from 'node:assert/strict'
import { parseArgs } from 'node:util'
import { createTools } from '../lib/tools.js'
import { Runtime } from '../engine/runtime.js'
import { releaseInfo } from '../engine/version.js'
import { applyStateDelta, wireState } from '../engine/state-delta.js'

const { values } = parseArgs({ options: { output: { type: 'string' } } })

// Isolated fixture only. Never read, advance or overwrite the user's game slots.
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'trpg-context-benchmark-'))
try {
  const runtime = new Runtime({ root, d6Source: () => 4 })
  const tools = createTools({ root, d6Source: () => 4 })
  let serial = 0
  const call = (tool, input) => runtime.execute({ tool, input, mode: 'solo', slot: 'benchmark', requestId: `bench_${++serial}` })
  const rendered = (name, value) => tools.find(tool => tool.name === name).output.render({}, value)[0].text
  const measure = (name, value) => {
    const { delta, ...legacy } = value
    return { completeCompactChars: JSON.stringify(legacy).length, modelChars: rendered(name, value).length }
  }
  const args = { mode: 'solo', slot: 'benchmark', input: { op: 'opening' } }
  const char = tools.find(tool => tool.name === 'trpg_char')
  const fullOpening = char.execute({ ...args, input: { ...args.input, profile: 'full' } })
  const stagedOpening = char.execute(args)
  let reconstructed = wireState(call('trpg_save', { op: 'demo' }).state)
  const fresh = measure('trpg_save', call('trpg_save', { op: 'load' }))
  let narrative
  for (let i = 0; i < 35; i++) {
    narrative = call('trpg_narrate', { text: `第${i + 1}次记录：` + '林川观察街口的风向，收起纸笔，继续沿城墙前往骑士团。'.repeat(20) })
    reconstructed = applyStateDelta(reconstructed, JSON.parse(rendered('trpg_narrate', narrative)).delta)
    assert.deepEqual(reconstructed, wireState(narrative.state))
  }
  const narrate = measure('trpg_narrate', narrative)
  call('trpg_scene', { op: 'open', goal: '保护通道', location: '城外' })
  const start = call('trpg_combat', { op: 'start', enemies: [{ template: '丘丘暴徒' }] })
  const battle = [measure('trpg_combat', start)]
  let state = start.state
  for (let i = 0; i < 30 && !state.battle.over; i++) {
    const turn = state.battle.order[state.battle.cursor]
    const tool = !turn ? 'trpg_combat_advance' : turn.side === 'enemy' ? 'trpg_combat' : 'trpg_combat_attack'
    const input = !turn ? {} : turn.side === 'enemy' ? { op: 'enemy' }
      : { actor: turn.id, action: 'attack', target: state.battle.enemies.find(enemy => enemy.hp > 0).id }
    const result = call(tool, input)
    battle.push(measure(tool, result))
    state = result.state
  }
  const openingRatio = JSON.stringify(stagedOpening).length / JSON.stringify(fullOpening).length
  const longNarrateRatio = narrate.modelChars / narrate.completeCompactChars
  assert(openingRatio <= 0.5, '分层开场字符预算超过完整开场50%')
  assert(longNarrateRatio <= 1 / 3, '长团常规叙事字符预算超过完整状态1/3')
  const report = { format: 'trpg-context-acceptance-v1', release: releaseInfo(),
    unit: 'JavaScript string characters, not model tokens', providerTokens: null,
    checks: { stagedOpeningAtMostHalf: true, longNarrateAtMostThird: true, exactDeltaReconstruction: true },
    openingRatio, longNarrateRatio,
    opening: { fullChars: JSON.stringify(fullOpening).length, stagedChars: JSON.stringify(stagedOpening).length },
    freshLoad: fresh, longNarrate: narrate, battleCalls: battle.length,
    battleTotal: battle.reduce((sum, item) => ({ completeCompactChars: sum.completeCompactChars + item.completeCompactChars, modelChars: sum.modelChars + item.modelChars }), { completeCompactChars: 0, modelChars: 0 }),
    finalBattle: battle.at(-1),
  }
  if (values.output) fs.writeFileSync(path.resolve(values.output), JSON.stringify(report, null, 2) + '\n')
  console.log(JSON.stringify(report, null, 2))
} finally { fs.rmSync(root, { recursive: true, force: true }) }
