# genshin_trpg · 0.2.1

原神同人跑团插件版本 0.2.1（唯一对外版本取自 package.json.version）。固定试玩页面与 DSH AI GM 插件共用持久化运行时。

## 安装到 DSH

插件与npm包名为 `genshin_trpg`。0.2.1 当前先使用 GitHub Release 的本地 TGZ 安装；npm 注册表仍为0.2.0，以下命令待0.2.1注册表发布后使用： `dsh plugin --profile web add genshin_trpg@0.2.1`。按宿主提示重载插件或重启。开发者也可从完整工作区根目录运行 `dsh plugin --profile web add link:./code/dsh-trpg` 使用源码链接。

需要 Node.js 22 或更新版本。声明 DSH >=0.2.0-rc.2 且 <0.3.0，通过 optional peer `@deepseek-ai/dsh-tools` 接入宿主，避免独立安装额外宿主副本；开发测试用0.2.0-rc.2。真实管理器安装/启停和Native输出已在0.2.0-rc.2通过，其他预览版不冒充逐版本已测。

安装包仅包含运行时代码、主持提示、审核后的世界资料和文档；存档、用户数据、配置密钥及本地依赖不会打包。第一次开团前请阅读下面的 DSH 适配与存储说明，并在宿主里创建新的独立存档槽。

## 首轮试玩

在工作区根目录双击“launch-first-test.cmd”；也可以在插件目录运行 npm start。只需 Node.js 22+，本地试玩无需 npm install 或模型密钥。默认地址 http://127.0.0.1:17891。

先读工作区 docs/tests/round-one-test-guide.md。页面提供蒙德“遗失的货箱”固定短场景、建卡、剧情检定、真实战斗、物品、强化、恢复、读档与反馈导出。页面的“主动保存”会记录完整回溯点；“读取回溯点”将其复制为新的测试档分支，保留来源档及其后续记录。它没有连接模型，台词为预设文本。

## 验证

独立主线路径：正式new档默认未结识旅行者，可直接经骑士团、居民和现场证据参与风龙调查。trpg_party status读取met/joined/present；traveler操作依次按实际事件meet、join（玩家同意后playerConfirmed:true）、leave、return、dismiss。未入队或不在场的旅行者不参与协助、战斗、受击、物品或现场恢复。demo预设同行；旧档有旅行者且无明确不见面标记时兼容同行，不自动重写历史。独行遭遇保留单体伤害，不再折扣；无队友时最多2点预算和2个独立敌人，旅行者实际参战时普通遭遇最多3点和3个独立敌人，可单独对抗一名首领。独行首领HP65/18/20等数值与预算详见工作区 docs/rules/finalized-stat-rules-v1.0.md；新限制待实机验收。

- npm test：使用 scripts/test.mjs 收集测试，兼容 Windows，不依赖 shell 通配符。
- 0.2.1源码完整回归309项，299通过、10项旧文案断言失败；正式发布前同时检查 doctor、19 工具注册、ZIP/npm 共用文件及内容指纹。
- test/consistency.test.js 覆盖：长日志复用已校验前缀与前缀被改写时的强制重验、场景跨日漂移提示（含旧档只读推导）、敌方元素攻击的反应与附着消耗、叙事已写旅行者出场但未登记时的提示、有未收束事项时禁止换站、篇章结束宣告时核对主线核心危机。
- test/apply-hp.test.js 覆盖：`trpg_apply` 的 damage/heal/带符号 hp 语义、混用与绝对目标值误用的拒绝、超出缺口治疗被拒、伤害跨实例保留与等价写法重放。
- npm run doctor：检查环境、三种建卡方案、事务建档、判定、关场与回放。
- 所有测试使用独立临时目录，启动服务本身不会创建战役。

## DSH 适配

lib/index.js 从宿主导入 @deepseek-ai/dsh-tools，注册 lib/tools.js 的 19 个工具。保留 cordis 挂载声明。使用系统提示词 prompt/gm-system.md。宿主版本和插件接口可能演进，兼容范围与实测版本分别记录；遇到工具注册错误时先核对宿主范围，再运行 `npm run dsh:check`。

每次工具调用必须传 mode、slot、input，建议带唯一 requestId；写操作可带 expectedRevision 防止旧页面覆盖新状态。不同会话不共享全局活动槽位。

例：trpg_save 的参数对象为 {"mode":"solo","slot":"first_test","input":{"op":"demo"},"requestId":"first-create"}。

战斗动作传 actor/target id 与 action，不能再传目标 HP、武器数值、档位或轮次。trpg_combat 的 start/act/enemy/advance 均更新同一个持久化状态；trpg_combat_attack 和 trpg_combat_advance 为相同流程的便捷入口。trpg_damage 的旧手工伤害旁路已移除。

高级调用可以使用 bin/trpg.mjs --request request.json（UTF-8 JSON 请求文件），与页面和插件相同接口。工具操作字段见 lib/tools.js 描述和根目录指南。

## 存储

save/slots/<solo或multi>/<slot>/journal.jsonl 为事实源，state.json 为可重建投影。每笔事件保存骰面、参数、结果、完整 after 状态与校验链；采用排他事务锁、来源去重、请求幂等与版本校验。日志损坏停止读写，不静默跳行。已有槽位拒绝覆盖，旧原型档不自动迁移。

手动回溯点保存在 save/checkpoints/<mode>/<slot>/，包含该时刻的状态与已校验事件前缀。读取回溯点会新建指定槽位，复制事件前缀并写入分支标记事件；不会截断原槽位日志。若目标槽位已存在或回溯点校验失败，操作会拒绝。

DSH 会话顶部提供“主动保存”和“读取存档”按钮。它们使用既有的单人/多人存档槽，不另建“战役存档”体系。保存面板记录进度名称、说明、当前 DSH 会话 ID 与最后一条已落盘消息序号；读取面板展示存档进度后，要求玩家勾选确认，再复制为新游戏槽位并保留来源档，同时通过 DSH 会话 API 从保存位置创建并自动打开聊天分支。新建的保存点可同时恢复游戏与聊天上下文；此前没有聊天位置元数据的旧保存点仍只恢复游戏状态。若 DSH 创建聊天分支失败，界面会明确显示游戏分支已成功、聊天分支失败，不会回滚或覆盖原档。若接口提示找不到存档路由，请重载插件并刷新页面。对话中的 `trpg_save` checkpoint/checkpoints/branch 仍可用于游戏状态回溯，但这些工具调用本身不附加 DSH 消息位置。

## 目录

- engine/runtime.js：统一操作路由；campaign.js：基础状态与判定。
- engine/battle.js：动作、敌人回合、元素反应、机制与状态周期。
- engine/inventory.js、stats.js：真实库存、装备强化、派生值与旅行者。
- engine/journal.js：事务日志；store.js 仅重导出新入口。
- engine/lore.js、data/lore.json：人工审核的玩家资料子集，未知内容默认不返回。
- lib/tools.js：无宿主依赖的工具描述与调用；lib/index.js：DSH 薄适配。
- server/、web/：仅本机的首测入口，无第三方运行依赖。
- test/：纯函数、运行时和真实 HTTP 回归；scripts/：自检与测试。

## 当前限制

页面仅覆盖固定单人短场景。多人、关系、支援、共鸣和高级物品通过统一工具调用；无完整表单。NPC 一次性支援面向所有已在剧情中出现、并与玩家达到信任/羁绊的角色，每场景一名、战斗中一次 +1；当前不支持 NPC 独立回合、HP/重伤或高阶角色剧情技能，规则设计见 docs/rules/companion-and-high-tier-combat-intervention.md。专长仅记录描述。敌方元素攻击与玩家侧使用同一条元素反应链（反应、消耗附着、冻结/减伤/持续伤害/结晶护盾），未命中不触发也不消耗附着。lore 使用审核子集，不扫描隐藏原稿。完整自由叙事需要模型宿主，真实 DSH 集成待你所在环境验收。

`trpg_recap` 与 `trpg_save load` 会返回 `warnings`：场景开局日与当前战役日不一致时给出 `scene_day_drift`，提示按事实关场并重述当前日目标。旧档缺 `scene.openDay` 时从日志中该场景的 open 事件只读推导，不写回存档。`sceneOpenDay` 同步返回推导结果（无法确证时为 null）。

`trpg_narrate` 在本段叙事提到旅行者或派蒙、而 `party.traveler.met` 仍为 false 时返回 `traveler_met_unrecorded`，提示按实际剧情决定是否调用 `trpg_party` 登记；只是听说、远处看到或转述则保持未结识。两种提示都只报告状态矛盾，不擅自改档。

世界事实更正使用 `trpg_state {op:"facts"}` 只读查询当前有效事实及编号，再调用 `correctFact` 替换、`retractFact` 撤回单条，或 `retractFacts` 原子撤回多条。每次写入都须附带查询结果的顶层 `expectedRevision` 与原样 `expectedText`；状态过期或任何批次条目不匹配时整笔拒绝。操作只更新最新存档的有效事实列表，历史 Journal 仍保留原始事件和更正事件供审计，旧快照不会被静默改写。

## 线索分类与换站

线索分 `kind=主线/支线`（`addThread` 省略默认支线，并记 `originStation`）。换站前先调 `trpg_state {op:"threads"}`（只读，不写档）取得 `threadList` / `blocking` / `undecided` / `deferred` 与可直接转述的 `summary`，把清单和后果交给玩家决定：

- 主线只能实际完成（`closeThread outcome:"resolved"`）；未收束即阻止换站，不可放弃或延期绕过。
- 支线三选一：完成 `resolved`、放弃 `abandoned`（须写清说明与后续影响）、延期 `deferThread`（随行保留并继续出现在后续清单）。
- 旧档无线程 `kind` 时只读推断并标注"旧档推断"，用 `classifyThread` 确认；不回写存档、不自动关闭既有线索。

`nextStation` 在主线未收束或支线未处置时拒绝，并提示先展示清单。

新团默认采用“原作主线进程＋章节内部沙盒”，从蒙德按章推进。玩家可自由输入章节内行动，不受按钮菜单限制。若玩家明确要求从其他地区开局或跨越多章，GM须先说明会跳过的地区章节与危机仍未解决，确认玩家要保持主线向体验还是改为自由游历；不得忽视其要求直接写成蒙德开场。确认具体起点后，`trpg_save {op:"new",startStation:"挪德卡莱"}` 可用于新档，`startLocation` 可补充地点；已创建但尚未开始场景或写入剧情进展的新档，可由玩家确认后调用 `trpg_state {op:"startAtStation",station:"挪德卡莱",reason:"玩家明确选择挪德卡莱开局",playerConfirmed:true}` 一次性调整。更早章节只记为未经历，不得标为完成；进入场景后不可用此操作改写战役进程。此功能负责记录明确选择的起点，不代表默认支持大世界随机漫游。

环境变量：TRPG_ROOT 覆盖工作区根，TRPG_PORT 覆盖本地端口。版本说明在docs/使用，测试指南在docs/测试；完整索引见工作区docs/README.md。

## 本地链接插件的 DSH 依赖检查

使用 link: 挂载前，在本插件目录执行 npm install --ignore-scripts，再执行 npm run dsh:check。ESM 从链接的真实源码目录解析依赖；仅把插件加入 profile 不会为源码目录安装 peerDependencies。排障时请使用与当前宿主相匹配的 @deepseek-ai/dsh-tools。该检查使用真实 defineTool 注册全部 19 个工具，并验证只读调用，不创建战役。

输出的 value schema 不能包含 required；required 仅用于参数声明。纯运行时测试通过不能替代此宿主接口检查。

## 实测缺口修复（2026-10-17）

trpg_item transfer将物品转交给队外叙事NPC，按quantity扣共享库存，记录recipient/reason/sourceId；同requestId幂等，同sourceId不能再次扣除，不治疗。publicSummary由真实结算字段生成，GM须简短写入正文。新战斗需预先声明retreatCost，低档成功才实际支付补给/物品或记录具体位置损失。addThread可登记deadlineDay/deadlineConsequence；逾期提示，closeThread须resolution。时限并不自动识别自然语言，位置后果仍须GM落实。

规则查询支持 `trpg_rules input:{scope:"creation"}`，另有 checks/combat/equipment/recovery。省略 scope 或 all 保留完整返回。工具输出采用紧凑 JSON，仍保留骰子、公开结算与完整状态字段。无同伴独行仍可单独挑战一名首领（不可附带其他敌人），普通遭遇仍限2点/2单位。

## 模型上下文与资料加载（2026-10-28）

DSH新团opening默认分层：返回核心主持契约、当前地区与guidancePlan。按阶段读取细则，已在上下文中的相同资料可沿用；input.profile=full可读取原完整两份提示词。guidance新增core/creation/chapter/writing-full/geography/difficulty/companions/catalog；mainline现在包含节奏与调查完整要求。chapter可传station，省略时按本槽当前站点；sectionId使用catalog中的固定ID。旧槽位特例只对对应档案生效。

常规工具正文包含本次结算、current及精确delta，标记stateComplete=false。角色、世界和库存变化保留在delta；缺少baseRevision基线、上下文压缩后不确定时先trpg_save load完整恢复。load/status/export、state get、recap和幂等重放保留完整状态，顶层view=full可要求任意工具返回完整原值。骰卡继续读取顶层check/damage/hp，玩家剧情篇幅仍按原规范。

每个Runtime复用有界Journal缓存，默认8实例及16MiB原日志字节；目录安全检查、外部改写校验、事务锁及版本校验继续执行。

可运行以下本地诊断：

- npm run context:bench：临时夹具比较完整输出与模型正文字符量，自动清理，不访问真实存档或模型。
- npm run usage:report：查看DSH实际报告的输入、输出与缓存计数。调用过跑团工具后的会话usage记录在工作区save/telemetry/dsh-usage.jsonl，未报告字段保留null；TRPG_USAGE_LOG=0可关闭。统计不保存对话/工具参数，不代表所有请求，也不把字符量转换成账单金额。

完整接口与恢复约定见工作区docs/design/model-context-and-guidance-protocol.md。代码更新需要宿主重载后进入运行实例；已有会话压缩后先完整load恢复。

角色资料：trpg_char search(query,region?,limit?)搜索候选；profile(query或id)按需读取一个角色的text，默认按存档阶段筛选，未建档为蒙德。仅供GM后台扮演，禁止级正文不返回，玩家知识仍用trpg_lore。人物登场/交谈前按需检索，已有相同上下文可沿用。开发工作区的character_setting/characters/*.json为正本；npm run characters:build生成data/characters及MD兼容镜像。安装包已含运行资料，无需访问工作区原稿。

## 现行规则与身份边界

本包运行提示词及 data 为工作区现行正本的构建副本，不能以版本号相同推定内容已同步。工作区 releases/ 与 archive/ 只供历史追溯，不作 GM 规则检索入口。按主题读取 trpg_rules 与人物 profile；暂时控制不会永久撤销群攻资格，身份秘密按条目条件与知情对象限制。工作区文件修改后需重载宿主才能验收；本文不表示 npm 发布包已经更新。

## 版本识别与发布

对外包/产品版本统一为0.2.1，由package.json.version提供；release.productVersion保留为同值兼容字段。规则版本0.02和存档格式0.01独立记录兼容协议，不是第二套产品号。trpg_save的version操作及trpg_rules的scope:version均可在未建档时查询实际加载版本和内容指纹，保存面板也会显示。load返回当前release与存档compatibility，state.version仅表示历史创建版本。

旧档未记录规则版本时继续兼容并明确提示，不重写历史。未知格式或不匹配规则禁止读写及回溯，须使用匹配版本或显式迁移。正式包包含RELEASE.json，启动核对运行资料；指纹忽略换行差异。完整源码提交后运行npm run release:build，从同一Git提交生成ZIP、npm TGZ、SHA256SUMS；发布生成的同一TGZ，不直接发布工作目录。npm包不包含完整工作区和测试用例，doctor与dsh:check仍可执行；完整测试在GitHub ZIP或源码中运行。

## 可重复的真实宿主验收

运行 npm run dsh:host-check -- --dsh-root <已安装的@deepseek-ai/dsh包目录> --spec genshin_trpg@0.2.1 --output <JSON路径>。脚本在独立临时DSH_HOME/TRPG_ROOT中通过真实PluginManager安装、启停、执行19工具、比较Native content/value、重建35笔delta及重启读档；不使用玩家配置/存档，不调用模型或demo。npm run dsh:check仍只是适配层检查，不能替代这个入口；也不能将本地报告当成外部商店已重新给出L5。

Web/Desktop管理器可以按npm精确包名安装。本仓库根是资料工作区，清单在code/dsh-trpg，不能把GitHub根目录误当插件包。标准安装以npm包为入口；源码安装使用已列出的link子目录。

上下文门槛：分层开场字符数≤完整开场50%、固定35段后常规叙事≤完整状态1/3、delta与load和重启恢复差异为0。提供者token A/B、PTC外层及真实模型叙事另行验收，字符下降不能推导费用下降。

## 跑团模式与沉浸呈现

源码 bundle 已附带 `cordis.patch.yml` 预设（id=`trpg`）。安装或链接此版源码并重载后，在**新会话输入框上方的模式下拉**选择 **TRPG 跑团模式**；已有对话若不能换模式，可新建会话并读取原 slot，游戏进度无需删除。当前宿主无需另找“Agent 预设导入”页面。

此预设不加载文件、命令、联网及子代理工具插件；后端另对该预设拒绝非本插件工具调用。DSH 的沙盒 PTC 传输 `run_code` 保留，内层调用仍接受校验。普通开发模式不受该限制。首次开团由 `trpg_char opening` 读取主持与主线资料，续档先 load，避免每轮重复塞入完整资料。

游戏会话每轮通过 systemPrompt section 加入 `prompt/immersion-guard.md`，正文讲述场景与后果，真实数值在骰子卡片与工具结果中保留。玩家主动查询数值、建卡和规则答疑照常回答。文件修改可热更新；新增后端代码首次生效需重载插件。`order:0` 是宿主内的排列顺序，不是高于宿主政策的权限，也不能保证模型永不偏离。

当前 DSH 0.2.0-rc.2 没有可直接注册的助手 Markdown 文本转换接口；本版**没有静默正则删字**。它会误删剧情，并让玩家看到的文本与模型历史不一致。保留原文、原生骰子卡与审计结果，后续若宿主提供正式呈现接口，再做可撤回的展示折叠。
