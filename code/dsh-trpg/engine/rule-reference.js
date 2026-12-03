import { BUILD_SCHEMES, RECOVERY, INDEPENDENT_SOLO, MAX_POSITIVE_REDUCTION_RATIO, ATTACK_PATTERNS, SOLO_BOSS_HP } from './rules.js'
import { CAPS, DIFFICULTY } from './dice.js'
import { listEnemies } from './enemies.js'
import { ARTIFACT_SETS, listWeapons } from './gear.js'
import { releaseInfo } from './version.js'

// Only materialize the selected topic. The legacy all shape is preserved.
export function ruleReference(scope = 'all', version) {
  if (scope === 'version') return { version, release: releaseInfo() }
  const topics = {
    creation: () => ({ schemes: BUILD_SCHEMES }),
    checks: () => ({ caps: CAPS, difficulty: DIFFICULTY,
      scene: { checks: '三次仅软提示，不是硬上限；条件未变不重复掷骰',
        goal: '动作档位由骰子确定，场景目标在close以goalAchieved单独结算',
        consequences: 'consequences仅记录叙事后果；资源变化另用对应工具实际结算',
        clock: 'open可传clockName/clockMax/clockCurrent；check可传clockAdvance，每次至多一格；非检定推进用trpg_scene advanceClock(amount,reason)' } }),
    combat: () => ({ enemies: listEnemies(), independentSolo: INDEPENDENT_SOLO, soloBossHp: SOLO_BOSS_HP,
      aoeFrequency: { limit: '全体敌方合计每轮最多一次群攻', eligibility: '开战按威胁最高优先、同级按列表顺序锁定唯一持有者', onLeaderLoss: '不补发、不转移；暂时控制仅取消受影响机会，解除后原持有者后续轮次恢复；永久退场无人继承', excludes: ['每名敌人每轮一次', '整场战斗仅一次'] },
      maxPositiveReductionRatio: MAX_POSITIVE_REDUCTION_RATIO, attackPatterns: ATTACK_PATTERNS }),
    equipment: () => ({ artifactSets: ARTIFACT_SETS, weapons: listWeapons() }),
    recovery: () => ({ recovery: { ...RECOVERY, seriousInjury: {
      automaticRemoval: false, tool: 'trpg_apply', outsideBattle: true,
      input: { actor: '实际角色ID', removeStatus: ['重伤'], treatment: '实际已完成的医治、仪式/NPC帮助或有照护的康复经过', reason: '落实医治结果' },
      verify: 'after.hp>0且after.status不含重伤；HP为0会重加重伤。回血单独结算，不自动移除状态。',
      limit: '工具仅校验treatment非空，不验证医疗真实性；GM核对场内依据。'
    } } }),
  }
  if (scope !== 'all' && !Object.hasOwn(topics, scope)) throw new Error('scope 须为 all/creation/checks/combat/equipment/recovery')
  return { version, ...(scope === 'all' ? Object.assign({}, ...Object.values(topics).map(read => read())) : topics[scope]()) }
}
