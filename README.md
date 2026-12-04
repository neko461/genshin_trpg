# genshin_trpg · 0.2.1

在 DeepSeek Harness（DSH）中进行原神同人跑团：玩家用自然语言描述行动，AI 扮演 GM，规则引擎负责检定、战斗、物品和存档。默认采用“原作主线进程＋章节内部沙盒”，支持单人及本地多人角色结算。

**发布版本：`genshin_trpg@0.2.1`（2026-12-03）。** GitHub ZIP 与 npm 格式的 TGZ 由同一提交构建并核对内容指纹。源码和完整 ZIP 包含自定义元素战斗、地区可玩角色相遇与临时同行、回溯会话绑定和 Desktop 存档路由修复。对外版本以 `package.json.version` 为准，运行时标识为 `genshin_trpg@0.2.1`。

- [下载 0.2.1 完整发布包](https://github.com/neko461/genshin_trpg/releases/download/v0.2.1/genshin_trpg-0.2.1.zip)
- [当前版本与验收](#核对版本与升级) · [改动记录](docs/changelog/change-log-v0.02.md) · [文档总索引](docs/README.md)

## 0.2.1 新增与修复

- 战术分线、战斗中途援军与临时同伴数值卡，保留真实回合和资源结算。
- 场景目标、后果与危机钟解耦，三次检定调整为软提示。
- 修复 Desktop 跑团模式注册、骰子卡片播放及玩家投骰流程。
- 每轮沉浸呈现契约、跑团工具权限校验、提示词热更新与旧工具历史折叠。
- 更新角色、地区、敌怪和世界资料，角色正文按需读取。
- 测试边界与已知问题见[0.2.1 发布说明](docs/guides/release-0.2.1.md)。

## 当前功能与改进

- 无神之眼的自定义角色可经玩家确认使用一种战斗元素，按现有规则消耗能量、施加附着或触发反应。已确认的飞行等叙事能力可与战斗元素共存。

### 角色资料按需读取

- 8 个地区的角色资料使用 JSON，正文统一放在 `text` 字段。
- `trpg_char search` 按名称或别名搜索，`profile` 读取单个角色；不再需要把整份地区人物资料加入对话。
- JSON 为维护正本，构建时生成运行资料和 MD 兼容镜像；后台人物资料与玩家可见知识检索分开，保留阶段和剧透边界。

### 主持、主线与人物互动

- 默认分层开场，提供核心主持契约、当前地区章节和按阶段补读计划；可切换完整资料模式。
- 主线要求玩家亲历调查、冲突和危机解决，减少无关琐事与重复交接，同时保留调查深度和自然对话。
- 完善 GM 主动定稿、两项优势与一项局限标签、可选跨界角色能力压制、公开裁定与玩家行动边界。
- 拆分地区势力、人物和钩子，增加人物自然出场机会；旅行者可以实际协作，未同行也不从主线世界中消失。
- 普通 NPC 支援可按实际关系提供；临时同伴及高阶角色介入仍明确区分目标设计与已实现数值能力。

### 检定、战斗与成长

- 2d6 公开检定，玩家在 DSH 中提交骰面或确认掷骰，展示骰子动画、实际修正与公开结算。
- 支持负面标签，装备品质与特效解锁明确；成长需有实际来源并落入角色卡。
- 独行普通遭遇收紧为 2 点预算/2 个单位，旅行者实际参战时为 3 点/3 个单位；可单独挑战一名首领，不附带其他独立敌人。
- 修正敌方元素反应、伤害与撤退代价等结算；统一降低生之花、生命冠及相关两件套生命加值，减少说明与实际计算不一致。

### 保存、回溯与一致性

- DSH 界面支持主动保存、进度说明和读取为新分支；保留来源存档与后续历史。
- 加强事实纠正、任务线程分类、跨日场景检查、换站前未决事项处理和幂等结算。
- 旅行者的结识、入队和在场状态分别记录，缺席者不参与战斗、受击或现场恢复。

### 上下文与运行性能

- 常规工具返回本次结算、当前信息和精确状态变化，避免反复发送旧叙事及整份战斗历史；完整读档保留恢复数据。
- 规则按建卡、检定、战斗、装备和恢复主题查询，主持资料按阶段加载。
- 有界 Journal 缓存复用已校验数据，保留外部改写检查、事务锁和版本检查。
- 提供本地字符量对照和 DSH 实际模型用量统计；统计不保存聊天正文、工具参数或密钥。

2026-11-30 固定夹具中，分层开场从 78,023 降至 17,291 字符，长团一次叙事结算从 19,171 降至 2,167 字符。后续细则查询也会占用上下文，**字符降幅不等同于 token 或费用降幅**。

## 工作区入口

仓库根目录就是唯一现行工作区，不再另设版本号目录；插件实现保留在 `code/dsh-trpg`，npm包名为 `genshin_trpg`，版本只取自其 `package.json.version`。本机合并前的父目录旧工程完整保存在 `archive/legacy-parent-2026-12-01/`，不参与当前规则与默认启动。当前存档统一放在根目录 `save/`，同名旧档未覆盖现行进度。

## 安装与开始

需要 Node.js 22+。声明的宿主范围为 DSH `>=0.2.0-rc.2 <0.3.0`。本轮真实宿主验收为 `0.2.0-rc.2`，其他 0.2 预览版仍需各自验证。

### 从 npm 或 GitHub Release 安装

从 [npm 注册表](https://www.npmjs.com/package/genshin_trpg)安装当前公开版本：

```text
dsh plugin --profile web add genshin_trpg
```

要安装确切的 `0.2.1`，可下载本页 GitHub Release 的 TGZ，在插件管理器选择本地安装。若 npm 已列出这个版本，也可通过 CLI 指定版本：

```text
dsh plugin --profile web add genshin_trpg@0.2.1
```

仓库根目录的 `package.json` 供 DSH 市场扫描和 GitHub 源码安装，入口直接转到 `code/dsh-trpg`。正式 npm 发布仍使用该子目录生成并校验的 TGZ。安装后完整重载插件，避免旧宿主进程继续使用已缓存的实现。

### 插件市场收录

本项目授权 [DSH Plugin](https://dsh-plugin.org/) 收录本仓库，并在该站展示插件信息。

分类为娱乐与角色扮演。插件代码采用 MIT 许可，支持 DSH Web，Desktop 安装入口见下方说明。插件读写本机跑团存档，通过所选 DSH 模型主持。跑团地图可选加载第三方地图页面。

### 从源码安装

1. 下载并解压发布包，或克隆仓库：

   ```text
   git clone https://github.com/neko461/genshin_trpg.git
   cd genshin_trpg
   cd code/dsh-trpg
   npm install
   cd ../..
   dsh plugin --profile web add link:./code/dsh-trpg
   ```

2. 运行根目录 `launch-trpg.cmd`，按启动器打开的有效地址进入 DSH。默认使用 3081 端口；同一套 DSH 会话目录只运行一个宿主，不要用换端口绕过会话写锁。
3. 在 DSH 中选择你实际解压或克隆的工作区，新建聊天，要求 GM 先调用 `trpg_char opening`，明确 `mode=solo` 和独立 `slot`，通过对话建卡。正式游戏不调用固定 `demo`。
4. 已有存档先 `trpg_save load`，不要重建或覆盖原槽位。读取回溯点应保留原档并建立新分支。

DSH Desktop 可按宿主的本地插件安装方式链接 `code/dsh-trpg`。从旧 `dsh-trpg` 名称迁移时，参见[改名与挂载说明](docs/guides/plugin-name-migration.md)。源码目录名暂保留，避免旧启动路径失效；公开插件名称已统一。

## 核对版本与升级

- `package.json.version` 是唯一对外版本：npm、运行时、GitHub Release 标签、下载文件名均使用 `0.2.1`。旧文档的 v0.02 是历史系列称呼，不能代替实际安装版本。
- 规则版本 `0.02` 与存档格式 `0.01` 独立记录。修复程序不意味着必须升级存档格式。
- 保存/读取面板显示实际加载的插件版本、规则版本和内容指纹。也可只读调用 `trpg_save`，参数 `mode:"solo",slot:"version_check",input:{op:"version"}`，无需创建存档；`trpg_rules` 的 `scope:"version"` 返回相同信息。
- 新档记录创建包版本、规则版本及存档格式。旧档缺规则标记时明确提示兼容继续，保留原历史，不把旧档冒充新建档；未知格式或不匹配规则拒绝读写/回溯，需使用匹配版本或显式迁移。
- 正式 npm 和 ZIP 包均含 `code/dsh-trpg/RELEASE.json`（npm 包内在根目录）；启动时核对运行资料，混装或损坏会报错。内容指纹忽略 Windows/Unix 换行差异，逐文件精确字节以 ZIP 的 `MANIFEST.json` 为准。

维护发布时先完成验证、提交源码，再在插件目录运行 `npm run release:build`。脚本拒绝未提交的发布资料，从 Git 提交生成完整 ZIP、npm TGZ 和 `SHA256SUMS`，逐文件比较两端共用资料；将生成的同一 TGZ 发布到 npm，并把 TGZ、ZIP 和校验文件上传到同名版本的 GitHub Release。禁止以旧版本号替换新内容，历史附件保持不变。

## 验证与当前边界

- 当前源码自动回归 **258 项通过**。真实 DSH 插件管理器安装/启停、19工具、Native 输出与宿主重启恢复已通过，报告见[上下文验收矩阵](docs/design/model-context-and-guidance-protocol.md#6-可度量验收矩阵2026-11-30)。发布包含 `MANIFEST.json`，可逐文件核对 SHA-256。
- 模型主持质量、压缩后恢复、分层资料调用及真实 token 节省仍需持续实机验收；自动测试通过不代表所有剧情与长期平衡均已验收。
- 已有多人角色结算，不等于已经实现互联网房间。服务器、MySQL 和公共联机平台目前是[可选联机方案](docs/design/multiplayer-room-platform-plan.md)，**本地单人无需云服务器或云数据库**。
- `launch-first-test.cmd` 与 17891 页面是固定开发验证台，不是实时 AI 主持入口。

## 规则依据与历史发布包边界（2026-10-31）

- **当前规则以工作区现行文件为准**：`center_setting/` → `docs/rules/mainline-rules.md`+`timeline.md` → `docs/rules/finalized-stat-rules-v1.0.md`+`light_rule/enemy_setting.md` → `docs/gm/gm-handbook.md` → `code/dsh-trpg/prompt/` 运行副本 → 程序实现 → 实战记录 → 历史资料。详见 [规则权威顺序与现行/历史边界](docs/rules/rule-authority-and-scope.md)。
- **历史发布包**（`releases/`、`v0.01/releases/`）保持原貌，仅作追溯，不参与现行规则、不作为 GM 检索入口；旧包中“整场一次群攻”“首领按具名/普通分 110/65”等口径已过期。
- **现行规则**包括敌方群攻每轮至多一次、按旅行者实际参战情况确定单人首领 HP、按四个状态揭示隐藏身份，以及旅行者与自机各自的地区称号。详见[改动记录](docs/changelog/change-log-v0.02.md)。

## 开发与资料入口

在 `code/dsh-trpg` 中运行：

```text
npm test
npm run dsh:check
npm run dsh:host-check -- --dsh-root <已安装的DSH包目录> --spec genshin_trpg@0.2.1 --output <报告路径>
npm run doctor
npm run characters:build
npm run context:bench
npm run usage:report
```

- [主持手册](docs/gm/gm-handbook.md)、[主线规则](docs/rules/mainline-rules.md)、[数值定稿](docs/rules/finalized-stat-rules-v1.0.md)
- [角色 JSON 与查询](docs/design/character-json-lookup.md)、[模型上下文与恢复协议](docs/design/model-context-and-guidance-protocol.md)
- [玩家检定与动画](docs/guides/player-dice-and-animation-guide.md)、[同伴与高阶角色介入](docs/rules/companion-and-high-tier-combat-intervention.md)
- [第二轮验收清单](docs/tests/round-two-acceptance-checklist.md)、[历史修改记录](docs/changelog/change-log-v0.01.md)

实际存档位于 `save/slots`。用户资料、模型凭据、服务器连接清单、操作记忆与备份均保存在本机，排除在发布包与新的 Git 提交之外；开发者的本地记忆规则不会成为普通玩家的安装要求。

## 跑团模式与沉浸呈现

源码 bundle 已附带 `cordis.patch.yml` 预设（id=`trpg`）。安装或链接此版源码并重载后，在**新会话输入框上方的模式下拉**选择 **TRPG 跑团模式**；已有对话若不能换模式，可新建会话并读取原 slot，游戏进度无需删除。当前宿主无需另找“Agent 预设导入”页面。

此预设不加载文件、命令、联网及子代理工具插件；后端另对该预设拒绝非本插件工具调用。DSH 的沙盒 PTC 传输 `run_code` 保留，内层调用仍接受校验。普通开发模式不受该限制。首次开团由 `trpg_char opening` 读取主持与主线资料，续档先 load，避免每轮重复塞入完整资料。

游戏会话每轮通过 systemPrompt section 加入 `prompt/immersion-guard.md`，正文讲述场景与后果，真实数值在骰子卡片与工具结果中保留。玩家主动查询数值、建卡和规则答疑照常回答。文件修改可热更新；新增后端代码首次生效需重载插件。`order:0` 是宿主内的排列顺序，不是高于宿主政策的权限，也不能保证模型永不偏离。

当前 DSH 0.2.0-rc.2 没有可直接注册的助手 Markdown 文本转换接口；本版**没有静默正则删字**。它会误删剧情，并让玩家看到的文本与模型历史不一致。保留原文、原生骰子卡与审计结果，后续若宿主提供正式呈现接口，再做可撤回的展示折叠。
