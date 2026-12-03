当前工作区：仓库根目录；不再使用 `v0.01/` 作为现行工程入口。旧父工程完整归档于 `archive/legacy-parent-2026-12-01/`，历史日志中的旧路径保留作为追溯信息。

# 文档索引

现行规则、使用说明和测试资料按目录分类。为减少跨平台路径问题，活动源码与发布资料的目录及文件名统一使用英文 ASCII 名称；历史归档、备份和游戏存档保留原样。历史设计保留原稿，不取代现行主线、时间轴与数值定稿。日期操作日志已收进memory/logs，历史提到的旧路径可用下表查找。

## 常用入口

- [现行] [主持手册](gm/gm-handbook.md)：开场、文本质量、地理、难度、同行关系。
- [试行规范·待实机验证] [AI GM 主持运行与意识处理框架（新档测试稿）](gm/gm-operation-and-cognition-framework-test.md)：客观裁定、安全暂停、场景聚焦、记忆溯源与轻量备团；尚待新档实测。
- [现行] [主线规则](rules/mainline-rules.md)
- [现行] [敌种与主线首领](../light_rule/enemy_setting.md)：独立外观、七位主线首领、官方参考入口及简化结算边界。
- [现行] [数值定稿](rules/finalized-stat-rules-v1.0.md)
- [定稿·已接入] [场景引擎最终原稿](design/scene-engine-final-spec-2026-12-02.txt)：用户原文完整保留；场景核心原样实现，适配现有投骰、工具与存档。
- [现行] [时间轴](rules/timeline.md)
- [现行] [世界观与历史脉络](../world_setting/world_setting.md)：原生龙族、古文明遗迹、灾变后果与史料使用边界；三月及地脉详设另见对应专节。
- [现行] [同伴与高阶角色战斗介入机制](rules/companion-and-high-tier-combat-intervention.md)：普通临时同伴的能力生成，以及七神/顶级战力的有限介入；注明当前引擎边界。
- [历史变更记录] [当前修改记录-v0.02](changelog/change-log-v0.02.md)
- [历史变更记录] [主持规范补充-2026-10-18](changelog/gm-guidance-addendum-2026-10-18.md)：v0.02之后的历史修订；当前发布状态见根README。
- [历史变更记录] [历史修改记录-v0.01](changelog/change-log-v0.01.md)
- [验收清单·不代表通过] [第二轮验收清单](tests/round-two-acceptance-checklist.md)
- [设计稿·未实现] [多人联机平台与房间同步方案](design/multiplayer-room-platform-plan.md)：网页/PWA玩家端、统一房间状态、GM接入、断线恢复与共同存档；建议稿，尚未实现。

## 分类与原文件去向

### 地区资料

每个旧地区文件仍可作为概览入口；详细资料按同名代号拆分：

| 地区 | 概览 | 势力 | 人物 | 钩子 |
|---|---|---|---|---|
| 蒙德 | [现行] [mengde.md](../character_setting/mengde.md) | [现行] [势力](../character_setting/factions/mengde.md) | [现行] [人物](../character_setting/characters/mengde.md) | [现行] [钩子](../character_setting/hooks/mengde.md) |
| 璃月 | [现行] [liyue.md](../character_setting/liyue.md) | [现行] [势力](../character_setting/factions/liyue.md) | [现行] [人物](../character_setting/characters/liyue.md) | [现行] [钩子](../character_setting/hooks/liyue.md) |
| 稻妻 | [现行] [daoqi.md](../character_setting/daoqi.md) | [现行] [势力](../character_setting/factions/daoqi.md) | [现行] [人物](../character_setting/characters/daoqi.md) | [现行] [钩子](../character_setting/hooks/daoqi.md) |
| 须弥 | [现行] [xumi.md](../character_setting/xumi.md) | [现行] [势力](../character_setting/factions/xumi.md) | [现行] [人物](../character_setting/characters/xumi.md) | [现行] [钩子](../character_setting/hooks/xumi.md) |
| 枫丹 | [现行] [fengdan.md](../character_setting/fengdan.md) | [现行] [势力](../character_setting/factions/fengdan.md) | [现行] [人物](../character_setting/characters/fengdan.md) | [现行] [钩子](../character_setting/hooks/fengdan.md) |
| 纳塔 | [现行] [nata.md](../character_setting/nata.md) | [现行] [势力](../character_setting/factions/nata.md) | [现行] [人物](../character_setting/characters/nata.md) | [现行] [钩子](../character_setting/hooks/nata.md) |
| 挪德卡莱 | [现行] [nuodekalai.md](../character_setting/nuodekalai.md) | [现行] [势力](../character_setting/factions/nuodekalai.md) | [现行] [人物](../character_setting/characters/nuodekalai.md) | [现行] [钩子](../character_setting/hooks/nuodekalai.md) |
| 至冬 | [现行] [zhidong.md](../character_setting/zhidong.md) | [现行] [势力](../character_setting/factions/zhidong.md) | [现行] [人物](../character_setting/characters/zhidong.md) | [现行] [钩子](../character_setting/hooks/zhidong.md) |

### 规则

- [现行] [规则权威顺序与现行/历史边界](rules/rule-authority-and-scope.md)：当前版本、资料分类、冲突处理顺序、历史发布包与 GM 检索入口（2026-10-31）。
- [现行] [情报分级与身份揭示执行规则](rules/information-gates-and-reveal.md)：五级剧透分类（公开/剧情/隐藏/机密/绝密）与独立的四种揭示状态与温迪阶段规则（2026-10-31）。
- [现行] [mainline-rules.md](rules/mainline-rules.md)
- [现行] [finalized-stat-rules-v1.0.md](rules/finalized-stat-rules-v1.0.md)
- [现行] [timeline.md](rules/timeline.md)
- [现行] [companion-and-high-tier-combat-intervention.md](rules/companion-and-high-tier-combat-intervention.md)
- [现行] [format-standard.md](rules/format-standard.md)

### 使用

- [历史发布说明] [release-notes-v0.02.md](guides/release-notes-v0.02.md)
- [历史发布说明] [release-notes-v0.01.md](guides/release-notes-v0.01.md)
- [现行] [player-dice-and-animation-guide.md](guides/player-dice-and-animation-guide.md)

### 测试

- [验收清单·不代表通过] [叙事质量回归检查](tests/narrative-quality-regression-check.md)
- [历史测试快照] [v0.02 实机回归记录-2026-10-18](tests/live-regression-v0.02-2026-10-18.md)
- [历史测试快照] [combat-test-new-save-2026-10-17.md](tests/combat-test-new-save-2026-10-17.md)
- [历史测试快照] [non-mondstadt-start-test-2026-10-17.md](tests/non-mondstadt-start-test-2026-10-17.md)
- [历史测试快照] [mondstadt-stormterror-live-test-2026-10-17.md](tests/mondstadt-stormterror-live-test-2026-10-17.md)
- [验收清单·不代表通过] [round-one-test-guide.md](tests/round-one-test-guide.md)
- [历史测试快照] [acceptance-test-v0.01.md](tests/acceptance-test-v0.01.md)
- [验收清单·不代表通过] [round-two-acceptance-checklist.md](tests/round-two-acceptance-checklist.md)
- [历史测试快照] [dsh-live-playtest-report-2026-10-16.md](tests/dsh-live-playtest-report-2026-10-16.md)
- [历史测试快照] [no-traveler-mainline-test-2026-10-16.md](tests/no-traveler-mainline-test-2026-10-16.md)
- [历史测试快照] [long-conversation-resume-test-2026-10-16.md](tests/long-conversation-resume-test-2026-10-16.md)
- [历史测试快照] [mainline-sandbox-long-run-test-2026-10-16.md](tests/mainline-sandbox-long-run-test-2026-10-16.md)

### 审查

- [审查记录·非规则] [regional-hook-usability-review-2026-10-24.md](reviews/regional-hook-usability-review-2026-10-24.md)
- [审查记录·非规则] [architecture-feasibility-review-2026-10-15.md](reviews/architecture-feasibility-review-2026-10-15.md)
- [审查记录·非规则] [setting-consistency-review.md](reviews/setting-consistency-review.md)
- [审查记录·非规则] [ancient-names-review-and-open-items.md](reviews/ancient-names-review-and-open-items.md)
- [审查记录·非规则] [class-a-contradiction-decisions.md](reviews/class-a-contradiction-decisions.md)
- [审查记录·非规则] [mechanics-revision-notes-2026-10-15.md](reviews/mechanics-revision-notes-2026-10-15.md)

### 历史设计

- [历史设计·已被现行专项规则取代] [stat-system-design.md](design-history/stat-system-design.md)
- [历史设计·已被现行专项规则取代] [stat-rework-v0.2-scale-up.md](design-history/stat-rework-v0.2-scale-up.md)
- [历史设计·已被现行专项规则取代] [damage-resolution-v0.4-scaling-and-recovery.md](design-history/damage-resolution-v0.4-scaling-and-recovery.md)
- [历史设计·已被现行专项规则取代] [multiplayer-design-v0.3-dual-turns.md](design-history/multiplayer-design-v0.3-dual-turns.md)
- [历史设计·已被现行专项规则取代] [aoe-and-single-target-damage-v0.5.md](design-history/aoe-and-single-target-damage-v0.5.md)
- [历史设计·已被现行专项规则取代] [weapons-and-artifacts-system-design.md](design-history/weapons-and-artifacts-system-design.md)
- [历史设计·已被现行专项规则取代] [mainline-structure-v0.01.md](design-history/mainline-structure-v0.01.md)
- [历史设计·已被现行专项规则取代] [ruling-v1.2-timeline-and-ancient-names.md](design-history/ruling-v1.2-timeline-and-ancient-names.md)
- [历史设计·已被现行专项规则取代] [ruling-v1.3-ancient-names-and-six-heroes.md](design-history/ruling-v1.3-ancient-names-and-six-heroes.md)
- [历史设计·已被现行专项规则取代] [ruling-v1.4-closure.md](design-history/ruling-v1.4-closure.md)
- [历史设计·已被现行专项规则取代] [ruling-v1.5-frostmoon-children-and-windblume.md](design-history/ruling-v1.5-frostmoon-children-and-windblume.md)

### 记录

- [历史变更记录] [change-log-v0.02.md](changelog/change-log-v0.02.md)
- [历史变更记录] [change-log-v0.01.md](changelog/change-log-v0.01.md)

### 合并到主持手册

- 开场与主持规范.md → [现行] [对应章节](gm/gm-handbook.md#opening)
- 文本质量规范.md → [现行] [对应章节](gm/gm-handbook.md#text)
- 地理与地图规范.md → [现行] [对应章节](gm/gm-handbook.md#geography)
- 难度与处境裁定规范.md → [现行] [对应章节](gm/gm-handbook.md#difficulty)
- 旅行者同行与关系规范.md → [现行] [对应章节](gm/gm-handbook.md#traveler)

原center_setting、character_setting、world_setting、light_rule目录保留，分别承载核心设定、角色与地区资料、世界物品及轻量规则。`character_setting/` 下的八个地区概览文件保留为兼容入口；地区势力、地区人物与跑团钩子分别归入 `factions/`、`characters/`、`hooks/`，三者按同名地区文件对应。地区钩子依“本章主线 → 可选地区事件 → 人物关联种子”分级，具体组织/人物资料按需查阅，不将候选钩子视为待办清单。插件prompt为发布副本，不另算一份规则权威。预览图片在assets目录。

### 代码与上下文优化

- [现行] [代码规范](design/code-standards.md)：engine/lib/server 分层、提示词数据源与热更新、ASCII 标识与幂等、弹卡交互与测试约定（2026-12-01）。
- [审查记录·非规则] [代码结构与Token开销审查（2026-10-28）](reviews/code-structure-and-token-audit-2026-10-28.md)

- [实现协议·以代码核对] [模型上下文、主持资料分层与存档缓存协议](design/model-context-and-guidance-protocol.md)

### 角色资料JSON

- [实现协议·以代码核对] [角色正文text与搜索读取接口](design/character-json-lookup.md)
- 人物JSON正本位于character_setting/characters，MD为构建生成的兼容镜像；更新JSON后在插件目录运行npm run characters:build同步发布数据。

### 插件名称

- [现行] [genshin_trpg改名与安装迁移](guides/plugin-name-migration.md)

## 文档状态与事实标记（2026-10-30）
规则与主持文件为现行规范；设计稿的未实现部分不作为已支持功能；tests 中的报告仅证明当时所列检查，清单不表示全部通过；design-history、旧审查和 changelog 为追溯资料。发布包是发布时快照。
事实条目采用独立维度：[已裁定]/[来源已核]/[用户草稿]/[待核] 表示依据；[GM隐藏]表示知情限制；[阶段锁定]须附具体生效事件。这些标签可以并用，不因资料已核就认定本档事件已发生。旧条目没有标签时保持原文可信度，不批量升级为已核。
本轮执行口径见数值定稿第十四节。历史测试数字按记录日期理解，不汇总为当前通过数。
**历史发布包（2026-10-31 标记）**：`releases/`、`v0.01/releases/` 是发布时快照，保持原貌、不参与现行规则；旧包中“整场至多一次群攻”口径已过期；“具名110/普通65”仅确认是DSH误读，未定位为旧包原文。当前规则、GM 检索入口与冲突顺序见[现行] [规则权威顺序与现行/历史边界](rules/rule-authority-and-scope.md)。
- [现行] [历史人物与任务NPC](../world_setting/historical-and-quest-npcs.md)：已迁出可邀约人物库，原id保留供追溯，不可邀约参战。
- [审查记录·非规则] [W7全角色扮演与来源核对](reviews/w7-character-portrayal-coverage-2026-10-30.md)：140条角色记录的理想、反应、边界、示例覆盖与依据限制。

- [现行] [跨地区字段权威与来源](../character_setting/identity-index.json)：稳定身份、阶段状态、在地信息及知情范围分别处理。
- [当前审查·非规则] [本轮缺口验收](reviews/rule-boundary-gap-followup-2026-10-30.md)：B5/B6/B8/W4/W8/W9与guidance分段结果。

- [当前版本] [0.2.1 发布说明](guides/release-0.2.1.md)：变更、安装与验收边界。
