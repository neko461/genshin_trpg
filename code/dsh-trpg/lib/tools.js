import { Runtime, TOOL_NAMES, normalizeToolInput } from '../engine/runtime.js'
import { readGuidance } from '../engine/guidance.js'
import { playerCheck } from './player-check.js'
import { modelOutput } from './model-output.js'

const descriptions = {
  trpg_save: '版本识别：version只读返回当前插件对外版本、规则版本、存档格式及内容指纹，无需建档；load另返回旧档兼容说明，state.version为创建版本，不能当作当前插件版本。存档操作：new 新建（拒绝覆盖，可选startStation为初始站点、startLocation为当地起点；省略则默认蒙德）、demo 固定试玩初始包、load/status/export 读取、list 列槽位、verify 校验事件回放。主动存档：checkpoint(name?,description?)在当前槽位建立完整回溯点及进度说明；checkpoints列出并校验回溯点；branch(checkpointId,targetSlot,playerConfirmed:true)读取到一个全新槽位并继续，原槽位与后续历史保留，目标已存在或玩家未明确确认时拒绝。只有玩家提出保存/读取时才执行，不把剧情叙事当作回档授权。常规事务写档不等于主动保存点，不例行在结算正文播报已保存或询问是否继续；玩家询问、明确要求保存/暂停/结束或写档失败时按实际结果简短说明。玩家明确指定起点时必须在new时传入同一站点。每次明确 mode 和 slot。',
  trpg_char: '人物JSON：search(query,region?,limit?)查候选，profile(query或id)仅返回单人的text；均只读，不创建存档。不传file/path；默认阶段按本档timeline，未建档为蒙德，可显式station=1–9作GM备团。角色将要登场/对话前检索，已加载内容可沿用；隐藏资料只供GM，不公开朗读，机密/绝密整篇正文不由角色查询直接返回；隐藏身份的“不可直说/按剧情揭示”按四状态执行（GM知道/可暗示/限定对象揭示/公开常识，见docs/rules/information-gates-and-reveal.md）：未满足触发条件只能暗示、不得承认，满足后只向在场当事人透露条目允许内容，公开常识须另有传播事件；温迪默认未解锁，阶段1触发待裁定。历史人物及任务NPC见世界观资料，不可邀约参战。guidance 必须使用 input:{op:"guidance",topic:"mainline"|"mondstadt"|"continuity"|"writing"}，例如 input:{op:"guidance",topic:"writing"}；这是只读调用，返回主线沙盒、蒙德关键进程、事实交接或关键场景对话自检，不建档、不修改存档。长对话出现文风漂移或上下文压缩后可调用 writing 快速重读。新团先 opening 读取分层开场与建卡引导，按guidancePlan在对应环节前读取细则；profile:full保留完整开场。guidance另支持core/mainline/chapter(station?)/creation/writing-full/geography/difficulty/companions/catalog；sectionId读取目录中的固定章节或子节；abyss/leyline/history/natlan/moon/narzissenkreuz/encounters可按topic直接读取专题。encounters是地区行动中的实机相遇规则，也随chapter一起返回。主线查询含节奏与调查，chapter省略station时按本槽读当前地区；玩家明确指定初始地区时传 startStation 并按该地区开场，同时在 trpg_save new 传同一站点，不得沿用蒙德开场。若新档已默认创建且尚无场景/剧情进展，可用 trpg_state startAtStation(station,location?,reason,playerConfirmed:true)一次性按玩家选择修正；保留角色，不把先前章节记为完成。旧团更新规范只读取不重开。create 用 id/name/scheme/background/motivation/weapon/tags；自分属性用attributes六属性对象，scheme仅均衡/专精/通才，不传custom；tags 最多3个，推荐 [{name:"家境贫寒",modifier:-1,note:"缺乏财力时不利"}]，modifier=-1/0/+1；旧字符串标签默认+1，不能把负面标签擅自变为优势。setTags(id,tags,reason,playerConfirmed:true) 在场景外修正已建玩家标签，完整记录前后值，不删角色、不重建pc，不获得成长位。grow 的 tag 同样支持{name,modifier,note}，须唯一source。powerType=vision须选element；mundane无元素；custom须ability:{source,effect,limits,cost}，待审核不得行动。approvePower(id,playerConfirmed:true,mechanic,reason,element?)在场景外审核。narrative仅叙事/既有检定；elemental须确认一种element，同一角色保留vision=false与自定义叙事提案，可用已有战斗元素技和反应。已批准的narrative旧角色也可经确认追加一次，现有战斗元素不可用此接口替换。get/list查询。creationStatus只读返回建卡阶段、待审核能力及本档旅行者身份；create后依返回的creation继续收尾。finalize确认玩家已建卡、特殊能力已批准且旅行者身份已确定，否则拒绝；准备正式剧情前调用。',
  trpg_scene: '持久化剧情场景：open(goal,location,safe,clockName?,clockMax?,clockCurrent?)；check(actor,attribute,tag?,helpers[]?,purpose,consequences?:string[],clockAdvance?)，属性与资格从真实角色卡校验，保留玩家投骰。第三次后仅软提示，条件未变不得重复掷骰，不按次数强制推进危机。动作结果仅由骰子决定，不接收goalOutcome覆盖；单次成功不自动完成整场目标。advanceClock(amount?,reason)用于有既定因果的非检定推进，不投骰、不恢复资源；check推进每次至多一格，advanceClock按amount推进至钟上限。close(summary,goalAchieved?:boolean,consequences?:string[])独立登记场景目标与叙事后果；后果文字不自动扣库存，须另用对应工具落实。关闭时实际短休回能，空场景及单纯推进危机钟不产生恢复。',
  trpg_combat: '敌种资料：search(query,limit?)仅查候选；profile(id或query)只读单个text/独立外观/已确认combatTemplate，均不写档且不代表在场。family为通称，子项不继承外观；pending/模板null须先确认，不能自填资料或file/path。roster返回常规入口、7位主线首领和中性templates；后者只说明结算，不是物种。主线首领先profile核对章节/交战目标/简化边界，start用具名名称或别名；胜利不自动完成章节或宣告角色死亡。旧地区首领/传奇已移出新开战，历史战斗快照继续结算。借用中性模板须传实际name，元素模板须传element；伤害/预算不变。持久化战斗：roster 查名录；join(actorId,reason)允许正在战斗中按实际到场依据加入已有数值角色或当前章节NPC资料ID（如mengde-005）。新NPC使用均衡属性/一星武器的标准临时战斗卡，元素武器来自资料，不等于原作全力；新成员可被攻击，从下一轮起行动，不重排当前回合、不重置敌方HP/预算；结束后临时NPC不自动常驻，伤势保留。旅行者须已结识并同意同行。不是呼喊就瞬移到场。start(enemies:[{id?,name?,template?,element?}],phases?)，敌人只接收这四字段，不传note；act(actor,action,target?)；多目标attack用pattern:sweep、targets:[两个敌人id]，skill用pattern:area、targets:[二至三个敌人id]，均须scopeReason说明位置/能力/遮挡；共用一骰、至少困难、每目标减伤前伤害×0.6，一行动且skill仅扣一次能量，单体仍用target，不得同时传target/targets；enemy 执行当前敌人；advance 在全员行动后推进。 split(actorId,targetIds:[1–2个不同敌人id])仅在本场已参战、可行动的同行同伴自己的回合使用，消耗整次行动；玩家不进入自动副线。副线最多两轮，轮末自动2d6≥8对每敌造成15伤害，否则同伴受10伤害，真实骰面/HP与laneEvents落档。侧线双方不再参加主线攻击/治疗/保护；主战场敌人清空时强制合流，不清零副线HP。胜利/撤退/超时清理分线状态；不会让未入队NPC获得独立回合，也不额外给+2。群攻频率：全体敌方合计每轮最多一次，开战锁定唯一持有者（威胁最高优先、同级列表顺序），资格始终不转移给其他敌人；暂时控制或跳过仅取消受影响的攻击机会，不补发、不转移，效果解除后原持有者在后续轮次恢复正常群攻（蓄力仍按机制结算）；永久退场后无人继承；不是每敌一次、也不是整场一次。首领HP只按本场战斗名单有无旅行者：独行65、旅行者实际参战110，不按具名/普通区分，开战锁定不追溯。禁止传入 HP、伤害、档位和轮次。',
  trpg_combat_attack: '仅我方角色动作；不能在此传op:enemy/advance，敌方请用trpg_combat {op:"enemy"}；actor/target 为存档 id，action=attack/skill/interact/defend/assist/retreat/heal/switch/guard/transfer。玩家attack/skill/interact/retreat默认应传waitForPlayer:true及唯一requestId，等待玩家提交两个骰面；取消不耗行动。撤退须retreatCost:{type:supplies,item或position,quantity?,item?,reason}并事前公开，完整成功免额外代价、代价成功才支付；横扫用pattern:sweep、targets:[两个敌人id]、scopeReason，限近战attack；范围skill用pattern:area和二至三个targets，须有已确认的范围能力。共用一次2d6，difficulty省略默认为困难且不得低于困难；每目标减伤前总伤害×0.6并独立结算附着/减伤，不与target混传，不传damageScale或范围forceReaction。命中、装备、伤害与扣资源由引擎完成。返回publicSummary保留在工具结果与骰子卡片中，正文只叙述真实后果；玩家查数值时据实回答。',
  trpg_combat_advance: '完成本轮后推进持久化战斗；不接收 round/phases/enemiesAlive。不允许跳过尚未行动的单位。',
  trpg_item: '物品：list；use(actor,item,target?)；buy(type:料理/药剂/绷带/机关材料,id?)，1补给购买2份；transfer(item,quantity,recipient,reason,sourceId)将物品交给队外NPC并实际扣库存，支持场景外补记，不治疗、不造NPC角色卡，重试同requestId；grant(items[],sourceId,reason)；reward(sourceId,reason,kind?)；gather(id,name,sourceId)。奖励幂等、实际扣库存。',
  trpg_gear: '装备：catalog；equip(actor,item) 从真实库存穿戴；upgrade(actor,slot,material) 实际消耗材料与补给，刷新派生数值。',
  trpg_recover: '安全恢复：level=喘息/扎营/休整/神像；休整须 reason，神像须已激活 anchor。战斗中拒绝；短休仅由关场结算。',
  trpg_party: '队伍：status只读查询旅行者met/joined/present、在场常规成员以及当前场景的guest。guestJoin(npc,name,reason)在非战斗的已开启场景登记一位原作可玩角色，不要求playerConfirmed。npc读角色资料ID，name和reason只写玩家可知称呼、必要性与职责。提前分开用guestLeave(npc,reason)，关场自动移除。GM核对角色此刻实际在场、可出场及职责，临时登记不增加独立回合或数值加成；战斗名单只含玩家角色及已结识、玩家明确同意同行且当前在场的旅行者。traveler(action:meet/join/leave/return/dismiss,reason)记录实际结识、同意同行、暂离、归队、结束同行。join须playerConfirmed:true，已明确不见面时meet也须playerConfirmed:true；不得替玩家同意。新团默认未结识，不因单人模式自动入队。战斗中拒绝变更同行状态。support(actor,npc,name,reason)不要求信任/羁绊；有实际在场、愿意且能够协作的reason即可登记NPC支援；GM须确认NPC在当前场景且有明确协作依据。接口只检查发起者在当前场景，不自动校验NPC身份、在场或意愿；每场景仅登记一名一次性支援，不代表正式入队。assist(actor)只在当前行动者回合使用一次，提供+1处境修正；不产生独立攻击、治疗、护盾或控制。unlock(element,reason)按阶段且实际在场共鸣；元素切换用战斗switch动作。',
  trpg_relation: '四阶关系：get(actor,npc)；raise/betray/repair(actor,npc,sourceId,reason)。每事件至多升一阶，背叛暂停协作。',
  trpg_state: '世界状态：travelerIdentity只读查询身份与建卡待办；setTraveler(choice:空/荧/random,playerConfirmed:true)须在玩家建卡后、正式剧情前询问空或荧，明确回答后记录；random仅在玩家明确说无所谓/你定/跳过时调用，由引擎内部随机，不能先抽后问。原子写入world.travelerIdentity及known_facts，并立即照publicSummary明确告诉玩家。身份一旦确定不能换人、删除或重抽；不登记结识/同行，不泄露血亲。之后trpg_char finalize完成建档。旧档先travelerIdentity核对已知事实，不能擅自重新随机。honors(subject?)只读world.honors，旧档为空，不自动补记；awardHonor(subject:traveler或玩家id,station?,title,issuer,recognition:official/public,deed,channels:[1–4条公开传播渠道],evidence:[{factIndex,expectedText}])登记当前/先前国家实际获得的称号，先facts读取并传顶层expectedRevision；每角色每国家仅一条，不新增属性/关系/结识/同行，风花节不另授予。旅行者认可与自机称号可并存：subject=玩家id即可登记自机自己的持续称号，按真实贡献归属、不冒领不重复、重访沿用、跨国不清零。GM核对事迹与授予权限，不以入国自动封赏。nextStation及结章宣告漏记旅行者称号会提示chapter_honor_missing，保留旧档换站兼容。input必须用op指定操作，例如 {"op":"addThread","id":"lost_sister","text":"待调查的失踪线索","kind":"支线"}。get读取；facts只读返回当前有效known_facts及1-based factIndex，不写档。set(location?,safe?,day?,flagKey?,flagValue?,reason)，day是1–100000且不倒退的战役日期，仅登记已发生的时间流逝，不治疗/回能/发补给；休整用trpg_recover后核对日期，不重复加日。startAtStation(station,location?,reason,playerConfirmed:true)仅允许新档首场景/剧情进展前一次使用，按玩家明确选择改开局地区，旧章节保持未经历且不算完成。set拒绝未知字段。线程：addThread(id,text,kind,deadlineDay?,deadlineConsequence?) 的 kind 只能是主线或支线（省略默认支线）；threads 只读列出换站前待处理清单、各条后果与可选处置，不写档；classifyThread(id,kind,reason) 为旧档线程确认分类；closeThread(id,outcome,resolution?) 的 outcome=resolved实际完成或abandoned明确放弃，主线只能resolved；deferThread(id,reason) 仅支线可延期并随行保留。换站：nextStation(reason) 在主线未收束时拒绝、支线未处置时也拒绝，须先 threads 展示清单让玩家完成/放弃/延期。事实：addFact(text)新增当前有效事实；correctFact(factIndex,expectedText,replacement,reason)更正一条；retractFact(factIndex,expectedText,reason)撤回一条；retractFacts(items:[{factIndex,expectedText,reason},...])原子撤回多条。操作前先facts读取编号；每次写入都须把facts返回的revision传为顶层expectedRevision，并原样提交expectedText，避免过期编号误改；任一项过期则整批拒绝。纠错只改变最新有效事实，历史Journal事件保留供审计。anchor(id,name,kind)；teleport(from,to)。硬过夜时限须登记deadlineDay及后果，过期关闭须resolution说明实际后果或验货结果。字段直接放input内，不把addThread写作操作对象。不能改库存或战斗。失败不写档，先读取确认后再重试。',
  trpg_narrate: '将 text 叙事记入同槽位的事务事件，供恢复上下文。不要粘贴 GM 隐藏资料。日常结算后保持场景连续，等待自由输入；不例行追加存档播报或是否继续游玩，不把事务落盘当保存点/聊天备份。玩家明确要求保存/暂停/结束、询问状态或写档失败时才按事实说明。返回值可能带 warnings：traveler_met_unrecorded（正文已让旅行者/派蒙出场但未登记，按实际剧情决定是否 trpg_party meet）、chapter_completion_claim（正文宣告篇/章结束，须核对主线核心危机是否真的发生并落档）。',
  trpg_recap: '读当前状态、最近事件编号与日志完整性，limit=1–100。重启后同 mode/slot 继续，没有全局活动槽位。',
  trpg_lore: '仅检索人工审核的玩家可见索引：query, spoilerMax=公开/剧情。受时间线和解锁旗标限制；拒绝直接请求隐藏/机密/绝密和任意 file 路径；受限情报须按主线或高位讲述/遗迹碎片的真实来源呈现。未审核内容不返回原稿。GM角色扮演资料用trpg_char search/profile，不能把后台人物text当公开知识。',
  trpg_rules: '按需读取规则：input.scope=creation/checks/combat/equipment/recovery/version；省略或all读取全部。优先只查本次所需主题，避免重复全量读取。',
  trpg_roll: '通用 d6 掷骰：expr（如 2d6+1）、purpose。结果写入事件；战斗攻击须用战斗工具，不能用通用骰替代并自填档位。',
  trpg_check: '剧情检定：actor/attribute/tag?/purpose/difficulty?/risk?；可传consequences:string[]与clockAdvance，语义同trpg_scene check。三次仅软提示，不按骰点直接宣布整场目标完成；关场用goalAchieved单独结算。正式跑团默认 input.waitForPlayer=true，必须 requestId；宿主显示提交回答卡片，等待玩家选择掷骰或自填两个骰面，再按宣告时版本结算。取消/无效输入不耗检定次数，条件变化则拒绝，不由GM代填骰面。自动掷骰只用于明确约定或开发测试。返回publicSummary含实际骰面、修正与结果，留在卡片和工具结果中，正文只演出相应后果；战斗攻击仍用战斗工具，不用本工具绕过回合。',
  trpg_apply: '仅战斗外的明确 GM 裁定：actor，HP 用 damage(正数伤害)/heal(正数治疗) 或带符号的 hp（负=伤害，正=治疗），三者只能用一个，不要传绝对目标值；另有 energy?/addStatus?/removeStatus? 与 reason；解除重伤另需 treatment。返回 hpChange 与 publicSummary，真实 HP 前后值留在工具结果供查阅，正文描写相应伤势；玩家查询时照实回答。战斗后果不能用此绕过攻击流程。',
}

export function createTools(options) {
  const runtime = new Runtime(options)
  return TOOL_NAMES.map((name) => ({
    name, description: name === 'trpg_save'
      ? descriptions[name] + ' DSH 已绑定的回溯会话须始终使用宿主指定槽位。首次续玩或压缩后先 load，在 gmRecovery 内读取恢复后的指引。工具 branch 仅创建游戏槽；需要聊天分支时使用 DSH 界面。'
      : descriptions[name],
    parameters: {
      mode: { type: 'string', enum: ['solo', 'multi'], required: true, description: '战役模式，每次明确传入。' },
      slot: { type: 'string', required: true, description: '槽位，例如 first_test，仅字母数字下划线短横线。' },
      input: { type: 'json', required: true, description: '直接传JSON对象，如 {"text":"内容"}；不要把对象再编码为带转义引号的字符串。字段见工具描述。' },
      requestId: { type: 'string', description: '每个动作唯一编号；重试必须复用，防止重复扣血/扣资源。' },
      expectedRevision: { type: 'integer', description: '可选预期版本；过期时拒绝写入，先刷新。' },
      view: { type: 'string', enum: ['model', 'full'], description: '默认model返回本次结算与完整状态增量；full返回完整状态。上下文缺失先load恢复。' },
    },
    output: { schema: { type: 'json' }, render: (args, value) => [{ type: 'text', text: JSON.stringify(modelOutput(name, args, value)) }] },
    execute(args, exec) {
      if (args.view !== undefined && !['model', 'full'].includes(args.view)) throw new Error('view须为model或full')
      options.onToolCall?.(exec?.agent)
      args = { ...args, input: { ...normalizeToolInput(args.input) } }
      const restored = options.sessionBindings?.beforeTool(exec?.agent?.session, name, args)
      if (restored) {
        const result = runtime.execute({ ...args, tool: name })
        const context = { slot: args.slot, station: result.state.timeline.name }
        const gmRecovery = {
          core: readGuidance({ topic: 'core' }, context).sections,
          chapter: readGuidance({ topic: 'chapter' }, context).sections,
        }
        restored()
        return { ...result, gmRecovery }
      }
      if (name === 'trpg_combat_attack' && ((args.input.op !== undefined && args.input.op !== 'act') || ['enemy', 'advance', 'start'].includes(args.input.action))) return runtime.execute({ ...args, tool: name })
      if (name === 'trpg_char' && args.input.op === 'opening') args.input.profile ??= 'staged'
      const hasPlayerUI = typeof options.askPlayer === 'function'
      const sceneCheck = name === 'trpg_check' || (name === 'trpg_scene' && args.input.op === 'check')
      if (sceneCheck && (hasPlayerUI || args.input.waitForPlayer === true)) return playerCheck(runtime, args, exec, options.askPlayer, options)
      const combatAction = name === 'trpg_combat_attack' || (name === 'trpg_combat' && args.input.op === 'act')
      if (combatAction) {
        if (args.input.waitForPlayer === true) return playerCheck(runtime, args, exec, options.askPlayer, options, name)
        if (hasPlayerUI && ['attack', 'skill', 'interact', 'retreat'].includes(args.input.action ?? 'attack')) {
          const state = runtime.execute({ ...args, tool: 'trpg_state', input: { op: 'get' } }).state
          if (state.characters[args.input.actor]?.type === 'player') return playerCheck(runtime, args, exec, options.askPlayer, options, name)
        }
      }
      return runtime.execute({ ...args, tool: name })
    },
  }))
}
