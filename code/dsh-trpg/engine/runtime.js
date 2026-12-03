import fs from 'node:fs'
import path from 'node:path'
import { randomInt } from 'node:crypto'
import { Journal, safeId } from './journal.js'
import { createCharacter, applyDelta, recover, addTag, addExpertise, normalizeTags } from './character.js'
import { BUILD_SCHEMES, ATTRIBUTES, RECOVERY, RELATION_TIERS, WEAPONS } from './rules.js'
import { listEnemies, ENCOUNTER_LIMITS } from './enemies.js'
import { ARTIFACT_SETS, listWeapons } from './gear.js'
import { rollExpression } from './dice.js'
import { ELEMENTS } from './damage.js'
import { openScene, sceneCheck, advanceClock, closeScene } from './scene.js'
import { prepareScene, sceneConsequences } from './scene-adapter.js'
import { newState, publicState, consistencyWarnings, inferSceneOpenDay, narrateConsistency, normalizeApplyInput, requireSurvivableHeal, requireValue as need, nonempty, integer, actorOf, outsideBattle, activeScene, checkActorModifiers, refreshAll, heal, STATIONS } from './campaign.js'
import { openBattle, playerAction, enemyAction, nextRound, currentTurn, tacticalSplit, joinBattle, battleOf } from './battle.js'
import { prepareReinforcement } from './reinforcement.js'
import { grantItem, useItem, equipItem, upgrade, transferItem, ITEM_TYPES } from './inventory.js'
import { publicSettlement } from './settlement.js'
import { searchLore } from './lore.js'
import { openingFor, CREATION_GUIDE } from './opening.js'
import { creationStatus, travelerIdentity, setTravelerIdentity, guardIdentityFact } from './traveler-identity.js'
import { ensureParticipation, presentCharacters, sceneCharacters, travelerStatus } from './participation.js'
import { threadGate, describeThreadGate, threadKindOf, inferThreadKind, isPending, THREAD_KINDS, THREAD_OUTCOMES } from './threads.js'
import { branchCheckpoint, createCheckpoint, listCheckpoints } from './checkpoints.js'
import { stateDelta } from './state-delta.js'
import { readGuidance, stagedOpening } from './guidance.js'
import { ruleReference } from './rule-reference.js'
import { characterProfiles } from './character-profiles.js'
import { enemyProfiles } from './enemy-profiles.js'
import { listCombatTemplates } from './enemies.js'
import { awardHonor, honorWarnings } from './campaign.js'

import { VERSION, releaseInfo, saveCompatibility } from './version.js'
export { VERSION } from './version.js'
export const TOOL_NAMES = ['trpg_save', 'trpg_char', 'trpg_roll', 'trpg_check', 'trpg_apply', 'trpg_recover', 'trpg_scene', 'trpg_combat', 'trpg_combat_attack', 'trpg_combat_advance', 'trpg_item', 'trpg_gear', 'trpg_party', 'trpg_relation', 'trpg_state', 'trpg_narrate', 'trpg_recap', 'trpg_lore', 'trpg_rules']

function object(x) { need(x && typeof x === 'object' && !Array.isArray(x), 'input 必须是对象'); return x }
export function normalizeToolInput(input = {}) {
  if (typeof input === 'string') {
    try { input = JSON.parse(input) }
    catch { throw new Error('input 字符串不是合法JSON对象；请直接传 {"text":"内容"} 这样的对象，不要传损坏的引号文本') }
  }
  need(input && typeof input === 'object' && !Array.isArray(input), 'input 必须是对象；不接受数组、null、数字或多重编码字符串')
  return input
}
function once(s, source) { safeId(source, '来源编号'); need(!s.sources.includes(source), '该来源已结算，不能重复领奖'); s.sources.push(source) }
function parseTags(input, max = 3) {
  need(Array.isArray(input) && input.length <= max, `标签须为数组且最多 ${max} 个`)
  const tags = normalizeTags(input.map((tag) => {
    if (typeof tag === 'string') return { name: nonempty(tag, '标签', 40), modifier: 1 }
    object(tag)
    need(tag.note === undefined || (typeof tag.note === 'string' && tag.note.length <= 500), '标签说明须为至多500字的字符串')
    return { name: nonempty(tag.name, '标签', 40), modifier: integer(tag.modifier ?? 1, -1, 1, '标签修正'), note: tag.note?.trim() ?? '' }
  }))
  need(new Set(tags.map((t) => t.name)).size === tags.length, '标签名不能重复')
  return tags
}
function addCharacter(s, input) {
  outsideBattle(s)
  const id = safeId(input.id, '角色编号'); need(id !== 'traveler' && !Object.hasOwn(s.characters, id), '角色编号保留或已存在')
  const count = Object.values(s.characters).filter((a) => a.type === 'player').length
  need(count < (s.mode === 'solo' ? 1 : 4), '该模式玩家位已满')
  const weapon = input.weapon ?? '单手剑'; need(Object.hasOwn(WEAPONS, weapon), '未知武器')
  const powerType = input.powerType ?? (input.vision === true ? 'vision' : 'mundane')
  need(['vision', 'mundane', 'custom'].includes(powerType), '能力来源须为 vision/mundane/custom')
  const vision = powerType === 'vision'
  need(input.vision === undefined || input.vision === vision, '神之眼声明与能力来源冲突')
  const element = vision ? input.element : null
  need(!vision || ELEMENTS.includes(element), '请选择一种神之眼元素')
  need(vision || input.element == null, '无神之眼或待审核能力不能直接指定元素')
  need(vision || weapon !== '法器', '无元素能力不能以法器直接发动元素攻击；可改用其他武器或提交特殊能力提案')
  const ability = powerType === 'custom' ? {
    source: nonempty(input.ability?.source, '特殊能力来源'), effect: nonempty(input.ability?.effect, '特殊能力效果'),
    limits: nonempty(input.ability?.limits, '特殊能力限制'), cost: nonempty(input.ability?.cost, '特殊能力代价'),
  } : null
  const tags = parseTags(input.tags ?? ['冒险家', '野外追踪', '遗迹调查'])
  const attributes = input.attributes ?? BUILD_SCHEMES[input.scheme ?? '均衡']; need(attributes, '未知建卡方案')
  const actor = createCharacter({ id, name: nonempty(input.name ?? '初行者', '角色名', 40), type: 'player', attributes, element, weapon,
    vision, region: input.region ?? '蒙德', tags })
  actor.background = input.background ? nonempty(input.background, '背景', 1000) : ''
  actor.motivation = input.motivation ? nonempty(input.motivation, '冒险动机') : ''
  actor.power = { type: powerType, status: ability ? 'pending' : 'approved', proposal: ability }
  actor.gear.weapon = { type: weapon, quality: 1 }
  s.world.creationComplete = false
  s.characters[id] = actor; refreshAll(s)
  return actor
}

export class Runtime {
  #journals = new Map()
  constructor({ root, d6Source, random, journalCacheSize = 8, journalCacheBytes = 16 * 1024 * 1024 } = {}) {
    releaseInfo()
    this.root = path.resolve(root ?? process.cwd())
    this.rng = { d6: d6Source, random: random ?? (() => randomInt(0, 0x100000000) / 0x100000000) }
    this.journalCacheSize = integer(journalCacheSize, 0, 64, '存档缓存数量')
    this.journalCacheBytes = integer(journalCacheBytes, 0, 256 * 1024 * 1024, '存档缓存字节')
  }
  journal(mode, slot) {
    safeId(slot, '槽位')
    need(['solo', 'multi'].includes(mode), '须明确指定 mode: solo 或 multi')
    const key = `${mode}/${slot}`
    const journal = this.#journals.get(key) ?? new Journal(this.root, mode, slot)
    journal.assertSafePath()
    this.#journals.delete(key)
    this.#journals.set(key, journal)
    return journal
  }
  get journalCacheInfo() {
    return { entries: this.#journals.size, bytes: [...this.#journals.values()].reduce((n, journal) => n + journal.cacheBytes, 0) }
  }
  clearJournalCache() { this.#journals.clear() }
  execute(request) {
    try { return this.executeRequest(request) }
    finally {
      while (this.#journals.size && (this.#journals.size > this.journalCacheSize || this.journalCacheInfo.bytes > this.journalCacheBytes)) this.#journals.delete(this.#journals.keys().next().value)
    }
  }
  executeRequest(request) {
    object(request)
    const { tool, mode, slot, requestId, expectedRevision } = request
    let { input } = request
    input = normalizeToolInput(input)
    need(TOOL_NAMES.includes(tool), '未知工具')
    if (tool === 'trpg_state' && ['correctFact', 'retractFact', 'retractFacts'].includes(input.op)) {
      need(Number.isInteger(expectedRevision), '事实写入须先用facts读取清单，并将返回的revision作为expectedRevision传回，避免依据过期状态纠错')
    }
    if (tool === 'trpg_combat_attack') need((input.op === undefined || input.op === 'act') && !['enemy', 'advance', 'start'].includes(input.action), '攻击便捷工具仅执行我方动作；敌方回合请用trpg_combat input:{op:"enemy"}，推进用trpg_combat_advance')
    const journal = this.journal(mode, slot)
    if (tool === 'trpg_save' && input.op === 'version') return { release: releaseInfo() }
    if (tool === 'trpg_char' && ['search', 'profile'].includes(input.op)) {
      const station = input.station ?? (fs.existsSync(journal.file) ? journal.load().timeline.index : 1)
      need(Number.isInteger(station) && station >= 1 && station <= STATIONS.length, '角色资料station须为1–9')
      return characterProfiles(input, station)
    }
    if (tool === 'trpg_save' && input.op === 'checkpoint') {
      return { checkpoint: createCheckpoint(this.root, mode, slot, input.name, input.description) }
    }
    if (tool === 'trpg_save' && input.op === 'checkpoints') {
      return { checkpoints: listCheckpoints(this.root, mode, slot) }
    }
    if (tool === 'trpg_save' && input.op === 'branch') {
      need(input.playerConfirmed === true, '读取回溯点会切换当前测试槽位，须由玩家明确确认')
      return branchCheckpoint(this.root, mode, slot, input.checkpointId, input.targetSlot)
    }
    if (tool === 'trpg_char' && input.op === 'guidance') {
      const station = input.station ?? (input.topic === 'chapter' ? journal.load().timeline.name : '蒙德')
      need(STATIONS.includes(station), 'guidance station无效')
      return readGuidance(input, { slot, station })
    }
    if (tool === 'trpg_char' && input.op === 'opening') {
      const station = input.startStation ?? '蒙德'
      need(STATIONS.includes(station), `开场站点无效；可选：${STATIONS.join('、')}`)
      need(input.profile === undefined || ['full', 'staged'].includes(input.profile), 'profile须为full或staged')
      if (input.profile === 'staged') return { release: releaseInfo(), opening: openingFor(station), startStation: station, creation: CREATION_GUIDE, ...stagedOpening(station, slot) }
      return { release: releaseInfo(), opening: openingFor(station), startStation: station, creation: CREATION_GUIDE,
        gmInstructions: fs.readFileSync(new URL('../prompt/gm-system.md', import.meta.url), 'utf8'),
        gmMainline: fs.readFileSync(new URL('../prompt/mainline-rules.md', import.meta.url), 'utf8') }
    }
    if (tool === 'trpg_rules') return ruleReference(input.scope, VERSION)
    if (tool === 'trpg_save' && input.op === 'list') {
      const result = {}
      for (const m of ['solo', 'multi']) {
        const base = path.join(this.root, 'save', 'slots', m)
        result[m] = fs.existsSync(base) ? fs.readdirSync(base, { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name) : []
      }
      return result
    }
    if (tool === 'trpg_save' && input.op === 'verify') return journal.verify()
    if ((tool === 'trpg_save' && ['status', 'load', 'export'].includes(input.op)) || tool === 'trpg_recap') {
      const records = journal.records()
      need(records.length, '槽位尚未创建，请先新建战役')
      const state = structuredClone(records.at(-1).after)
      const compatibility = saveCompatibility(state)
      const limit = integer(input.limit ?? 20, 1, 100, '摘要条数')
      const openScene = state.scene && !state.scene.closed ? state.scene : null
      const sceneOpenDay = openScene ? (Number.isInteger(openScene.openDay) ? openScene.openDay : inferSceneOpenDay(records, openScene.id)) : null
      return { release: releaseInfo(), compatibility, state: publicState(state), sceneOpenDay, warnings: consistencyWarnings(state, sceneOpenDay),
        creation: creationStatus(state),
        recentEvents: records.slice(-limit).map(({ id, at, command }) => ({ id, at, command })), integrity: journal.verifyRecords(records) }
    }
    if (tool === 'trpg_lore') return searchLore(journal.load(), input)
    if (tool === 'trpg_combat' && ['search', 'profile'].includes(input.op)) return enemyProfiles(input)
    if (tool === 'trpg_combat' && input.op === 'roster') return { enemies: listEnemies(), templates: listCombatTemplates(), budget: ENCOUNTER_LIMITS.standard.budget, limits: ENCOUNTER_LIMITS, note: 'enemies为常规及主线首领入口，templates为中性结算模板；资料先search/profile，主线首领须核对章节/在场及mainline交战目标与改编说明，胜利不自动完成危机。旧地区首领/传奇不再提供新开战入口，历史快照保留。budget为通用上限；solo普通遭遇按实际参战人数使用independent或accompanied；单独首领成本4。' }
    if (tool === 'trpg_gear' && input.op === 'catalog') return { weapons: listWeapons(), sets: ARTIFACT_SETS }
    if (tool === 'trpg_item' && input.op === 'list') { const s = journal.load(); return { supplies: s.supplies, inventory: s.inventory } }
    if (tool === 'trpg_char' && input.op === 'list') return { characters: journal.load().characters }
    if (tool === 'trpg_party' && input.op === 'status') {
      const s = journal.load()
      return {
        traveler: travelerStatus(s),
        present: presentCharacters(s).map(a => a.id),
        guest: s.scene?.closed ? null : s.scene?.guest ?? null,
      }
    }
    if (tool === 'trpg_char' && input.op === 'get') return { actor: actorOf(journal.load(), input.id) }
    if (tool === 'trpg_state' && input.op === 'get') return { state: publicState(journal.load()) }
    if ((tool === 'trpg_state' && input.op === 'travelerIdentity') || (tool === 'trpg_char' && input.op === 'creationStatus')) {
      const state = journal.load()
      return { revision: state.revision, creation: creationStatus(state) }
    }
    if (tool === 'trpg_state' && input.op === 'honors') {
      const s = journal.load()
      need(input.subject === undefined || input.subject === 'traveler' || s.characters[input.subject]?.type === 'player', '称号主体须为traveler或已有玩家角色id')
      return { revision: s.revision, honors: (s.world.honors ?? []).filter(h => input.subject === undefined || h.subject === input.subject),
        note: '公开声望按已记录事迹与传播渠道承接，不代表人人认得本人；旧档无记录时返回空，不自动补写。' }
    }
    // 当前有效事实清单只读，不写入 Journal；1-based 序号仅用于紧接着的修正请求。
    if (tool === 'trpg_state' && input.op === 'facts') {
      const state = journal.load()
      return { revision: state.revision, facts: state.world.known_facts.map((text, index) => ({ factIndex: index + 1, text })) }
    }
    // 换站前的待处理清单是只读查询：不写档，否则查一次就多一条事件。
    if (tool === 'trpg_state' && input.op === 'threads') {
      const state = journal.load()
      const gate = threadGate(state)
      return { threadList: gate.threads, blocking: gate.blocking.map(t => t.id),
        blockingDetails: gate.blocking, undecided: gate.undecided.map(t => t.id),
        deferred: gate.deferred.map(t => t.id), needsClassification: gate.needsClassification,
        summary: describeThreadGate(gate) ?? '当前没有待处理的线索，可以换站。', timeline: state.timeline }
    }

    const create = tool === 'trpg_save' && ['new', 'demo'].includes(input.op)
    // trpg_apply 先归一 HP 写法，使「damage:12」与「hp:-12」共用同一指纹，重试不会二次扣血。
    // 归一结果同时用于后续逻辑，保证记账与指纹看到的是同一份参数。
    if (tool === 'trpg_apply') input = normalizeApplyInput(input)
    if (tool === 'trpg_state' && input.op === 'awardHonor') need(expectedRevision !== undefined, '授予称号前先facts核对证据并传顶层expectedRevision')
    const command = input
    let before
    const committed = journal.commit(tool, command, (old) => {
      before = old ? structuredClone(publicState(old)) : null
      let s = create ? newState(mode, slot, input) : old
      ensureParticipation(s)
      let result
      if (tool === 'trpg_save') {
        need(create, '未知存档操作')
        if (input.op === 'demo') {
          need(mode === 'solo', '固定试玩场景仅用于单人档')
          s.party.traveler = { met: true, joined: true, present: true }
          addCharacter(s, { id: 'pc', name: input.name ?? '初行者', attributes: { 体魄: 0, 灵巧: 2, 心智: 1, 感知: 1, 交涉: 0, 意志: -1 }, powerType: 'vision', element: input.element ?? '水' })
          for (const item of [
            { id: 'food', type: '料理', quantity: 2 }, { id: 'potion', type: '药剂', quantity: 2 },
            { id: 'flower', type: '圣遗物', set: '冒险家', slot: '生之花', quality: 2 },
            { id: 'material', type: '圣遗物', set: '冒险家', slot: '生之花', quality: 2 },
          ]) grantItem(s, item)
          s.notes.push('固定试玩：协会的遗失货箱。先开场勘查，再追踪足迹，最后清理瞭望台。台词是预设文本，骰点和结算实时执行。')
        }
        result = { state: publicState(s), creation: creationStatus(s) }
      } else if (tool === 'trpg_char') {
        if (input.op === 'create') result = { actor: addCharacter(s, input), creation: creationStatus(s) }
        else if (input.op === 'finalize') {
          outsideBattle(s)
          const creation = creationStatus(s)
          need(creation.step === 'ready', creation.step === 'choose_traveler' ? '建卡收尾前须询问并用trpg_state setTraveler确定空或荧；玩家跳过时授权随机，不能省略' : '须先创建玩家角色并完成特殊能力审核')
          s.world.creationComplete = true
          result = { creation: creationStatus(s), travelerIdentity: travelerIdentity(s) }
        }
        else if (input.op === 'setTags') {
          outsideBattle(s)
          need(!s.scene || s.scene.closed, '标签修正须在场景外，不能为当前检定临时改卡')
          const actor = actorOf(s, input.id)
          need(actor.type === 'player', '仅可修正玩家标签')
          need(input.playerConfirmed === true, '须经玩家确认才能修正标签')
          const reason = nonempty(input.reason, '标签修正原因')
          const before = structuredClone(actor.tags)
          const tags = parseTags(input.tags, Math.max(3, actor.tags.length))
          actor.tags = tags
          result = { actor, correction: { before, after: tags, reason } }
        }
        else if (input.op === 'approvePower') {
          outsideBattle(s)
          need(!s.scene || s.scene.closed, '特殊能力须在场景外审核，不能临时改卡解围')
          const actor = actorOf(s, input.id)
          const pending = actor.power?.status === 'pending'
          const elemental = input.mechanic === 'elemental'
          const upgrade = elemental && actor.power?.status === 'approved' && actor.power.mechanic === 'narrative' && actor.element == null
          need(actor.type === 'player' && actor.power?.type === 'custom' && (pending || upgrade), '没有可审核的自定义能力，或已确认战斗元素')
          need(input.playerConfirmed === true, '须先向玩家展示裁定并取得确认')
          need(elemental || input.mechanic === 'narrative', '特殊能力机制须为 narrative 或 elemental')
          need(elemental ? ELEMENTS.includes(input.element) : input.element == null, elemental ? '请选择一种有效的自定义战斗元素' : '仅叙事能力不能指定战斗元素')
          const ruling = nonempty(input.reason, '设定审核与适用范围')
          actor.power = { ...actor.power, status: 'approved', mechanic: input.mechanic,
            ...(elemental && { element: input.element }), ...(upgrade && { previousRuling: actor.power.ruling }), ruling }
          if (elemental) actor.element = input.element
          result = { actor }
        }
        else if (input.op === 'grow') {
          outsideBattle(s); const actor = actorOf(s, input.id); once(s, nonempty(input.source, '成长来源', 48))
          need(actor.type === 'player', '旅行者随玩家动态成长')
          if (input.tag) {
            const tag = parseTags([input.tag])[0]
            need(!actor.tags.some((old) => old.name === tag.name), '标签名不能重复')
            addTag(actor, tag)
          }
          else if (input.expertise) addExpertise(actor, { name: nonempty(input.expertise, '专长', 40), text: nonempty(input.description, '专长描述') })
          else {
            need(ATTRIBUTES.includes(input.attribute), '未知属性'); need(!actor.attributeGrown && actor.attributes[input.attribute] < 3, '全程属性只能增长一次且上限 +3')
            actor.attributes[input.attribute]++; actor.attributeGrown = true
          }
          refreshAll(s); result = { actor }
        } else throw new Error('未知角色操作')
      } else if (tool === 'trpg_roll') {
        const expr = nonempty(input.expr, '骰式', 40)
        need(/^(?:[1-9]|[1-9]\d)?d6(?:[+-]\d{1,2})?$/.test(expr), '通用骰只支持 1–99 个 d6 及整数修正')
        result = { roll: rollExpression(expr, this.rng.d6), purpose: nonempty(input.purpose ?? '通用判定', '用途') }
      } else if (tool === 'trpg_scene' || tool === 'trpg_check') {
        result = this.scene(s, { ...input, op: tool === 'trpg_check' ? 'check' : input.op })
      } else if (tool === 'trpg_combat') {
        if (input.op === 'start') result = openBattle(s, input)
        else if (input.op === 'act') result = playerAction(s, input, this.rng)
        else if (input.op === 'enemy') result = enemyAction(s, this.rng)
        else if (input.op === 'advance') result = nextRound(s, this.rng)
        else if (input.op === 'split') result = tacticalSplit(s, input.actorId, input.targetIds)
        else if (input.op === 'join') {
          const b = battleOf(s)
          need(!b.party.some(p => p.id === input.actorId), '该角色已在战斗中')
          prepareReinforcement(s, input)
          result = joinBattle(s, input.actorId)
        }
        else throw new Error('未知战斗操作')
      } else if (tool === 'trpg_combat_attack') result = playerAction(s, { ...input, action: input.action ?? 'attack' }, this.rng)
      else if (tool === 'trpg_combat_advance') result = nextRound(s, this.rng)
      else if (tool === 'trpg_item') result = this.items(s, input)
      else if (tool === 'trpg_gear') {
        if (input.op === 'equip') result = equipItem(s, input)
        else if (input.op === 'upgrade') result = upgrade(s, input)
        else throw new Error('未知装备操作')
      } else if (tool === 'trpg_recover') result = this.rest(s, input)
      else if (tool === 'trpg_party') result = this.party(s, input)
      else if (tool === 'trpg_relation') result = this.relation(s, input)
      else if (tool === 'trpg_state') result = this.world(s, input)
      else if (tool === 'trpg_narrate') {
        const text = nonempty(input.text, '叙事', 3000); s.notes.push(text); s.notes = s.notes.slice(-100)
        result = { text, ...narrateConsistency(s, text) }
      } else if (tool === 'trpg_apply') {
        outsideBattle(s); nonempty(input.reason, 'GM 裁定原因')
        const actor = actorOf(s, input.actor)
        // HP 写法已在 commit 前归一为带符号的 hp（见 normalizeApplyInput）。
        // 绝对目标值误当增量会在这里被拒，而不是被上限夹成一次空操作。
        requireSurvivableHeal(actor, input)
        if (input.energy !== undefined) integer(input.energy, -10, 10, '能量变更')
        if (input.removeStatus?.includes('重伤')) nonempty(input.treatment, '解除重伤的剧情医治依据')
        for (const key of ['addStatus', 'removeStatus']) if (input[key]) need(Array.isArray(input[key]) && input[key].length <= 10 && input[key].every((x) => typeof x === 'string' && x.length <= 30), '状态列表无效')
        result = applyDelta(actor, input)
        const moved = result.after.hp !== result.before.hp
        result.hpChange = { before: result.before.hp, after: result.after.hp, delta: result.after.hp - result.before.hp,
          max: result.after.max_hp, applied: moved }
        if (input.hp !== undefined && !moved && input.addStatus === undefined && input.removeStatus === undefined) {
          // 数值确实没有变化时必须说明原因，不能让 GM 以为扣了血。
          const atMax = input.hp > 0 && result.before.hp >= result.after.max_hp
          const atZero = input.hp < 0 && result.before.hp <= 0
          result.warnings = [...(result.warnings ?? []), {
            kind: 'hp_change_no_effect',
            text: atMax ? `HP 已是满值 ${result.after.hp}/${result.after.max_hp}，本次治疗没有产生任何变化。`
              : atZero ? 'HP 已为 0，本次伤害没有进一步降低数值。'
                : `HP 数值未发生任何变化（${result.before.hp}→${result.after.hp}）。若你想把 HP 设成某个绝对值，`
                  + '请改传 damage/heal，或用 hp 的带符号增减；不要传绝对目标值。',
          }]
        }
      } else throw new Error('该操作尚未启用')
      refreshAll(s)
      if (tool === 'trpg_char') result.creation = creationStatus(s)
      const summary = publicSettlement(result, input, s)
      if (summary) result = { publicSummary: summary, ...result }
      const warnings = [...(result.warnings ?? []), ...consistencyWarnings(s)]
      if (warnings.length) result.warnings = warnings.filter((w, i) => warnings.findIndex(x => x.kind === w.kind && x.threadId === w.threadId && x.sceneId === w.sceneId) === i)
      return { state: s, result: { ...result, state: publicState(s) } }
    }, { create, requestId, expectedRevision })
    // A replay may refer to an older action but contains the latest state: send a full resync.
    return before && !committed.replayed ? { ...committed, delta: stateDelta(before, committed.state) } : committed
  }
  scene(s, input) {
    outsideBattle(s)
    if (input.op === 'open') {
      need(!s.scene || s.scene.closed, '上一场景尚未关闭')
      const scene = openScene({ goal: nonempty(input.goal, '目标'), location: nonempty(input.location ?? s.world.location, '地点'),
        clockName: input.clockName === undefined ? undefined : nonempty(input.clockName, '危机钟名称', 80),
        clockMax: input.clockMax, clockCurrent: input.clockCurrent })
      // 记录开局当日的战役日，供 recap 比对场景目标是否已过期（跨日漂移）。
      Object.assign(scene, { id: `S${++s.sceneSerial}`, openDay: s.world.day, members: presentCharacters(s).map(a => a.id), itemUses: {}, progress: false, restGiven: false })
      s.scene = scene; s.world.location = scene.location; s.world.safe = input.safe === true; s.support = null
      const creation = creationStatus(s)
      return { scene, ...(creation.step !== 'ready' ? { creation, warnings: [{ kind: 'creation_pending', text: '当前仍处建卡互动；正式剧情前先完成creation中的待办，再trpg_char finalize。不要把身份未定当作选择跳过。' }] } : {}) }
    }
    const scene = prepareScene(activeScene(s))
    if (input.op === 'check') {
      const actor = actorOf(s, input.actor)
      need(sceneCharacters(s).some(a => a.id === actor.id), '检定者不在当前场景')
      need(actor.id !== 'traveler' || input.allowTraveler === true, '默认由玩家主掷；旅行者代掷须玩家明确请求')
      const helpers = input.helpers ?? []
      need(Array.isArray(helpers) && helpers.length <= 2 && new Set(helpers).size === helpers.length, '协助列表须至多两个不同队友')
      for (const id of helpers) need(id !== actor.id && sceneCharacters(s).some(a => a.id === id && a.state.hp > 0 && !a.state.status.includes('重伤')), '协助者无效或不在当前场景')
      const npcHelp = input.useSupport === true ? 1 : 0
      if (npcHelp) need(s.support && !s.support.suspended, '没有可用 NPC 支援')
      const bonus = Math.min(2, helpers.length + npcHelp)
      const modifiers = checkActorModifiers(actor, input)
      const result = sceneCheck(scene, { ...input,
        attribute: input.attribute ?? '灵巧', purpose: nonempty(input.purpose ?? scene.goal, '检定目的'),
        attributeMod: modifiers.attribute, tagMod: modifiers.tag, gearMod: modifiers.gear,
        difficulty: modifiers.difficulty, circumstance: modifiers.circumstance,
        helpers: bonus, consequences: sceneConsequences(input.consequences), d6Source: this.rng.d6 })
      const record = result.check
      // Retain the public actor/helper IDs expected by existing cards and saves.
      Object.assign(record, { actor: actor.id, helpers, npc: npcHelp ? s.support.id : null })
      actor.pendingSupport = false
      scene.progress = true
      if (input.unlockFlag && !['failure', 'critical_failure'].includes(record.tier)) {
        need(['road_clue'].includes(input.unlockFlag), '未知剧情解锁条件'); s.world.flags[input.unlockFlag] = true
      }
      return result
    }
    if (input.op === 'advanceClock') {
      const result = advanceClock(scene, input.amount ?? 1, nonempty(input.reason ?? '时间流逝', '危机钟推进依据'))
      return result ?? { clock: scene.clock, warning: null }
    }
    if (input.op === 'close') {
      need(input.goalAchieved === undefined || typeof input.goalAchieved === 'boolean', 'goalAchieved须为布尔值')
      const result = closeScene(scene, { summary: nonempty(input.summary ?? scene.goal, '场景总结'),
        goalAchieved: input.goalAchieved, consequences: sceneConsequences(input.consequences) })
      const departedGuest = scene.guest
      delete scene.guest
      const meaningful = scene.progress || scene.hadBattle
      const recovery = []
      if (meaningful) for (const a of sceneCharacters(s)) {
        const r = scene.restGiven ? { healed: 0 } : recover(a, '短休', RECOVERY)
        a.state.elemental_energy = a.state.max_elemental_energy
        recovery.push({ actor: a.id, ...r, energy: a.state.elemental_energy })
      }
      s.support = null
      return { ...result, ...(departedGuest ? { departedGuest } : {}), energyRestored: Boolean(meaningful), recovery,
        note: meaningful ? '已实际结算场景恢复' : '纯空场景不产生恢复，避免拆场景刷资源' }
    }
    throw new Error('未知场景操作')
  }
  items(s, input) {
    if (input.op === 'use') return useItem(s, input)
    outsideBattle(s)
    if (input.op === 'transfer') {
      safeId(input.sourceId, '转交来源')
      need(!s.sources.includes(input.sourceId), '该转交来源已结算，不能重复交出')
      const result = transferItem(s, input)
      once(s, input.sourceId)
      return result
    }
    if (input.op === 'buy') {
      need(s.world.safe && s.supplies >= 1, '购买须安全且补给不少于 1')
      need(['料理', '药剂', '绷带', '机关材料'].includes(input.type), '商店只售普通消耗品')
      s.supplies--; return { item: grantItem(s, { id: input.id ?? `shop_${s.revision}`, type: input.type, quantity: 2 }) }
    }
    if (input.op === 'grant') {
      nonempty(input.reason, '奖励依据'); once(s, input.sourceId)
      need(Array.isArray(input.items) && input.items.length <= 10, '一次最多 10 类物品')
      const items = input.items.map((item) => grantItem(s, item))
      return { items }
    }
    if (input.op === 'reward') {
      once(s, input.sourceId); nonempty(input.reason, '委托完成依据'); s.supplies = Math.min(6, s.supplies + 1)
      if (s.scene && !s.scene.closed) {
        const used = s.scene.rewardUses ??= {}
        for (const a of sceneCharacters(s)) if (!used[a.id]) {
          if (a.derived.three === '幸运儿') heal(a, 10)
          if (input.kind === '宝箱' && a.derived.three === '冒险家') heal(a, Math.floor((a.state.max_hp - a.state.hp) * 0.3))
          used[a.id] = true
        }
        s.scene.progress = true
      }
      return { supplies: s.supplies }
    }
    if (input.op === 'gather') {
      const scene = activeScene(s); once(s, input.sourceId); scene.progress = true
      return { item: grantItem(s, { id: input.id, type: '机关材料', name: nonempty(input.name, '材料名称'), quantity: 1 }) }
    }
    throw new Error('未知物品操作')
  }
  rest(s, input) {
    outsideBattle(s)
    need(['喘息', '扎营', '休整', '神像'].includes(input.level), '短休仅由场景结束结算')
    need(s.world.safe || input.level === '喘息', '须先确认当前地点安全')
    if (input.level === '扎营') { need(s.supplies >= 1, '扎营补给不足'); s.supplies--; s.world.day++ }
    if (input.level === '休整') { nonempty(input.reason, '安全休整及时间流逝依据'); s.world.day++ }
    const scene = input.level === '神像' ? activeScene(s) : null
    if (scene) {
      need(s.world.statueDay !== s.world.day && !scene.restGiven, '本日神像恩泽或本场短休已使用')
      need(input.anchor && s.world.anchors.some((a) => a.id === input.anchor && a.kind === '神像' && a.station === s.timeline.index), '请先现场激活当前站点神像')
      s.world.statueDay = s.world.day; scene.restGiven = true; scene.progress = true
    }
    const recovery = (s.scene && !s.scene.closed ? sceneCharacters(s) : presentCharacters(s)).map((a) => ({ actor: a.id, ...recover(a, scene ? '短休' : input.level, RECOVERY) }))
    return { recovery, supplies: s.supplies, day: s.world.day }
  }
  party(s, input) {
    if (input.op === 'guestJoin' || input.op === 'guestLeave') {
      outsideBattle(s)
      const scene = activeScene(s)
      if (input.op === 'guestLeave') {
        need(scene.guest && scene.guest.id === input.npc, '该人物不是当前场景的临时队员')
        const reason = nonempty(input.reason, '临时队员离队的现场依据')
        const departedGuest = scene.guest
        delete scene.guest
        if (s.support?.id === departedGuest.id) s.support = null
        return { guest: null, departedGuest, reason }
      }
      need(!scene.guest, '每场最多一位临时队员，须先处理现有队员的离队')
      need(sceneCharacters(s).some(a => a.type === 'player'), '须有玩家角色实际在当前场景')
      const id = safeId(input.npc, '临时队员资料 ID')
      const { total } = characterProfiles({ op: 'search', id }, s.timeline.index)
      need(total === 1, '未找到本章节可读取的角色资料')
      const name = nonempty(input.name, '临时队员在现场使用的公开称呼', 80)
      const reason = nonempty(input.reason, '临时入队的现场必要性和人物职责')
      scene.guest = { id, name, reason }
      return { guest: scene.guest }
    }
    if (input.op === 'traveler') {
      outsideBattle(s); need(s.mode === 'solo', '旅行者同行状态仅用于单人档')
      nonempty(input.reason, '结识或同行变化的实际事件依据')
      const p = s.party.traveler
      if (input.action === 'meet') {
        need(!p.met, '已经结识旅行者，无须重新结识')
        need(!s.world.flags.no_traveler_premise || input.playerConfirmed === true, '玩家已明确不见旅行者；改变偏好须玩家确认')
        need(Object.values(s.characters).some(a => a.type === 'player'), '先创建玩家角色')
        p.met = true
        if (s.world.flags.no_traveler_premise) s.world.flags.no_traveler_premise = false
        refreshAll(s)
      } else if (input.action === 'join') {
        need(p.met && !p.joined, '须先实际结识，且尚未同行')
        need(input.playerConfirmed === true, '同行须玩家明确同意')
        p.joined = true; p.present = true
      } else if (input.action === 'leave') {
        need(p.joined && p.present, '旅行者当前没有在场同行')
        p.present = false
      } else if (input.action === 'return') {
        need(p.joined && !p.present, '须为已同行但暂时不在场')
        p.present = true
      } else if (input.action === 'dismiss') {
        need(p.joined, '旅行者尚未同行')
        p.joined = false; p.present = false
      } else throw new Error('旅行者状态操作须为 meet/join/leave/return/dismiss')
      if (s.scene && !s.scene.closed) {
        s.scene.members = s.scene.members.filter(id => id !== 'traveler')
        if (p.present && p.joined) s.scene.members.push('traveler')
      }
      return { traveler: { ...p }, present: presentCharacters(s).map(a => a.id) }
    }
    if (input.op === 'support') {
      activeScene(s)
      const actor = actorOf(s, input.actor)
      need(sceneCharacters(s).some(a => a.id === actor.id), '支援对象不在当前场景')
      const npcId = safeId(input.npc, 'NPC 编号')
      need(!s.world.flags[`betray_${npcId}`], '重大背叛尚未修复，该 NPC 暂不协作')
      const reason = nonempty(input.reason, 'NPC 在场、愿意且能够协作的剧情依据')
      need(!s.support || s.support.id === input.npc, '每场只能一名 NPC 支援')
      s.support = { id: npcId, name: nonempty(input.name, 'NPC 名称'), reason }
      return { support: s.support }
    }
    if (input.op === 'assist') {
      const b = s.battle; need(b && !b.over && s.support && !b.supportUsed, '需要可用支援且本战尚未使用')
      const t = currentTurn(s); need(t?.side === 'party' && t.id === input.actor, '只能支援当前行动者')
      actorOf(s, input.actor).pendingSupport = true; b.supportUsed = true
      return { support: s.support, circumstance: 1 }
    }
    if (input.op === 'unlock') {
      outsideBattle(s); nonempty(input.reason, '已达地区共鸣依据')
      const allowed = ['风', '岩', '雷', '草', '水', '火', '冰']
      const needed = { 风: 1, 岩: 2, 雷: 3, 草: 4, 水: 5, 火: 6, 冰: 9 }
      need(allowed.includes(input.element) && s.timeline.index >= needed[input.element], '尚未到可共鸣阶段')
      const traveler = actorOf(s, 'traveler')
      need(travelerStatus(s).present && travelerStatus(s).joined, '旅行者须实际在场才能共鸣')
      if (!traveler.unlockedElements.includes(input.element)) traveler.unlockedElements.push(input.element)
      return { unlocked: traveler.unlockedElements }
    }
    throw new Error('未知队伍操作；切换元素用战斗 switch 动作')
  }
  relation(s, input) {
    outsideBattle(s); const actor = actorOf(s, input.actor); const id = safeId(input.npc, 'NPC 编号')
    const old = actor.relations[id] ?? '陌生'
    if (input.op === 'get') return { relation: old }
    nonempty(input.reason, '关系事件原因'); once(s, input.sourceId)
    if (input.op === 'raise') {
      const index = RELATION_TIERS.indexOf(old); need(index < 3, '已达到羁绊')
      actor.relations[id] = RELATION_TIERS[index + 1]
    } else if (input.op === 'betray') {
      s.world.flags[`betray_${id}`] = true
      if (s.support?.id === id) s.support = null
    } else if (input.op === 'repair') s.world.flags[`betray_${id}`] = false
    else throw new Error('未知关系操作')
    return { npc: id, from: old, to: actor.relations[id] ?? old }
  }
  world(s, input) {
    // 事实纠错不改变战斗行动，允许在任何场景中修正主持失误。
    if (!['correctFact', 'retractFact', 'retractFacts'].includes(input.op)) outsideBattle(s)
    // Accept the unambiguous nested spelling produced by older GM calls.
    if (Object.hasOwn(input, 'addThread')) {
      need(Object.keys(input).length === 1 && input.addThread && typeof input.addThread === 'object' && !Array.isArray(input.addThread), 'addThread 写法冲突；请使用 {op:"addThread",id:"线索编号",text:"线索内容"}')
      need(Object.keys(input.addThread).every(key => ['id', 'text'].includes(key)), 'addThread 仅接收 id/text；标准写法为 {op:"addThread",id,text}')
      input = { ...input.addThread, op: 'addThread' }
    }
    if (input.op === 'setTraveler') return setTravelerIdentity(s, input, () => randomInt(2))
    if (input.op === 'startAtStation') {
      need(Object.keys(input).every(key => ['op', 'station', 'location', 'reason', 'playerConfirmed'].includes(key)), 'startAtStation 仅接收 station/location/reason/playerConfirmed')
      const stationIndex = STATIONS.indexOf(input.station)
      need(stationIndex >= 0, `开局站点无效；可选：${STATIONS.join('、')}`)
      need(input.playerConfirmed === true, '更改新档起点须是玩家明确选择')
      nonempty(input.reason, '玩家指定起点的依据')
      const cleanStart = s.world.day === 1 && !s.scene && !s.battle && !s.world.startStationChosen
        && s.world.threads.length === 0 && s.world.known_facts.length === 0
        && Object.keys(s.world.flags).length === 0 && s.world.anchors.length === 0
        && Object.keys(s.inventory).length === 0 && s.sources.length === 0 && s.supplies === 3
      need(cleanStart, '起点只能在尚未进入任何场景或剧情进展的新档中选择；请保留当前进度，不要强行改站')
      const station = STATIONS[stationIndex]
      s.timeline.index = stationIndex + 1; s.timeline.name = station
      s.world.location = input.location === undefined ? station : nonempty(input.location, '开局地点', 120)
      s.world.startStationChosen = true
      s.notes.push(`开局修正：玩家明确选择从${station}开始；此前默认蒙德的开场文案不作为已发生事实，更早站点保持未经历、未完成。依据：${input.reason.trim()}`)
    } else if (input.op === 'set') {
      need(Object.keys(input).every(key => ['op', 'location', 'safe', 'day', 'flagKey', 'flagValue', 'reason'].includes(key)), 'set 仅接收 location/safe/day/flagKey/flagValue/reason；未知字段不会记录')
      nonempty(input.reason, '世界状态变化依据')
      if (input.day !== undefined) {
        integer(input.day, 1, 100000, '战役日期')
        need(input.day >= s.world.day, '日期不能倒退；set day 仅记录已发生的时间流逝，不代替回档')
        s.world.day = input.day
      }
      if (input.location !== undefined) s.world.location = nonempty(input.location, '地点')
      if (input.safe !== undefined) { need(typeof input.safe === 'boolean', 'safe 须为布尔值'); s.world.safe = input.safe }
      if (input.flagKey) {
        const key = safeId(input.flagKey, '旗标'); need(typeof input.flagValue === 'boolean', '剧情旗标仅接受布尔值'); s.world.flags[key] = input.flagValue
      }
    } else if (input.op === 'addThread') {
      const id = safeId(input.id, '线索编号'); need(!s.world.threads.some((t) => t.id === id), '线索编号重复')
      // kind 区分主线关键线索与普通支线：主线未收束会阻止换站。
      const kind = input.kind ?? '支线'
      need(THREAD_KINDS.includes(kind), `线程分类须为 ${THREAD_KINDS.join('/')}：主线关键线索未收束会阻止换站，普通支线可由玩家完成、放弃或延期`)
      const thread = { id, text: nonempty(input.text, '线索'), status: 'open', kind, originStation: s.timeline.index }
      if (input.deadlineDay !== undefined) {
        thread.deadlineDay = integer(input.deadlineDay, s.world.day, 100000, '截止战役日')
        thread.deadlineConsequence = nonempty(input.deadlineConsequence, '过期后果')
      } else need(input.deadlineConsequence === undefined, '过期后果须同时指定deadlineDay')
      s.world.threads.push(thread)
    } else if (input.op === 'classifyThread') {
      // 旧档线程没有 kind 时由 GM 显式确认，不自动推断后写回。
      const t = s.world.threads.find((x) => x.id === input.id); need(t, '线索不存在')
      need(THREAD_KINDS.includes(input.kind), `线程分类须为 ${THREAD_KINDS.join('/')}`)
      nonempty(input.reason, '分类依据')
      const before = { kind: t.kind ?? null, inferred: t.kind === undefined ? inferThreadKind(t) : null }
      t.kind = input.kind
      return { thread: t, correction: { before, after: t.kind, reason: input.reason } }
    } else if (input.op === 'closeThread') {
      const t = s.world.threads.find((x) => x.id === input.id); need(t, '线索不存在')
      need(isPending(t), '该线索已关闭或已收束，不能重复处置')
      const { kind } = threadKindOf(t)
      const outcome = input.outcome ?? 'resolved'
      need(THREAD_OUTCOMES.includes(outcome), '处置方式须为 resolved（实际完成）或 abandoned（明确放弃）')
      // 主线关键线索只能以实际完成收束，放弃不能当成它的处置。
      need(kind === '主线' || outcome !== 'deferred', '主线关键线索请用 resolved；延期只适用于支线，且用 deferThread')
      if (kind === '主线') need(outcome === 'resolved', '主线关键线索不能以放弃收束：未收束会阻止换站，须实际完成或如实保留为未完成')
      if (t.status !== 'closed' && Number.isInteger(t.deadlineDay) && s.world.day > t.deadlineDay) {
        t.deadlineResolution = nonempty(input.resolution, '已过时限，须说明实际后果/验货结果，不能直接标成正常完成')
      }
      if (outcome === 'abandoned') t.abandonReason = nonempty(input.resolution, '放弃该支线的说明与后续影响')
      t.status = 'closed'; t.outcome = outcome
    } else if (input.op === 'deferThread') {
      const t = s.world.threads.find((x) => x.id === input.id); need(t, '线索不存在')
      need(isPending(t), '该线索已关闭或已收束，不能延期')
      const { kind } = threadKindOf(t)
      need(kind === '支线', '主线关键线索不能延期：未收束会阻止换站，须实际完成或如实保留为未完成')
      nonempty(input.reason, '延期理由：玩家选择了暂时不处理')
      // 已延期的线索仍属未收束，允许再次延期，但每次都留下新的目标站。
      t.status = 'deferred'; t.outcome = 'deferred'
      t.deferrals = [...(t.deferrals ?? []), { fromStation: s.timeline.index, toStation: s.timeline.index + 1, reason: input.reason }]
      t.deferredTo = s.timeline.index + 1; t.deferReason = input.reason
    } else if (input.op === 'addFact') {
      const text = nonempty(input.text, '已知事实')
      guardIdentityFact(s, null, text)
      s.world.known_facts.push(text)
    }
    else if (input.op === 'correctFact') {
      need(Object.keys(input).every(key => ['op', 'factIndex', 'expectedText', 'replacement', 'reason'].includes(key)), 'correctFact 仅接收 factIndex/expectedText/replacement/reason')
      const index = integer(input.factIndex, 1, s.world.known_facts.length, '事实编号') - 1
      const before = s.world.known_facts[index]
      need(typeof input.expectedText === 'string' && input.expectedText === before, '事实已变化或编号过期；先用 trpg_state facts 刷新有效事实清单')
      const replacement = nonempty(input.replacement, '更正后的事实')
      need(replacement !== before, '更正内容与原事实相同；如需删除请用 retractFact')
      const reason = nonempty(input.reason, '更正依据')
      guardIdentityFact(s, before, replacement)
      s.world.known_facts[index] = replacement
      return { world: s.world, timeline: s.timeline, correction: { op: 'correctFact', factIndex: index + 1, before, after: replacement, reason } }
    } else if (input.op === 'retractFact') {
      need(Object.keys(input).every(key => ['op', 'factIndex', 'expectedText', 'reason'].includes(key)), 'retractFact 仅接收 factIndex/expectedText/reason')
      const index = integer(input.factIndex, 1, s.world.known_facts.length, '事实编号') - 1
      const before = s.world.known_facts[index]
      need(typeof input.expectedText === 'string' && input.expectedText === before, '事实已变化或编号过期；先用 trpg_state facts 刷新有效事实清单')
      const reason = nonempty(input.reason, '撤回依据')
      guardIdentityFact(s, before, null)
      s.world.known_facts.splice(index, 1)
      return { world: s.world, timeline: s.timeline, correction: { op: 'retractFact', factIndex: index + 1, before, reason } }
    } else if (input.op === 'retractFacts') {
      need(Object.keys(input).every(key => ['op', 'items'].includes(key)), 'retractFacts 仅接收items数组')
      need(Array.isArray(input.items) && input.items.length >= 1 && input.items.length <= 50, 'items须为1–50条待撤回事实')
      const indexes = new Set()
      const items = input.items.map(item => {
        object(item)
        need(Object.keys(item).every(key => ['factIndex', 'expectedText', 'reason'].includes(key)), '每条撤回事实仅接收factIndex/expectedText/reason')
        const factIndex = integer(item.factIndex, 1, s.world.known_facts.length, '事实编号')
        need(!indexes.has(factIndex), '同一批撤回中事实编号不能重复')
        indexes.add(factIndex)
        const before = s.world.known_facts[factIndex - 1]
        need(typeof item.expectedText === 'string' && item.expectedText === before, `第${factIndex}条事实已变化或编号过期；整批未修改，请先刷新有效事实清单`)
        guardIdentityFact(s, before, null)
        return { factIndex, before, reason: nonempty(item.reason, '撤回依据') }
      })
      // 先完整校验整批，再倒序删除；任一条过期都会使事务整体失败。
      for (const item of [...items].sort((a, b) => b.factIndex - a.factIndex)) s.world.known_facts.splice(item.factIndex - 1, 1)
      return { world: s.world, timeline: s.timeline, corrections: items }
    }
    else if (input.op === 'anchor') {
      need(s.world.safe, '须现场确认安全后激活')
      const id = safeId(input.id, '锚点编号'); need(!s.world.anchors.some((a) => a.id === id), '锚点已激活')
      need(['锚点', '神像'].includes(input.kind ?? '锚点'), '未知地标类型')
      s.world.anchors.push({ id, name: nonempty(input.name, '地标名'), location: s.world.location, station: s.timeline.index, kind: input.kind ?? '锚点' })
    } else if (input.op === 'teleport') {
      need(s.world.safe, '追逐、封锁或危险中不能传送')
      const from = s.world.anchors.find((a) => a.id === input.from), to = s.world.anchors.find((a) => a.id === input.to)
      need(from && to && from.location === s.world.location && from.station === s.timeline.index && to.station === s.timeline.index, '须从当前安全地标到同站已知地标')
      s.world.location = to.location
    } else if (input.op === 'awardHonor') {
      return awardHonor(s, input)
    } else if (input.op === 'nextStation') {
      need(!s.scene || s.scene.closed, '先结束当前场景')
      need(s.timeline.index < STATIONS.length, '已到最终站')
      nonempty(input.reason, '当前站点主线完成依据')
      // 未收束的线索不能随换站一起消失：蒙德实机曾以原创风场善后宣布"蒙德篇结束"，
      // 而风龙危机从未推进。主线关键线索未实际完成即阻止换站；支线须由玩家完成/放弃/延期。
      const gate = threadGate(s)
      need(!gate.blocking.length, `换站前仍有关键主线未收束：${gate.blocking.map(t => `${t.id}（${t.text}）`).join('；')}。`
        + '主线只能实际完成，不能放弃或延期绕过；先用 trpg_state threads 展示待处理清单与后果，再按实际结果 closeThread。')
      need(!gate.undecided.length, `换站前还有支线未处置：${gate.undecided.map(t => t.id).join('、')}。`
        + '先用 trpg_state threads 把清单和后果展示给玩家，让他选择完成（closeThread resolved）、放弃（closeThread abandoned）或延期（deferThread），再换站。')
      const warnings = honorWarnings(s)
      s.timeline.index++; s.timeline.name = STATIONS[s.timeline.index - 1]; s.world.location = s.timeline.name; s.world.safe = true
      return { world: s.world, timeline: s.timeline, warnings, honors: s.world.honors ?? [] }
    } else throw new Error('未知世界状态操作：input 必须指定 op（get/set/startAtStation/addThread/threads/classifyThread/closeThread/deferThread/addFact/facts/correctFact/retractFact/retractFacts/anchor/teleport/honors/awardHonor/nextStation）；例如 {op:"addThread",id:"线索编号",text:"线索内容",kind:"支线"}')
    // 单条线索操作把该线索一并返回，便于 GM 直接展示前后状态。
    const touched = (input.op === 'closeThread' || input.op === 'deferThread' || input.op === 'classifyThread')
      ? s.world.threads.find(x => x.id === input.id) : null
    return touched ? { world: s.world, timeline: s.timeline, thread: touched } : { world: s.world, timeline: s.timeline }
  }
}
