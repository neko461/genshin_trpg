# 代码规范（2026-12-01）

适用范围：`code/dsh-trpg` 下的 engine、lib、server、scripts 与测试。规则与设定的维护流程见 `docs/rules/rule-authority-and-scope.md`。

## 一、分层与依赖

- `engine/` 只放纯规则与状态：不读宿主上下文、不依赖 DSH SDK、不做网络 IO；输入输出用普通对象，错误用 `throw new Error(可读中文)`。
- `lib/` 是宿主适配层：注册工具、会话绑定、用户问答、存档路由。宿主能力一律可缺省（`ctx.xxx?`），缺失时给出中文错误并说明本次操作未执行。
- `server/`、`web/`、`bin/`、`scripts/` 只做本地服务与运维，不复写 `engine/` 的规则判断。
- 新文件按英文 kebab-case 命名；中文正文不受影响。历史归档、存档与备份保留原路径。

## 二、提示词即数据源

- 运行时只读 `prompt/gm-system.md`、`prompt/gm-core.md`、`prompt/mainline-rules.md` 与 `data/guidance-manifest.json`，统一由 `engine/prompt-source.js` 列出清单。
- 提示词文件按标题分区，`data/guidance-manifest.json` 登记固定 ID 与标题；增删或改名顶层标题必须同步 manifest，并跑 `guidance-loading` 测试。
- 提示词不写死路径读取：需要正文时由 `engine/guidance.js` 或开场返回；运行上下文没有提供的资料，主持保留不确定性。
- 提示词热更新：`lib/index.js` 监视 `PROMPT_SOURCES`，内容变化后下一个回合的会话提示会带上"先重读 opening/guidance core"的提示；章节映射每次都重新读取。新增提示词源只改 `PROMPT_SOURCES` 一处。

## 三、标识与幂等

- 存档、槽位、请求编号只用 `[a-zA-Z0-9_-]`，长度 1–48；界面展示用中文，保存用 ASCII。
- 写动作带唯一 `requestId`；同编号重试按 replay 处理，不重复扣资源。`expectedRevision` 用于阻止陈旧写入。
- 缺省或非法 `requestId` 由 `lib/player-check.js` 的 `normalizeRequestId` 生成合法编号，弹卡入口不因编号缺省而中断；显式合法编号保持原样。
- 奖励用唯一 `sourceId` 去重；事实、线程、称号各走各自接口，不用叙述替代落档。

## 四、用户交互

- 玩家掷骰走原生回答卡片：`trpg_check` / 战斗工具传 `waitForPlayer:true` 与 `requestId`；等待与取消不消耗资源，骰面由玩家提交。
- 宿主没有回答入口或用户问答服务时，立即报错并说明本次未掷骰或未执行，不伪造结果。
- 聊天分支、保存点与游戏状态分别验收；前端按钮只做界面反馈，不写入正文。

## 五、文件与写入

- 写档以 `journal.jsonl` 为事实源，`state.json` 是可丢弃投影；日志追加写入，不整文件重写。
- 修改共享代码前按项目约定创建编辑标记；脚本化改动先备份，改完回读验证。
- 测试用 `node --test`（逐文件可跑，沙箱内 `npm test` 可能 `spawn EPERM`）；断言覆盖标识规范化、提示词分区、热更新与存档幂等。
- 提交前跑 `doctor` 与相关测试；不能把"静态文件一致"当成"运行已验证"。

## 六、日志与记忆

- 操作日志按日期追加到 `memory/logs/YYYY-MM-DD.md`；长期结论收进 `MEMORY.md`，细节放 `memory/project-notes.md`。
- 记录结论前置、原因、反例与验证方式；不写密钥、临时路径与搜索原文。
