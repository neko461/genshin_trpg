# 模型上下文、资料加载与存档缓存协议

状态：引擎协议自动回归已通过。2026-11-30 在真实 DSH 0.2.0-rc.2 的隔离 Web profile 中，通过管理器安装/启停、Native 工具输出、增量重建和宿主重启恢复。真实模型叙事、PTC 外层结果和提供者 token 对照仍待验收；不将宿主冒烟冒充整体验收。

2026-11-25 新增 DSH 回溯绑定。界面从有聊天位置的保存点恢复时，由服务端分叉聊天，并在打开前把新会话绑定到新游戏槽。绑定保存在与存档事件分开的 `save/session-bindings/`。工具按 DSH 提供的当前会话身份核对模式与槽位。第一次使用、宿主重启，或检测到 DSH 的 `compaction/summary`、`compaction/prune` 后，先调用已绑定槽的 `trpg_save load`。响应同时带完整状态和内部 `gmRecovery`（核心和当前章节）。恢复前，工具拒绝继续执行。仅恢复游戏状态的旧保存点、历史未绑定聊天及独立运行时仍可显式选槽。

## 1. 工具原值与模型正文

Runtime、HTTP接口和Journal继续提供完整公开状态。DSH原始工具value保留完整状态；其output.render给常规模型上下文提供较短JSON。这里约束的是工具资料长度，玩家看到的剧情仍遵守原来的叙事篇幅要求。

常规成功写操作返回：

- 原动作结果：check、damage、hp、publicSummary、warnings、实际消耗等保持原意；不由摘要重算骰点或伤害。
- delta：对上一次公开状态的精确变化。
- current：当前地区、地点、日期、补给、角色伤势/能量、队伍在场状态、场景和战斗行动信息。
- view=trpg-model-v1、stateComplete=false：明确这是部分当前视图。
- recovery：基线缺失、压缩后不确定或版本不连续时先完整load。

旧notes、battle.history、重复的roundEvents不再整批重复进入current；本次新增或更改的内容仍完整进入delta。角色属性、标签、能力批准、装备、库存、关系、世界事实、线程、场景检定与资源变化同样由delta保留；没有按字数截断重要事实。

new初始状态、load/status/export、state get和recap仍给完整状态。重试返回replayed时也发送最新完整状态，同时保留原动作的结算和originalRevision。取消、无效输入和失败操作不伪造增量。

顶层参数view=full可要求完整原值，例如：

```json
{"mode":"solo","slot":"my_game","view":"full","input":{"op":"load"}}
```

view不进入动作指纹，不会因切换展示形式而重复扣费或改骰。完整原值与render视图属于同一次工具结果。DSH骰子界面继续解析顶层check、damage、hp，不依赖旧历史数组来生成本次骰卡。

当前默认原生工具调用受益；若宿主使用PTC把原始value交给外层代码，代码仍能获取完整状态，最终进入模型的内容还取决于宿主如何选取外层结果。不能把两份表示的物理大小直接相加当作模型token。

## 2. 精确状态增量

engine/state-delta.js定义trpg-state-delta-v1：

```json
{
  "format":"trpg-state-delta-v1",
  "baseRevision":8,
  "revision":9,
  "operations":[
    {"op":"set","path":["revision"],"value":9},
    {"op":"set","path":["characters","pc","state","hp"],"value":110},
    {"op":"splice","path":["notes"],"index":0,"deleteCount":1,"items":[]},
    {"op":"splice","path":["notes"],"index":29,"deleteCount":0,"items":["新增的公开叙事。"]}
  ]
}
```

path是对象键数组；set赋值、remove删除字段、splice更改数组。只有before.revision等于baseRevision才能应用；应用后必须得到目标revision。JSON中不存在的undefined不是协议字段。最近30条notes的滑动窗口以删除旧项、追加新项表示，不重发余下29条。完整战斗历史仍能由连续增量重建。

增量从publicState生成，不包含内部settings、sources或事件输入。它不写回Journal；持久化格式、校验链和完整after快照保持原结构。恢复与幂等结算始终以Journal为事实源。

## 3. 主持资料分层

DSH插件的opening默认profile=staged，返回：

- prompt/gm-core.md：开场/建卡、玩家自主权、客观裁定、世界因果、剧情纵深、自然语言、公开骰点、资源与恢复契约。
- gmMainline：当前地区的章节行；蒙德附带完整关键进程和不依赖旅行者入队的路径，不携带后续国家表格。
- creation：现有建卡引导。
- guidancePlan：进入哪些环节前补读哪个主题、规则查询范围和恢复方法。已经读过且仍在上下文中的相同规则可沿用。

直接调用Runtime的opening默认仍为full，保留原接口兼容性；DSH用户可显式profile=full。两份完整原文依然在包内，主线规则与工作区权威正本继续逐字一致。

trpg_char guidance的主题：

| topic | 内容/时机 |
|---|---|
| core | 短核心契约，压缩后恢复基本主持方式 |
| mainline | 完整战役方向、节奏、调查纵深、任务自由度和成长要求 |
| chapter | 当前地区；有存档时默认按timeline，未建档须传station |
| mondstadt | 保留原来的蒙德关键进程短入口 |
| creation | 零基础与主动定稿细则 |
| writing | 保留原关键对话自检入口 |
| writing-full | 完整文本质量细则 |
| geography | 地图与空间连续性 |
| difficulty | 检定、难度和对抗边界 |
| companions | 同行关系与人物温度 |
| continuity | 时间、事实和交接一致性 |
| catalog | 固定章节ID和主题目录；用sectionId补读完整章节 |
| legacy | 仅adventure_01的既有特例，不自动传播到新档 |

data/guidance-manifest.json固定章节ID、源文件和标题。所有源字符均属于分区，测试逐字重组两份原文，防止删段。新增、改名或调整顶层标题时需同步manifest；不能静默错配章节。主题查询剔除其他槽位特例，不读取别的真实槽位。

trpg_rules已拆至engine/rule-reference.js，仅构造选中的建卡/检定/战斗/装备/恢复主题，省略scope仍兼容原完整内容。

## 4. Runtime缓存生命周期

每个Runtime持有LRU Journal池，默认最多8个实例，已校验原日志字节合计最多16MiB；执行结束时淘汰超限实例。这里的字节预算计原日志缓存，不等于精确JavaScript堆内存上限。实例大小为0可禁用，clearJournalCache可主动释放。

复用实例仍在每次操作检查目录不能是符号链接/联接；文件签名包括大小、mtime、ctime、inode和设备号。文件未变才复用解析结果；追加时逐字节核对既有前缀再校验新尾部；同长改写、截断、替换会触发重新检查。坏行、坏校验或被改写的旧前缀仍拒绝读写。

缓存没有替代跨进程事务锁、expectedRevision和请求幂等。子进程竞争提交测试保证只有一次成立。只读资料查询不会创建存档。缓存主要减少本地IO与反复解析，不计作模型token节省。

## 5. 实际模型用量与对照

插件按本地SDK公开的agent/assistant-stream事件读取usage数字。会话调用过跑团工具后，其后续usage可记录到save/telemetry/dsh-usage.jsonl；重载前、首次工具调用之前、未提供usage或未触发可用事件的请求不在统计内。

记录仅有时间、哈希会话标识、inputTokens/outputTokens/cacheReadTokens/cacheWriteTokens/totalTokens。inputTokens按本地SDK定义为未缓存输入，缓存读写单列；未报告的可选字段为null，不能解释成0。相同请求帧去重，日志2MiB轮转并保留上一份；写入失败不阻断游戏。TRPG_USAGE_LOG=0可关闭。

在插件目录运行npm run usage:report查看当前日志汇总。calls表示记录到usage的次数，不保证涵盖所有请求。npm run context:bench可在自动清理的临时夹具上比较工具字符量，它不请求模型、也不冒充实际token计费。当前没有真人会话的前后对照，仍须重载宿主后在同一情境验收叙事质量、默认骰子动画和实际token。

### 专题子节读取与标题维护

现支持 abyss/leyline/history/natlan/moon/narzissenkreuz/encounters 专题，catalog返回稳定sectionId及parent。实机相遇条款随chapter返回，也可单读 encounters。父分区仍逐字覆盖源文档，子节是父内容的读取视图，不重复拼入全文。gm顶层#、mainline的##增删改名或重排必须同步manifest。已注册###变更同步子节定义并运行guidance-loading测试。完整验收项见round-two-acceptance-checklist。

## 6. 可度量验收矩阵（2026-11-30）

版本以 package.json.version 为唯一对外来源。规则版本与存档格式只表示兼容协议。验证报告必须记录 hostVersion、packageVersion、contentHash、transport、是否请求模型；本次未请求模型，providerTokens=null。外部目录的 L4/L5 等级由其维护者定义和采集，本项目不代替其授予等级。

| 编号 | 测法与通过门槛 | 当前证据/状态 |
|---|---|---|
| I01 管理器入口 | 真实 PluginManager.inspect 接受目标（npm清单须bundle:true；本地TGZ预检可未知），installBundle解包后验证bundle并返回applied；列表启用、版本正确且无 not-bundle | 0.0.3 正式 npm 包与 0.2.0 源码均通过；宿主0.2.0-rc.2 |
| I02 生命周期 | 19个工具实际注册；停用后工具消失，启用后恢复；不操作真实游玩档 | 0.2.0 源码通过 |
| C01 分层预算 | 相同起点 full/staged 的宿主 Native content 字符数之比≤50% | 17,291/78,023=22.16%，通过；不是token比例 |
| C02 长团预算 | 35段固定叙事后，常规模型输出字符数≤完整原值的1/3；本次增量不重复首段旧叙事 | 独立基准2,167/19,171=11.30%；真实宿主短新段夹具3.84%，分别通过，两个夹具不混算 |
| C03 恢复一致性 | 逐笔应用35段delta，全部与value.state深相等；完整load和宿主重启后load与重建结果完全一致 | 源码自动检查与真实宿主通过，差异数0 |
| C04 规则补读 | 人物/调查/战斗/恢复前按guidancePlan补读；同一有效规则可复用；压缩后先load及core/chapter，不错用旧槽 | 绑定/压缩自动回归已覆盖；真实模型行为及真实compaction回合待验收 |
| T01 提供者用量 | 按下述成对实验记录每轮真实usage及P50/P95，不以JSON长度换算token | 待验收，数值null |
| T02 PTC外层 | 实际run_code消费原始value后，记录它最终返回给模型的content；同事实、资源、骰点和恢复信息不丢失 | 待验收；不能拿Native结果代替 |
| N01 叙事与UI | 固定玩家自然输入下，保留调查答案、玩家选择、NPC行动和公开结算；截图核对骰卡及保存面板 | 真实模型与Desktop可视UI待验收 |

复现不读取玩家profile、聊天和模型凭据：

- 在插件目录执行 npm run context:bench -- --output <报告JSON路径>。不请求模型；预算或重建断言不满足即非零退出。
- 执行 npm run dsh:host-check -- --dsh-root <已安装的@deepseek-ai/dsh包目录> --spec <npm精确版本或本地TGZ> --expect-version <精确版本> --output <报告JSON路径>。它在OS临时目录新建独立DSH_HOME/TRPG_ROOT，关闭浏览器自动打开和遥测，用真实宿主管理器安装及启停，不调用demo，不请求模型，结束移除自身临时目录。输出42次工具调用的字符/字节计数和null token，记录宿主重启结果。
- 来源报告见 docs/tests/host-acceptance-v0.2.0.json 和 context-budget-v0.2.0.json。源码链接验证与正式TGZ验证应分别保留，发布前再对实际TGZ运行一次。

### 提供者用量A/B实验（尚未执行，不代表性能承诺）

1. 固定宿主、插件指纹、模型/提供者、规则、开局快照、玩家输入脚本与输出上限。A使用full开场及完整工具视图；B使用staged及model视图。各跑3组成对的新会话，每组至少10轮，涵盖建卡、调查、战斗、结算、一次明确恢复；不要在正常玩家对白中夹带检查指令。
2. 冷缓存和热缓存分别成组，不混算。逐轮登记provider usage的inputTokens/outputTokens/cacheReadTokens/cacheWriteTokens及模型调用数，注明提供者输入计数是否含缓存；不能将不明口径直接相加。未报告字段为null。会话总usage不是某个工具结果的token数；只有提供者分项计数或该模型的可验证分词器才能给工具结果填写token范围。
3. 汇总每组及总体的P50/P95、最小/最大值，并同时保留每轮字符/字节长度。拟定优化门槛：同一缓存组输入token中位数至少下降20%，P95不增加超过10%；若未达到则优化效果不通过，不调整阈值追认。本门槛是验收目标，当前无实际结果。
4. 每对用例核对角色属性/标签、HP/能量/库存、同行状态、事实/线程、骰点结果与最终revision；差异数必须0。叙事必须回答相同关键问题、保留选择和NPC实际行动；不得靠缩短成敷衍短句换取token达标。
5. Native与PTC分别记录；PTC必须观察外层run_code实际返回的模型可见content，不能把原始value和render的长度相加。任何缺少usage、模型信息或最终外层结果的组标为未验收，不填0或凭估计宣布节省。
