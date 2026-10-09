# SmartCampus 项目初始化审查

日期：2026-10-09（Asia/Hong_Kong）。审查范围：现有原型、课程 brief、正式副本与协作设施；不修改业务功能。

## 结论与位置
已定位并验证现有原型，是可运行的 buildless 高保真 Mock 交互网站，具备三个业务域与七条路由，不是生产校园平台。

- 用户提供位置：.../referenced-chatgpt-conversation-this-is-an/work，含五个 smartcampus-*.tar.gz。逐包列举得到 8–13 个 dist 文件，未解压覆盖。
- 实际源码与 Git：C:/Users/77259/Documents/Codex/2026-10-09/referenced-chatgpt-conversation-this-is-an/sites/smartcampus-phase1。
- 正式副本：C:/Users/77259/Documents/SmartCampus；通过独立 clone 保留历史，不共享硬链接，不改变原原型。
- 原仓库 main，HEAD 7ee5eb952949c314fc5e58662d25f859d2ce20b5，工作区干净，无 Git 远程；共 11 次提交、9 个设计标签。标签保留便于复查。
- Github：用户授权建立正式远程。初始化上传与服务端检查结果记录在本文件后续“远程验收”部分。

## 目录、依赖与启动
项目包括 dist/、tests/、docs/、docs/design/、README.md、AGENTS.md、THIRD_PARTY.md、package.json、server.mjs、Start-SmartCampus.cmd。现有全部文档保留；权威来源映射见 Project-Index.md。

原生 HTML/CSS/JS ES Modules，GSAP 3.13.0 本地 vendored；package.json 无前端依赖、无锁文件、无构建命令。dist 为直接维护源码，不是可丢弃构建目录。Node.js 22+ 本地静态服务，默认 127.0.0.1:4173；本次审查在独立 4183 端口运行。

## 已实现与范围
| 能力 | 实现证据 | 本次验证层级 |
|---|---|---|
| 首页有限意图入口、澄清与范围提示 | dist/intent.js:4，app.js:232 | 相关自动测试通过；浏览器查询待办显示两项 |
| 学习任务筛选、详情、完成／恢复 | app.js:133、284、361 | 组件／状态测试通过；浏览器任务详情打开关闭正常，未改用户任务记录 |
| 课程状态、成绩、预设建议与阈值提醒 | model.js:9、53；app.js:126、288 | 风险规则测试通过；学习页渲染验证 |
| 寝室报修整理、编辑确认、失败／重复拦截 | intent.js:4；app.js:141、147、405 | 提取与状态机测试通过；报修页渲染验证，完整表单旅程未重跑 |
| 工单人工处理与备注历史 | model.js:66；app.js:172、292 | 合法／非法状态转换自动测试通过；Staff 工单页渲染验证 |
| 三类材料申请、必填预审、人工批准／退回补充 | model.js:4、73；app.js:151、156、292、405 | 预审不审批及重提状态测试通过；行政与 Staff 申请页渲染验证 |
| 我的事务搜索、筛选、详情、状态历史 | app.js:164、168、292 | 源码确认及页面渲染；搜索全场景未重跑 |
| 本地持久化、旧存储迁移、同源窗口同步 | model.js:33、50；app.js:471 | 持久化／迁移测试通过；多窗口同步本次未独立重跑 |
| 首页 B、像素树苗、学习设计迁移、减少动态策略 | design/、components.js、homepage-motion.js | 组件／策略测试通过；历史视觉记录保留，本次未做全套截图对比 |

未实现且现有 README 明确排除：真实 LLM／学校 AI 服务、认证授权、业务后端／数据库、学校接口、真实材料签发下载、自动派单、跨设备同步。它们是当前原型边界，不能未经批准全部加入 MVP。

无法确认：正式批准 MVP、课程 AI 算法认可边界、团队成员、完整版 rubric／AI 使用政策、真正部署环境与当前网络可达性、完整无障碍／跨浏览器／性能合规。本次不改 Sites 身份或访问可见性，不宣称 GitHub 上传是上线。

## 本次验证与历史区别
- 执行环境 Node v24.19.0；六个业务 JS 模块 node --check 均成功。
- node --test tests/*.test.mjs：38 tests，38 pass，0 fail／skip／cancel。四个测试文件覆盖领域、有限意图、共享组件、首页固定 B 和动效策略。
- 启动 node server.mjs，PORT=4183，浏览器成功加载首页。查询“我还有什么作业没交？”显示 Assignment 3 与 Lab Report 2；任务详情明确只模拟完成，不上传真实作业。
- 浏览器检查 home、learning、repair、admin、progress、staff-repair、staff-admin 七路由渲染；捕获的 warn/error 列表为空。没有通过渲染检查推断完整端到端通过。
- docs/Verification.md 的 26 测试与 design/STAGE1_REPORT.md 的 36 测试是历史结果，本次实测 38。不覆盖旧记录，也不把旧截图与用户操作当成本次重新验证。
- 本次没有构建步骤、依赖安装、代码重构、业务改动、真实数据接入或自主审批。当前 GitHub CI 与 Agent 自动加载结果必须单独核验。

## 风险与建议
| 优先级／ID | 技术或产品风险 | 证据与建议 |
|---|---|---|
| 紧迫 R01 | proposal 2026-10-13 截止，未发现草稿 | brief p2；先确认范围、成员及两页内容，不能只完善 UI |
| 高 R02 | 至少两 AI 模块的创新合规未证实 | brief p2 对比正则路由／阈值／必填检查；确认算法、数据、评估与课程认可，不将 AI 标签视为达标 |
| 高 R03 | 4–6 人成员责任与六模块计划缺失 | brief p2；四个 Agent 是开发辅助角色，不是课程成员 |
| 高 R04 | 模拟角色切换和 localStorage 不提供生产身份／数据隔离 | model.js／app.js；保持演示声明，真实接入前重新审查，不断言必须立即建后端 |
| 中 R05 | 日期与临期是固定 Mock，界面文字提到 48 小时规则 | model.js:17、53；记录演示局限，是否实时化待批准 |
| 中 R06 | 自动测试偏领域／字符串输出，完整浏览器与无障碍覆盖不足 | tests/；安排独立 QA 核验三旅程、移动端和失败恢复 |
| 中 R07 | 历史文档计数／A-B 说明与当前行为存在版本差异 | PAGE_INVENTORY 保留 A/B 历史字样，当前首页仅 B；以最新 HOME_REFINEMENT／AGENTS／当前提交为准，后续维护者核对 |
| 中 R08 | 专业配置和分支流程不等于系统隔离／GitHub 强制保护 | 记录角色加载和保护真实返回，不宣称“已启用”未经验证的能力 |

未发现课程要求所有示例功能都实现、必须用数据库或必须真实 LLM；不扩大这些要求。发现具体产品／代码缺陷时先列待批准任务。

## 负责人待决事项与下一步
1. 确认现有六模块映射、正式 MVP、4–6 名人类成员与责任分配。
2. 确认两个 AI 模块与创新评估方案；如需核对课程认可，负责人向课程方确认。
3. 核对 Moodle proposal 时间、Week 12 展示日期、最终截止时区、完整 rubric 与 AI 使用规则。
4. 决定 proposal、系统分析文档、独立 QA 与设计迁移的优先级；本报告建议课程交付优先。
5. 审阅 Tasks.md 中具体计划，批准后才开展业务开发。

## 远程验收（2026-10-09）
- GitHub 已登录并通过 API 核验 AningYo；用户明确授权创建与上传。正式地址：https://github.com/AningYo/SmartCampus，私有，默认 main。
- 原型的 11 个提交与 9 个设计标签全部保留上传。初始化管理提交 ca0d1a2ebefc4cb76e4e79306f829fe8cdd59309 同步到 main 与 develop；两分支已建立远程跟踪。
- 初始化只变更管理文件：原 AGENTS.md 增补阶段与职责说明；新增文档、课程来源、4 个 Agent、忽略规则、PR 模板及检查工作流。git diff 7ee5eb9 HEAD -- dist tests server.mjs package.json README.md 无差异；原型目录依旧 main 干净。
- 工作流 Prototype checks 已被 GitHub 识别为 active，Actions 权限 enabled=true；分别配置 Node 22 与 24 的已有语法／测试检查，并支持手动运行。对 512f5cc 的手动验证成功，两个矩阵任务均通过：[运行证据](https://github.com/AningYo/SmartCampus/actions/runs/37902455058)。该结果对应具体 CI 提交；之后仅更新报告，不冒充同一运行验证了后续文档提交。
- 尝试 main 分支保护 API 返回 HTTP 403：需要 GitHub Pro 或将仓库公开。保持私有、不购买套餐；main/develop 当前 protected=false。PR 与独立 QA 是协作规则，尚未服务端强制。后续功能禁止据此直接推 main。
- 4 个实际角色文件已复制并使用 Python tomllib 校验必需字段／名称；未启动角色加载验证，不宣称自动角色配置已启用。
- 课程原 PDF 完整保存，SHA256：dddf554d3740a89180eb43f70e0f37d9acfc05f8196d17c2eb011f29e615eec5。
- 对原 11 次历史的全部文件进行了高置信度凭据特征扫描，匹配数 0；这不是全面安全审计。现有 .openai 配置为 project_id/static，未改变 Sites 标识和可见性。
