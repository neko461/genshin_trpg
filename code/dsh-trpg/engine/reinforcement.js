import { createCharacter } from './character.js'
import { characterProfiles } from './character-profiles.js'
import { BUILD_SCHEMES } from './rules.js'
import { refreshStats } from './stats.js'
import { safeId } from './journal.js'
import { activeScene, nonempty, requireValue as need } from './campaign.js'

export function prepareReinforcement(s, input) {
  const id = safeId(input.actorId, '入场角色编号'), scene = activeScene(s)
  nonempty(input.reason ?? (scene.guest?.id === id ? scene.guest.reason : s.support?.id === id ? s.support.reason : undefined), '角色实际到场、愿意且能参战的依据')
  need(!s.world.flags[`betray_${id}`], '角色的协作中断尚未解除')
  if (id === 'traveler') {
    need(s.party.traveler.met && s.party.traveler.joined, '旅行者须已实际结识并同意同行；呼喊不代替玩家的同行确认')
    s.party.traveler.present = true
  }
  if (s.characters[id]) return s.characters[id]
  const { character } = characterProfiles({ op: 'profile', id }, s.timeline.index)
  need(character, '没有当前阶段可用的角色资料')
  const match = character.text.match(/【元素\/武器】\s*([风岩雷草水火冰])\s*\/\s*(单手剑|双手剑|长枪|长柄武器|长柄|大剑|弓|法器)/)
    ?? character.text.match(/^【身份】[^\r\n]*?[｜|]\s*([风岩雷草水火冰])\s*[·/]\s*(单手剑|双手剑|长枪|长柄武器|长柄|大剑|弓|法器)(?=\s|$)/m)
  need(match, '角色资料缺少可用元素/武器，不能凭空生成战斗能力')
  const weapon = ({ 长柄武器: '长枪', 长柄: '长枪', 大剑: '双手剑' })[match[2]] ?? match[2]
  const actor = createCharacter({ id, name: character.name, type: 'companion', region: character.region,
    attributes: BUILD_SCHEMES.均衡, element: match[1], weapon, vision: true })
  actor.gear.weapon = { type: weapon, quality: 1 }
  delete actor.vision
  actor.power = { type: 'npc', status: 'approved' }
  actor.battleGuest = true
  actor.runtime = {}; actor.effects = []
  actor.combatProfile = 'standard-reinforcement-v1'
  refreshStats(actor)
  s.characters[id] = actor
  return actor
}
