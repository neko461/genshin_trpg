# 规则权威顺序与现行/历史边界（2026-10-31）

本文件回答三类问题：**哪份资料是现行的、冲突时听谁的、GM 应该从哪里检索。** 它本身不新增玩法数值；数值与主线细则仍以被引用文件为准。

## 一、当前运行版本

- 工作区插件源码：`code/dsh-trpg`，`package.json` name=`genshin_trpg`、version=`0.2.0`；规则版本 `0.02`、存档格式 `0.01`；实际身份可用 `trpg_save version` 查询。
- `0.2.0` 已于 2026-12-01 发布到 npm 与 GitHub Release；工作区源码与发布包为同一内容，发布包只是快照。
- 因此“当前规则”= 本工作区现行文档与本目录代码；`releases/` 与归档内同名文件只是发布时快照，不作为规则检索源。

## 二、资料分类与权威顺序

先确认资料是否现行，再按问题所属领域选择权威正本；以下是职责划分，不是跨领域的高低排名。不得按文件修改时间裁定规则：格式整理、生成镜像和日志追加都会改变日期。

| 领域 | 现行正本与职责 |
|---|---|
| 核心约束 | center_setting/center_setting.md：世界基本约束、剧透分类及明确的规则优先约定 |
| 年代与进入状态 | docs/rules/timeline.md：以用户确定的现行时间轴为标准，不用角色概述覆盖事件前后状态 |
| 主线与认可 | docs/rules/mainline-rules.md：章节推进、职责、认可与传播 |
| 数值与战斗 | docs/rules/finalized-stat-rules-v1.0.md：数值和行动规则；light_rule/enemy_setting.md 与 enemies.json：敌种及模板，服从数值专项约束 |
| 世界与人物 | world_setting/、character_setting/：身份、关系、知情内容与剧情条件；characters/*.json 为角色正文正本，人物 MD 为生成镜像。并非所有世界观 MD 都由 JSON 生成 |
| 主持执行 | docs/gm/gm-handbook.md：如何呈现和执行上述规则，不另造数值或身份解锁条件 |

同一领域内，明确适用且已经定稿的专项条款/例外优先于一般概述；版本替代必须有明确的生效说明，不能仅凭日期。用户已确认的裁定应同步到对应正本并保留依据。两份现行正本仍有实质矛盾、且无法用范围或阶段解释时，登记具体冲突并请求裁定，仅暂停依赖该裁定的行动。

- 运行提示词及包内 data 是副本，须同步正本；程序说明当前行为，但不自动等于正确规则。实现冲突须修复并验证，不能虚报工具结果。
- 实战日志和测试报告只证明当时的事件或验证范围，不自动覆盖规则；历史记录更正用追加勘误。当前存档已发生的事件也不能因规则整理而被悄悄重写。
- 目标设计、未定稿建议、历史发布包和归档不作为现行规则。审查报告可提供核对依据，但不能把报告中的推断直接升格为规则；目录名本身也不能决定某条裁定是否已生效。

说明：`docs/README.md` 是文档入口；`MEMORY.md` 是长期记忆与运行状态索引，不是规则正本。

## 三、历史发布包的处理

- `releases/` 保持**原样不动**，不通过修改旧包让历史版本看起来与现行一致。
- 历史包内已知过期口径（已定位的例子：旧 gm-system 写“整场至多一次群攻”）一律以现行规则为准。
- 交付/排查时：**不要**把历史包当规则检索源，也不要让 GM 的 guidance、trpg_rules、lore 指向该目录。
- 发布新版本时新增快照，不覆盖旧包。

## 四、GM 检索入口（现行）

| 需要什么 | 入口 |
|---|---|
| 核心设定、剧透闸门 | `center_setting/center_setting.md` |
| 主线/章节/称号 | `docs/rules/mainline-rules.md`（运行时用 `trpg_char` guidance：mainline/chapter） |
| 判定、战斗、数值、首领 | `docs/rules/finalized-stat-rules-v1.0.md`；运行时 `trpg_rules` scope=checks/combat |
| 敌种数值、机制模板 | `light_rule/enemy_setting.md`；运行时 `trpg_combat` search/profile/roster |
| 主持执行口径 | `docs/gm/gm-handbook.md`；运行时 `trpg_char` guidance |
| 世界观 / 历史 / 人物与任务NPC | `world_setting/`；历史人物与任务NPC见 `world_setting/historical-and-quest-npcs.md`。属维护资料，运行时不自动加载；进入剧情前须有 guidance 或人物 profile 依据，不得声称已核对文件全文 |
| 专题子节（深渊/禁忌知识、地脉、历史素材、纳塔、月之权能、水仙十字、实机相遇） | `trpg_char` guidance：topic=`abyss`/`leyline`/`history`/`natlan`/`moon`/`narzissenkreuz`/`encounters`，或 `sectionId`（如 `mainline.continuity.abyss`） |
| 恢复与重伤 | `trpg_rules` scope=recovery（含 seriousInjury 工具口径） |
| 人物扮演资料 | `trpg_char search/profile`（读 `character_setting/characters/*.json`） |
| 玩家可见情报 | `trpg_lore`（只含人工审核公开/剧情子集） |
| 保存点/回溯 | 玩家明确要求时用 `trpg_save checkpoint/branch` |

## 五、修改与验证要求

- 规则改动须同步：对应领域正本 → 运行副本 → 工具说明/程序（如涉及）→ 回归测试。
- 文档只改现行文件；历史文件不改写，需要更正时追加勘误并注明日期。
- 静态文字一致不等于运行验证；能自动验证的（判定、战斗、称号、读取限制）须有测试，叙事口径只能人工复核并如实标注。

首领 65/110 只由本场战斗名单是否含旅行者决定（独行 65、旅行者实际参战 110），不按具名/普通区分；权威定义见 `light_rule/enemy_setting.md` 独行修订与《数值定稿》8.2.1。此前“具名110/普通65”的分类不成立。

宿主加载验收：重载前核对插件解析路径应指向本工作区code/dsh-trpg。同为0.0.2不能证明内容相同。重载后实调guidance topic:catalog应含实机相遇的固定ID mainline.chapters.playable-encounter，trpg_rules scope:recovery应含seriousInjury。缺少时先核实进程和安装路径。
