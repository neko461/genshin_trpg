import { openScene } from './scene.js'
import { nonempty, requireValue } from './campaign.js'

// Compatibility lives outside the approved scene core. Apply only in a write
// transaction (or an isolated UI preview), never while loading old journals.
export function prepareScene(scene) {
  const clock = scene.clock ?? {}
  const normalized = openScene({ goal: scene.goal,
    clockName: typeof clock.name === 'string' ? clock.name : undefined,
    clockMax: clock.max, clockCurrent: clock.current }).clock
  normalized.triggeredEvents = Array.isArray(clock.triggeredEvents) ? clock.triggeredEvents : []
  scene.clock = normalized
  scene.consequences = Array.isArray(scene.consequences) ? scene.consequences : []
  if (typeof scene.goalAchieved !== 'boolean') scene.goalAchieved = false
  return scene
}

export function sceneConsequences(value) {
  if (value === undefined) return []
  requireValue(Array.isArray(value) && value.length <= 20, 'consequences须为至多20条叙事后果的数组')
  return value.map(text => nonempty(text, '叙事后果', 500))
}
