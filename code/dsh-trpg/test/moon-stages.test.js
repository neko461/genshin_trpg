import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { characterProfiles } from '../engine/character-profiles.js'
import { searchLore } from '../engine/lore.js'
import { readGuidance } from '../engine/guidance.js'
import { enemyProfiles } from '../engine/enemy-profiles.js'

test('哥伦比娅按地区阶段供GM读取，两地资料一致且不恢复永久禁接触', () => {
  assert.equal(characterProfiles({ op: 'profile', query: '哥伦比娅' }, 7).character, undefined)
  const local = characterProfiles({ op: 'profile', id: 'nuodekalai-001' }, 8)
  assert.equal(local.audience, 'GM')
  assert.equal(local.character.level, '剧情')
  assert.match(local.character.text, /允许本人出场/)
  assert.match(local.character.text, /见面不等于知道身份/)
  assert.doesNotMatch(local.character.text, /永见不到|连远景\/过场也不出现|任何情况下.*不可.*出场/)
  assert.equal(characterProfiles({ op: 'profile', id: 'zhidong-017' }, 8).character, undefined)
  const later = characterProfiles({ op: 'profile', id: 'zhidong-017' }, 9)
  assert.equal(local.character.text, later.character.text)
  const priestess = characterProfiles({ op: 'profile', id: 'nuodekalai-002' }, 8).character.text
  assert.match(priestess, /身份确证后可按亲历内容说清/)
  assert.doesNotMatch(priestess, /不可直说：神的名字/)
  for (const file of ['center_setting/center_setting.md', 'character_setting/shijie.md', 'character_setting/nuodekalai.md', 'character_setting/zhidong.md', 'world_setting/world_setting.md']) {
    const text = fs.readFileSync(new URL(`../../../${file}`, import.meta.url), 'utf8')
    assert.doesNotMatch(text, /哥伦比娅[^\r\n]{0,80}(?:永见不到|不可作为可接触角色|不作为可接触角色)/, file)
  }
})

test('玩家lore按站点与各自事件旗标解锁，不因GM可读人物而自动泄露身份或结局', () => {
  const state = (index, flags = {}, max = '剧情') => ({ timeline: { index }, world: { flags }, settings: { spoiler_max: max } })
  const query = s => searchLore(s, { query: '哥伦比娅' }).hits
  assert.deepEqual(query(state(7, { columbina_met: true, columbina_identity_revealed: true })), [])
  assert.deepEqual(query(state(8)), [])
  const met = query(state(8, { columbina_met: true }))
  assert.deepEqual(met.map(e => e.id), ['columbina-contact'])
  assert.doesNotMatch(JSON.stringify(met), /所信仰的月神|恒月|虹月|博士夺回|唯一的三月女神/)
  const known = query(state(8, { columbina_met: true, columbina_identity_revealed: true }))
  assert.deepEqual(known.map(e => e.id), ['columbina-contact', 'columbina-identity'])
  assert.match(known[1].text, /所信仰的月神/)
  assert.doesNotMatch(JSON.stringify(known), /博士被击杀|月之门|飞船/)
  assert.deepEqual(query(state(8, { columbina_met: true, columbina_identity_revealed: true }, '公开')), [])
})

test('挪德卡莱chapter加载出场与三月阶段规则，早期chapter不携带后期细节', () => {
  const local = JSON.stringify(readGuidance({ topic: 'chapter' }, { station: '挪德卡莱' }))
  assert.match(local, /挪德卡莱人物出场与月之权能阶段/)
  assert.match(local, /columbina_met/)
  assert.match(local, /三月夺回不是此战前置/)
  const early = JSON.stringify(readGuidance({ topic: 'chapter' }, { station: '蒙德' }))
  assert.doesNotMatch(early, /恒月·艾莉亚|挪德卡莱人物出场与月之权能阶段/)
  assert.equal(fs.readFileSync(new URL('../../../docs/rules/mainline-rules.md', import.meta.url), 'utf8'), fs.readFileSync(new URL('../prompt/mainline-rules.md', import.meta.url), 'utf8'))
})

test('两位首领背景区分原初三月、阶段持有状态及月之门前置，不预写战后', () => {
  const doctor = enemyProfiles({ op: 'profile', query: '三月博士' }).enemy
  assert.match(doctor.text, /恒月·艾莉亚、霜月·卡侬、虹月·桑娜妲/)
  assert.match(doctor.text, /载体、承载者及被夺\/夺回按各次事件记录/)
  const hunter = enemyProfiles({ op: 'profile', query: '猎月人' }).enemy
  assert.match(hunter.mainline.objective, /不要求提前完成博士战后的三月夺回/)
  assert.match(hunter.mainline.objective, /不自动判定死亡/)
  assert.ok(hunter.sources.some(s => s.kind === 'game-transcript'))
})
