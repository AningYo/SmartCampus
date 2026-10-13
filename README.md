# SmartCampus · Calm, Alive & Playful
意图驱动的智能校园服务平台 · Phase 1 高保真交互原型

## LEARN-QUIZ-UX-01（当前独立工程交付，待 PO 验收）

最新源码087c778：学习、校园服务目录、我的事务及个人资料采用首页同款浅绿色渐变与不同大颗粒像素纹理；新增固定课程合成答题练习、材料选择引导、像素插画、玻璃待处理事务及低强调刷新图标。已修复测验管理模板语法导致全站不能加载的问题，并增加所有浏览器JS模块的语法加载检查。

以已提交依赖731bfd97为基准，新增三题型课堂测验、教学管理员版本发布/关闭、服务器首次开始/有效截止/草稿、一次核对提交、客观评分和人工复核公布；首页与完整测验页共享本人attempt。我的事务按预约、报修、材料、学习分区，原操作和权限保持。沿用本地GSAP的作用域动画清理，保留首页B、原13PNG和已有业务。正式main未更新；下文旧阶段标签为历史。

统一预览 `http://127.0.0.1:4238/#home`，关闭动效加 `?motion=off`。PO冻结6873356功能范围后，完整Python696/696通过；最新独立QA重点范围PASS、无开放P1/P2，独立JS362/362、测验Python30/30、13PNG哈希及三次种子重放数据保护通过。六修改页375/800/1280及两个管理页加载、键盘读取刷新已实际核验；此次只归档文档，不改功能。明确开考后进入独立考试页；课表分七日、当前日框选，预约共用星期及场地图标；资料学生卡与首页业务卡已按专门设计师复核调整。参考评分预览使用免费固定回放，供应商调用0；在线AI评分未验证，HOME-FIRST-02旧在线语义仍未达标，未运行CI/未推送或合并。整轮范围见 [提交准备](docs/handoffs/LEARN-QUIZ-UX-01-SUBMISSION.md)；最新实际操作/审阅/复用/未运行项见 [冻结独立QA](docs/reviews/2026-10-13/QA-LEARN-QUIZ-UX-01-FROZEN.md)，数据兼容、启动和回退见 [本批交付](docs/handoffs/LEARN-QUIZ-UX-01.md)。

## M05 + M06 + 受限统一入口（当前批次，待 PO 整体验收）

基准 main `9bb65415acda234e35039dca582f6f35992bd318`。正式校园服务支持在读证明/成绩单/学籍证明：在线匹配或直接选择→编辑核对→字段预审→明确申请→Staff 备注批准/退回→学生原申请修改重提→只读结果及历史。不签发真实学校证明、不判断学校资格。首页 B 布局保留，学习/事务摘要读取本人真实 API；五类需求只查询/导航/明确预填，多意图先选择，不自动写入。下文旧任务阶段标签为历史记录，以本节及本批任务卡为准。

新增 API：POST `/api/administration/matches`、`/precheck`、`/applications`、`/applications/{id}/resubmissions`、`/applications/{id}/reviews`；GET `/api/administration/applications`、`/applications/{id}`；POST `/api/unify/matches`、GET `/api/unify/summary`。匹配 `{text,request_version}` 最多500字，返回可空字段/候选/缺失/不确定/状态，Pydantic 与白名单校验，不写业务。创建 `{material,language,purpose,request_id}`；语言中文/英文，用途2–100字。重提另带原 `expected_version,expected_status:"returned"`；审核带 `expected_version,expected_status:"review",status,note`，备注1–500字。仅 `review→approved/returned`、`returned→review`，批准只读。Auth/CSRF、UTC/北京时间、事务历史、同 key 同内容重放、重复未结束申请拦截均由服务器保证；新增表保留原数据，API 失败不回退 Mock。

启动（Python3.12，未新增依赖）：

```powershell
Set-Location 'C:\Users\77259\Documents\SmartCampus-worktrees\m05-m06-unify-01-campus-services'
& '..\s2-m04-online-ai\.venv\Scripts\python.exe' -m backend.run --port 4224
```

正常启动使用本 Worktree 被忽略的 `backend/config.local.yml` 或环境变量，沿用已有模板与 DeepSeek/Auth 配置，不自动复制私密配置或原数据库。交付预览忽略脚本仅通过原 loader 在内存读取已存在配置，使用独立 `.runtime/preview.sqlite3`；账号与既有学习预览一致。检查：`node --check` 本批 JS、`node --test tests/*.test.mjs`、`python -m pytest backend/tests -q`。

`python -m backend.evaluate_administration` 默认离线；`--replay backend/.runtime/administration-live.json` 免费回放。`--live --config <本机私密配置路径>` 须有费用授权，最多28次/2元且无自动重试，只输出被忽略的 `.runtime`。本轮已27次真实调用，不为修复重调；模型原始、校验后及人工复核分别见 `docs/reviews/M05-M06-UNIFY-01-AI-PM.md`。

限制：本地 Auth 非生产认证；模型可能漏用途/需澄清，普通选择始终可用。完全刷新会丢失未提交内存草稿及未知请求快照，应先原请求重试核实；服务器约束仍保留。回退代码/服务版本并保留增量表、配置、用户数据与 Worktree，不删库或自动降级 Mock。未经 PO 授权不推送、合并或发布。

## M01 + M02 学习子系统（待 PO 验收，未推送）

M01-M02-LEARN-01 基准 `176bbddd225b68d85290cf618025a54429c3f6da`，复用 Auth Lite、原生前端与 SQLite。“学习”页的课程、作业、今日/本周课表、下一节课及未来48小时提醒统一读取 `/api/learning`；旧静态 Mock 模式及 localStorage 数据保留，不导入、不双写、不失败回退。首页仍为已批准原版，首页 Mock 提醒及自然语言统一接入属于暂停的 UNIFY，本次不迁移。

学生查看课程/作业详情，填写1–5000字符纯文本并明确“确认提交”，生成持久化只读回执。每学生每作业只允许一次成功提交，截止时刻及之后拒绝；同 request_id/内容重试返回原回执（含截止后），异内容或新请求重复提交409。UTC存储、页面与日程边界按北京时间；作业状态由回执推导，提交后移出临期提醒。无评分、上传、重提或撤销。

API：GET `/api/learning/courses`、`/courses/{id}`、`/assignments`、`/assignments/{id}`、`/assignments/{id}/submission`、`/schedule`；POST `/api/learning/assignments/{id}/submissions`，请求仅 `{request_id,text}`，首次201/重放200。归属以服务端 Auth account_id 确定；未登录401、Staff403、未选课详情404，沿用 Cookie/CSRF。新增学习表保留原 Auth/M03/M04 数据与契约。

启动方式（Python3.12，原锁定依赖不变）：

```powershell
Set-Location 'C:\Users\77259\Documents\SmartCampus-worktrees\m01-m02-learn-01-learning'
& '..\s2-m04-online-ai\.venv\Scripts\python.exe' -m backend.run --port 4214 --db backend/.runtime/learning-preview.sqlite3
```

在本 Worktree 被忽略的 `backend/config.local.yml` 中自行配置 `auth.environment: local`、显式 `auth.bootstrap_development_accounts: true` 及演示学生/Staff账户。首次初始化学生合成选课及当周/次周课表、24/48/72小时作业和逾期样本，后续重启不重设截止、不覆盖提交/账户；生产或未启用初始化时不seed。新建账户不会自动追加选课。本机预览已有独立合成账户与数据库，其他 Worktree 的配置/数据库不复制、不修改。

验证：`node --check dist/app.js`、`node --check dist/learning.js`、`node --test tests/*.test.mjs`、`python -m pytest backend/tests -q`。完整结果、本人浏览器自验与精确提交独立 QA 见 `docs/handoffs/M01-M02-LEARN-01.md`。

未知提交结果保留内存中的原文本/request_id、原样重试；确认成功后列表失败仍显示回执。完全刷新会清未提交内存草稿：先查已提交状态/原回执，服务端一次提交约束仍防重复。合成课表只生成两周且截止不会漂移，之后可出现无课程/全部已截止，这是保留数据的正常行为。回退使用原 main 服务并保留本任务 Worktree、新增表、配置及数据库；不删表或硬重置。未经 PO 批准不推送/合并。

## M03 场地预约（独立任务，已授权 PR 集成准备）

M03-BOOK-01 基于已合并 Auth Lite main `43b39fb40f658934d7e158cf0902902f20f27c2e`。复用统一登录；学生进入“校园服务 → 预约场地”（或 #booking），选择羽毛球场/讨论室、日期与时段，核对后明确确认，再查看自己的预约或确认取消。普通学生不能访问他人预约，工作人员无预约管理功能。旧 Node Mock 模式不增加假预约，也不自动导入旧数据。

校园服务按“场地与空间”“材料与证明”同级分区展示；材料匹配只处理原有三类材料，原申请流程不变。预约切换场地/日期局部更新，固定14个时段位置；查询中或失败时禁止提交旧时段，快速切换只采用最后一次选择的响应，失败可明确重试。

两类各一个固定演示资源。业务日期、窗口和展示统一北京时间 Asia/Shanghai，数据库/接口 UTC。服务器从今天起开放7个自然日，每天08:00–22:00，14个整点60分钟时段；仅开始前可预约和取消。confirmed→cancelled，取消释放时段，重复取消幂等。已取消订单的原创建key重放仍返回cancelled；重新预约使用新key。SQLite事务及活动时段唯一索引保障并发抢同slot仅一成功；不可把查询结果当作占位。

沿用Python3.12和原锁定依赖，无新增框架或依赖；启动 `python -m backend.run --port 4208 --db backend/.runtime/m03-preview.sqlite3`。账户在被忽略的本地YAML按Auth Lite说明显式初始化，不覆盖已有配置/数据库。使用原账户服务的Cookie/CSRF，前端不持有密码/会话密钥。只增量创建bookings表和索引，不重写M04/账户表。Windows服务端当前业务窗口使用命名Asia/Shanghai的UTC+08:00，避免新增时区数据依赖；页面Intl显式指定Asia/Shanghai。

接口：GET /api/booking-resources；GET /api/booking-resources/{resource_id}/slots?date=YYYY-MM-DD（省略date使用服务端北京时间今天）；POST /api/bookings（request_id/resource_id/start_at）；GET /api/bookings；GET /api/bookings/{id}；POST /api/bookings/{id}/cancel（空JSON）。创建201，原请求重放200，重复/过期状态冲突409，字段/窗口错误422，未登录401，非Student订单接口403，跨学生404。场地与时段对已登录账户可读，不暴露预约者资料。

创建未知网络失败保留不可变快照和request_id，只允许重试原预约；成功后即使列表刷新失败仍显示成功回执。切换账户清除旧数据，业务写入中阻止切换。未提交选择/未知失败快照仅在内存，完全刷新后丢失；恢复连接后应先核对“我的预约”。固定资源，无容量/设备配置后台、支付、学校接口或自动过期任务；过去的预约仍为confirmed但不再可取消。预览使用隔离合成数据，详细证据见 docs/handoffs/M03-BOOK-01.md。

回退：任务尚未合并，main及旧Worktree保持；启动main服务即可。保留新增预约表、私密配置、DB，不执行删表/硬重置。PO已认可三张静态插画并授权移动标题收尾后推送/创建PR，合并仍须单独授权；UNIFY暂停。下方各Sprint状态为历史交付记录，Auth Lite PR #3已合并。

所有用户、任务、工单、申请与处理结果均为演示。不是学校官方上线平台，不连接真实校园系统。默认是旧 Mock 模式；Sprint 1 新增可选 M04 Backend Pilot，将演示报修存入本机 SQLite。

## Auth Lite 交付记录（PR B 已合并，以下保留原审查基线）

PR #3 后续按 PO 锁定 `fb24b832b46bc5bded2dd4891b4bcc128f2105fd` 的授权合并，main 为 `43b39fb40f658934d7e158cf0902902f20f27c2e`。原 PR #2 合并基线为 `743367bb8d940f19b00c440faed1203ae1032d4f`，PR B 仅在该基线上增加已验收的 Auth Lite：统一登录、退出与安全切换账号、服务端 Student/Staff 权限、账户及会话持久化；没有重做 AI 或其他业务模块。下方 Sprint 1 与早期 Sprint 2 的说明保留为历史记录。

Python 3.12 安装锁定依赖，复制无密钥模板（已有文件时禁止覆盖），在本地编辑器自行填写 `ai.api_key`，启动：

```powershell
py -3.12 -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r backend/requirements.txt
if (Test-Path -LiteralPath backend/config.local.yml) { throw '本地配置已存在，不得覆盖' }
Copy-Item -LiteralPath backend/config.example.yml -Destination backend/config.local.yml
notepad backend/config.local.yml
.\.venv\Scripts\python.exe -m backend.run --port 4180
```

启动前，在本地 YAML 设置 `auth.environment: local`、`auth.bootstrap_development_accounts: true`，填写模板账户的用户名、角色、显示名及自行选定的 12–128 字密码。模板密码为空，没有可用固定凭据；不在 Git、前端、日志或聊天中填写密码。只初始化不存在的账户，重启不重置密码/角色/归属。初始化后可关闭开关并移除 YAML 中明文账户密码，数据库保留加盐 scrypt 哈希。

打开 `http://127.0.0.1:4180/`，服务端标记 Auth 模式，不再依赖 backend URL 参数；统一登录后 Student 使用原导航，Staff 进入维修工单。用户菜单“切换账号”先结束服务端会话，再进入登录页；“退出登录”也结束会话。正式页面无 CDK、前端角色提升或测试控制；删 URL 参数不会绕过登录。原 Node 入口仍为独立旧 Mock。

认证接口为 POST /api/auth/login（username/password）、GET /api/auth/session、POST /api/auth/logout。随机会话只存 SHA-256 摘要，Cookie HttpOnly/SameSite=Strict，production 下 Secure 且 API 要求 HTTPS；登录要求 JSON、X-SmartCampus-Client: web，无 CORS，其他写入要求 X-CSRF-Token 并核对 Origin/Fetch Metadata。刷新与重启保留有效会话，默认固定8小时。auth 环境变量优先于本地 YAML：SMARTCAMPUS_AUTH_ENVIRONMENT、SMARTCAMPUS_AUTH_BOOTSTRAP（严格 true/false）、SMARTCAMPUS_AUTH_SESSION_HOURS（1–72）。开发账户初始化仅显式 local；缺配置不创建账户，错误配置脱敏拒绝启动。

只增量创建 auth_accounts/auth_sessions，不重写原 repairs/repair_history。新账户默认新身份；仅首次初始化明确配置 legacy_student_id 才关联同一旧学生的工单，保留原 owner 与幂等键。默认不认领旧工单、不得混合不同人的数据；重复/冲突关联拒绝事务，不覆盖已有账户。没有开放注册、改密、找回或账户管理；本地 Auth Lite 不是生产校园认证，生产部署仍需另审。

正式 M04 保持描述→在线整理→编辑核对→确认提交→进度，普通表单不依赖 AI；原 API/幂等/Staff 状态机保持。账号切换清除前一账户草稿，业务操作进行中禁止切换；完全刷新仍丢失未提交草稿。账号密码与 CSRF 不写 localStorage。其他模块仍是演示业务，本次只保证 M04 的服务端账户归属隔离。

DeepSeek 官方 `https://api.deepseek.com` / `deepseek-flash`，非思考 JSON 输出，经 Pydantic 和业务护栏二次验证；环境变量优先于 YAML，没有默认密钥。HTTPX 适配器、超时、Token 上限与无自动重试策略沿用已验收实现。简称如“南4-203”规范化为“南4栋203”，不补猜“南区”或“南湖”，仍提示人工核对。口语故障无需命中固定故障词，但必须有原文依据；模糊、多设备、超范围及无效输入继续要求核对或拒绝。真实模型会波动，固定 24 样本评估与故障注入分别报告，不宣称生产准确率。

PR A 的独立 QA、Python194/JS73、真实旅程及合并证据保留于 docs/handoffs/S2-PR-A.md。PR B 对精确最终代码另行执行 Python203/JS82、独立 QA 和隔离浏览器回归，证据见 docs/handoffs/S2-PR-B.md；不把旧检查当作新提交的验证。私密 YAML、DB、评测缓存/凭据/虚拟环境仍不进入 Git。

回退时保留全部配置和 SQLite，恢复 PR A 基线/Worktree 或独立 Node Mock；不要在 Auth 服务上删 URL 参数当作 Mock 回退。新增 auth 表不会影响旧 repair 表读取，不逆向删除账户或工单；新会话不能复用旧演示码 Cookie。任何代码撤销和合并由 PO 另批。

## Sprint 1 · M04 Backend Pilot

在本任务 Worktree 中使用 Python 3.12（实际验证为 3.12.10），PowerShell 执行：

```powershell
py -3.12 -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r backend/requirements.txt
.\.venv\Scripts\python.exe -m pip check
.\.venv\Scripts\python.exe -m backend.run
```

打开 http://127.0.0.1:4180/?backend=pilot#repair。FastAPI 同源提供静态前端和 API，只绑定 127.0.0.1。启动窗口提供本次随机生成的 Student / Staff 演示码，通过右上角用户菜单「本地演示设置」建立会话；未登录页面也提供设置入口。不要把演示码放入源码或截图。角色菜单只控制导航，不授予服务端权限；以服务端会话为准。

S1-UI-01 将报修接入正式 #repair 页面：Student 描述故障（规则模拟，尚未接入在线 AI）或直接填写表单，两入口共享可编辑草稿 → 核对 → 确认提交 → 我的工单与详情。通过本地演示设置切换 Staff 会话 → #staff-repair → 必填处理备注 → 待受理、维修中、已完成。切回 Student 查看同一工单和历史。主页面不再展示调试控制台，所有试点工单只通过 API 写入 SQLite。

默认数据库为 backend/.runtime/repairs.sqlite3，可用 `--port 4188 --db backend/.runtime/other.sqlite3` 指定独立演示实例。数据库、演示码、会话及截图不提交。服务重启保留工单和历史，演示码与会话失效；会话最长两小时。服务端生成 UTC 时间，浏览器本地化显示。

接口：POST /api/repairs（新建 201、同请求重放 200）、GET /api/repairs、GET /api/repairs/{id}、POST /api/repairs/{id}/transitions。创建字段为 request_id、device、location、description、phone；student_id 由会话确定。处理字段为 expected_status、status、note。未登录 401、角色不符 403、不可访问工单 404、冲突或非法转换 409、字段错误 422、数据库暂不可用 503。会话接口为 GET/POST /api/demo/session 和 POST /api/demo/logout，仅供本机演示。

API 失败保留当前确认内容和 request_id，用户可重试；不会回退 Mock。创建成功后的列表刷新失败仍保留成功回执，不提示重复提交；Staff 过期状态提交保留备注并提示刷新详情，不能自动重试转换。完全刷新页面会丢失尚未提交的内存草稿；同一学生的相同待处理业务内容仍受服务端重复检查保护。旧 localStorage 不迁移、不删除。M04 Pilot 页面不展示旧 Mock 报修，行政和其他模块仍是旧 Mock。

```powershell
.\.venv\Scripts\python.exe -m pytest backend/tests -q
node --check dist/app.js
node --check dist/repair-api.js
node --check dist/repair-pilot.js
node --test tests/*.test.mjs
```

回退：停止 Python 服务，运行原 `node server.mjs`，打开不带 `backend=pilot` 的 URL。保留数据库和 localStorage；不需要覆盖文件、重置 Git 或删除数据。这套本地单进程演示会话不是生产认证；没有生产部署、真实校园账号、在线 AI、自动派单或其他模块后端。后端证据见 docs/handoffs/S1-M04.md；正式页面整合证据见 docs/handoffs/S1-UI-01.md。

## 运行
1. 解压源代码包，双击 Windows 下的 Start-SmartCampus.cmd；也可以在项目目录运行 node server.mjs。
2. 保持启动窗口运行，浏览器打开 http://127.0.0.1:4173/。
3. 如果端口已被本原型占用，直接打开已有地址。不要同时启动两份。
4. macOS / Linux 或独立环境需要 Node.js 22+，执行 node server.mjs 即可。

无需安装前端依赖、配置数据库或执行构建。不要双击 dist/index.html：ES Modules 需要 HTTP 服务。

## 首页正式风格
仅保留负责人认可的 B 风格：http://127.0.0.1:4173/#home。旧 ?look=a 链接也展示 B。
探索切换栏已删除；智能入口精简为“校园助手 + AI”，品牌使用像素树苗。
历史探索判断见 docs/Homepage-Exploration.md，仅供历史参考；最新规则以 docs/design/ 为准。

## 已认可的设计基准与学业样板
首页 B 是唯一直接视觉基准，本轮保持其视觉不变。学业任务页：http://127.0.0.1:4173/?look=b#learning。
正式设计规范位于 docs/design/：DESIGN_SYSTEM.md、VISUAL_GUIDELINES.md、MOTION_GUIDELINES.md、COMPONENT_GUIDELINES.md。
PAGE_INVENTORY.md 记录全页面盘点；STAGE1_REPORT.md 记录迁移与验证结果。根目录 AGENTS.md 要求后续工作先读取这些规范。
设计迁移基线只迁移学业页面。Sprint 1 仅增加报修试点适配，复用现有组件与样式；默认 Mock 的报修、行政、事务与工作人员页面保留原有视觉及业务，不全局覆盖。

## 页面与组件
学生导航按任务组织：首页、学习、报修、校园服务、我的事务。右上角用户菜单可切换工作人员演示角色。工作人员仅有维修工单、行政申请两个处理页。

首页采用有限意图匹配，不是聊天机器人。结构化结果、报修确认、申请确认均在当前页面展开；任务和事务详情使用 Dialog。学生与 Staff 共享同一套本地模拟状态。

## 3 分钟演示
### A · 学习
首页点击“查看未交作业”，或输入“我还有什么作业没交？”。
打开 Assignment 3，查看课程、截止时间和说明。
点击“标记演示任务已完成”，结果列表与首页关注项同步更新。它不会提交真实作业。
课程状态可展开查看成绩、测验记录、规则提醒与预设建议。

### B · 报修
输入“寝室空调不制冷了”。
核对或编辑设备、地点、故障、演示手机号，点击“确认报修”。
查看工单详情，初始状态为“待受理”。
右上角切换工作人员，打开工单，填写备注，点击“受理并开始维修”。
再次打开工单，填写维修结论并标记完成。
返回学生端 → 我的事务，查看同一工单的状态与备注。

### C · 行政
输入“我要申请在读证明”，填写用途后确认。
申请只进入“待审核”，绝不会由模拟 AI 自动批准。
切换工作人员 → 行政申请 → 打开新申请。
查看带 AI 标识的辅助预审（只检查必填信息），填写审批意见，手动批准或退回补充。
若退回，学生从详情查看原因、补充信息、重新提交；Staff 再次手动核验。
已批准记录可查看模拟结果说明，不提供真实有效的学校证明。

## 其他预设意图
- 近期有哪些任务？
- 数据库系统最近情况怎么样？
- 我的报修进度？
- 有哪些可办理的行政服务？
- 我要申请成绩单 / 学籍证明
- 我的行政申请审核进度？
- 东西坏了 → 选择设备，补充故障
- 我要开证明 → 选择具体材料
- 帮我选课 / 写论文 → 显示支持范围

输入框支持 Enter 提交、Shift Enter 换行、Ctrl / Command K 聚焦。
Dialog 支持 Tab、Shift Tab、Escape，并恢复触发元素焦点。

## 状态与错误演示
右上角“演示一次提交失败”只影响下一次学生提交。失败时不创建记录、保留输入，随后可重试。无随机失败，无假装真实服务器故障。
重复的同设备/地点/描述报修，以及相同材料/用途/语言的待处理申请会被拦截。
搜索不存在的事务可查看 Empty 状态。
重置需要二次确认；可恢复初始模拟数据。

旧 Mock 模式的数据仅保存在当前浏览器的 localStorage（smartcampus-calm-v1）；Backend Pilot 的 M04 以服务端 SQLite 为唯一有效数据源。
同源窗口通过 storage 事件同步；不能跨设备同步。旧版本演示任务与已提交记录会尝试迁移，旧存储不会删除。
浏览器不能持久化时仍可在内存演示，但刷新可能丢失；界面会提示。

## 工程结构
- dist/index.html：语义页面骨架、导航、原生 Dialog 与反馈区域。
- dist/design-tokens.css：从首页 B 提取的设计参数与旧页兼容变量。
- dist/styles.css：基础组件 / 分页作用域 / 响应式。
- dist/components.js：共享 AI 签名、按钮、标签、筛选、任务行与空状态。
- dist/motion-tokens.js：共享动效时间、位移与 easing。
- dist/app.js：视图、表单确认、反馈、角色切换、GSAP 动效。
- dist/intent.js：有限 Mock Intent Engine，匹配、参数提取、澄清、边界。
- dist/model.js：Mock Data、持久化、共享领域状态、合法状态转换、预审规则。
- dist/vendor/gsap.min.js：本地 GSAP 3.13.0，无运行时 CDN 请求。
- dist/bit-sky.svg：克制的静态像素天空；AI 星芒为内联像素 SVG，不改业务图标。
- tests/prototype.test.mjs：意图、状态机、预审、风险规则和存储测试。
- server.mjs：轻量本地静态服务，不是业务后端。
- docs/Design-System.md：设计规范与后续扩展约定。
- docs/Verification.md：验证范围及限制。
- docs/Bit-Experiment.md：像素视觉实验及白灰版 Git 基线。

## 检查
node --check dist/app.js
node --check dist/model.js
node --check dist/intent.js
node --check dist/homepage-motion.js
node --check dist/components.js
node --check dist/motion-tokens.js
node --test tests/*.test.mjs

## 后续扩展
以 intent.js 为有限路由接口，以 model.js 为领域数据接口。正式开发可替换数据读取与命令执行为授权 API，仍保留信息核对、用户确认、人工审核和领域状态机。
不得把智能入口扩成可自主审批、派单或任意写数据库的 Agent。

## 本阶段未做
生产认证、学校接口、自动派单、复杂审批、真实材料签发及下载。默认旧原型不包含业务数据库或跨设备同步；Sprint 1 的本地 SQLite 与角色权限仅覆盖 M04 Pilot。Sprint 2 已实测DeepSeek在线解析及固定样本对比，样本人工复核与PO最终验收尚待完成，不能视为已验收真实LLM能力。
减少动态效果的系统偏好已支持；没有完整屏幕阅读器、旧浏览器、真实低端设备性能审计。

## Sprint 2：M04 在线解析（本地配置与真实验证，未通过最终验收）

DeepSeek 官方 `deepseek-flash`，关闭思考模式、JSON Object 输出。仍需 Pydantic＋业务白名单校验；不是模型自行授予权限。`POST /api/repair-parses` 只返回六字段草稿及可信来源／请求版本／计量，不访问业务库；`POST /api/repairs` 与 Staff `pending→working→done` 保持 Sprint1 原契约和确认步骤。用户主动选择在线AI、规则模拟或手工；失败保留原文，不自动切换或提交。旧Mock模式不接入在线AI。

沿用 Python3.12、`backend/requirements.txt` 全部锁定版本；本地YAML增量仅新增PyYAML6.0.3。现有 HTTPX 实现兼容 OpenAI 格式的 Chat Completions；本工程原本没有 OpenAI Python SDK。JSON 输出、非思考参数与费用依据见 `docs/evaluation/S2-M04-AI.md`。

### Windows 安全配置与启动

推荐持久本地YAML：`backend/config.example.yml` 是无密钥模板，`backend/config.local.yml` 被Git忽略，仅保存在当前Worktree。配置在服务／评测进程启动时自动加载，路径相对于backend模块，和终端当前目录无关；修改后需重启。不创建配置管理后台、不读取其他Worktree或用户目录的凭据。

首次从模板复制，存在则停止，避免覆盖：

```powershell
Set-Location 'C:\Users\77259\Documents\SmartCampus-worktrees\s2-m04-online-ai'
if (Test-Path -LiteralPath backend/config.local.yml) { throw '本地配置已存在，不得覆盖' }
Copy-Item -LiteralPath backend/config.example.yml -Destination backend/config.local.yml
notepad backend/config.local.yml
```

在**本地编辑器**填写 `ai.api_key`，其他字段为provider/base_url/model/timeout/max_tokens。不要将Key放进模板、源码、聊天、截图、Git或共享云盘；本地文件为明文，Git忽略并不加密。当前用户已授权实施者保存其提供的Key到本Worktree本地文件；该文件若已存在无需再次复制、不覆盖，也不在文档记录Key。

安装／启动，每次无需输入Key：

```powershell
.\.venv\Scripts\python.exe -m pip install -r backend/requirements.txt
.\.venv\Scripts\python.exe -m backend.run --port 4194 --db backend/.runtime/s2-browser.sqlite3
```

配置优先级按字段：**环境变量 > 本地YAML > 非敏感默认值**。`SMARTCAMPUS_AI_PROVIDER/BASE_URL/MODEL/TIMEOUT/MAX_TOKENS`映射对应字段；Key优先 `SMARTCAMPUS_AI_API_KEY`，其次 `DEEPSEEK_API_KEY`，最后YAML `ai.api_key`，没有敏感默认值。环境变量存在但值为空也覆盖YAML，例如空Key会显式禁用在线解析；切回YAML时仅移除当前终端的覆盖变量。`.env`文件仍不自动加载。

可靠解析使用PyYAML SafeLoader，拒绝对象标签、别名、重复键、多文档、未知字段、超过16KiB文件，合并后Pydantic验证类型／范围。已有文件语法／结构错误会明确失败，即使环境Key可用也不静默忽略错误文件；单个字段值可以被同名环境字段覆盖。缺文件且没有环境Key=`ai_config_missing`；Key为空=`ai_key_missing`；格式错误=`ai_config_yaml_invalid`；结构／读取／参数错误为相应脱敏配置码。通过既有解析端点503与 `X-Repair-Parse-Error` 提示，**普通报修与Staff处理继续可用**。不把YAML片段、完整Key或底层错误回传给浏览器／日志。

自动测试隔离真实本地YAML和环境Key，禁止无MockTransport的带Key调用。真实验证和 `--live`评测默认读取本地配置，只发送合成故障文本；它们与故障注入测试分开记录，实际失败如实报告。

下列为**可选的一次性环境覆盖**方式；使用本地YAML时无需重复隐藏输入：

1. 在浏览器自行前往 [DeepSeek 官方开放平台](https://platform.deepseek.com/) 注册／登录、确认可用额度并创建 API Key。请自己完成账号／付费操作；ChatGPT Plus 不能充当 DeepSeek API 凭据。不要把Key发到聊天或截图。
2. 打开一个**新的本机 PowerShell**，切换本任务Worktree，使用隐藏输入，仅将Key存入当前进程环境，不写入命令历史、源码或 `.env`。不使用 `setx` 持久化明文。若4194已有本轮预览，在其原终端Ctrl+C后重启，或选另一个空闲端口；不停止Sprint1服务。

```powershell
Set-Location 'C:\Users\77259\Documents\SmartCampus-worktrees\s2-m04-online-ai'
$env:SMARTCAMPUS_AI_PROVIDER = 'deepseek'
$env:SMARTCAMPUS_AI_BASE_URL = 'https://api.deepseek.com'
$env:SMARTCAMPUS_AI_MODEL = 'deepseek-flash'
$env:SMARTCAMPUS_AI_TIMEOUT = '15'
$env:SMARTCAMPUS_AI_MAX_TOKENS = '700'
# 如当前终端有通用Key覆盖项，先移除它；仅影响这个终端环境。
Remove-Item Env:SMARTCAMPUS_AI_API_KEY -ErrorAction SilentlyContinue
$s2Secret = Read-Host '输入 DeepSeek API Key（隐藏输入）' -AsSecureString
$s2Ptr = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($s2Secret)
try {
    $env:DEEPSEEK_API_KEY = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($s2Ptr)
} finally {
    [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($s2Ptr)
    $s2Secret.Dispose()
    Remove-Variable s2Secret, s2Ptr
}
.\.venv\Scripts\python.exe -m backend.run --port 4194
```

服务端默认只监听 localhost。本次启动生成的Student/Staff演示码与供应商API Key是不同凭据；前者用于本地会话、后者只在服务端进程中使用。输入演示码后到 `http://127.0.0.1:4194/?backend=pilot#repair`，输入合成描述，主动点“下一步”，核对可编辑表单后点“确认提交”创建工单。缺Key／坏配置／没额度时，普通表单和Staff功能仍可用。

若 `.venv` 不存在，先 `py -3.12 -m venv .venv`，再 `.\.venv\Scripts\python.exe -m pip install -r backend/requirements.txt`；本任务Worktree已安装通过。不要复制或提交虚拟环境和SQLite。

3. 使用完Ctrl+C停**本次**服务，执行 `Remove-Item Env:DEEPSEEK_API_KEY -ErrorAction SilentlyContinue`，关闭该终端。进程环境并非加密密钥库，同一用户的本机程序可访问；不要共享终端或打印环境变量。若Key泄露，应在供应商平台撤销，不靠Git删除修复。

### 验证与费用边界

```powershell
.\.venv\Scripts\python.exe -m pytest backend/tests -q
node --test tests/*.test.mjs
.\.venv\Scripts\python.exe -m backend.evaluate_ai
# 下行是实际付费调用，仅在本机已配置Key且获得调用授权时显式执行；未复核样本只能用于暂定观察。
.\.venv\Scripts\python.exe -m backend.evaluate_ai --live --limit 24
```

默认评测只跑24条固定合成样本的实际旧规则，不调用供应商。样本当前为实施者预标注、待人工复核。在线原始结果和应用校验结果分开，报告位于被忽略的 `backend/.runtime/ai-evaluation.json`；不存Key／真实用户数据。2026-10-10已按授权实跑单条smoke、24条在线对比及独立4196端口完整浏览器报修旅程；固定24条模型合法结构24/24，8656 Tokens，平均1062ms，估算USD0.001258–0.002516（仅该批、不等于账单）。精确SHA、指标局限和证据路径见 `docs/evaluation/S2-M04-AI.md`。故障注入与真实验证分开，未宣称Sprint2通过。

服务端默认15秒HTTP timeout／20秒整体上限、输出700 Tokens（可配置128–1024）、无自动重试；每Student每分钟10次／同Student1个与全服务2个并发。失败时只提示用户，普通表单不受限。更换供应商设 `SMARTCAMPUS_AI_PROVIDER=openai_compatible`、其HTTPS Base URL（含需要的/v1）、Model与 `SMARTCAMPUS_AI_API_KEY`；不发送DeepSeek专有thinking参数，需要另行兼容性验证。

回退：不配置Key时直接填写普通表单，继续Sprint1闭环；学生主流程不再提供规则模式，内部规则评测工具保留。不自动导入localStorage。代码回退用获批的任务提交revert，不删数据库、不清理Worktree。完整任务和待办见 `docs/tasks/S2-M04-AI.md`、`docs/handoffs/S2-M04-AI.md`。

### S2-FIX-01：保存响应的离线回放

独立修复Worktree `C:/Users/77259/Documents/SmartCampus-worktrees/s2-fix-01-ai-validation` 从610ba73建立，不覆盖原Sprint2预览/Key/数据库。仅调整服务端校验和M04字段来源文字，无Prompt/依赖/业务契约/布局改动。确定性恢复字段标为“系统按明确原文提取”，不是模型重新提取或资料补全。

Python3.12且已安装现有锁定依赖的环境中执行：

```powershell
Set-Location C:\Users\77259\Documents\SmartCampus-worktrees\s2-fix-01-ai-validation
# 可复用已有Sprint2解释器；不会读取该Worktree的本地Key。
& '..\s2-m04-online-ai\.venv\Scripts\python.exe' -m backend.replay_ai
```

命令仅回放 `tests/fixtures/repair_ai_saved_outputs.json` 中原24条真实合成响应，对照原校验和当前校验，写入被忽略的 `backend/.runtime/ai-fix-replay.json`；不加载AI配置、不调用供应商、不打开业务SQLite、不改变原始样本和历史报告。模型原始质量、校验后质量与最终可提交性分别记录；“字段通过”仍必须编辑核对并明确确认，不会自动创建工单。观察指标不是新的人工评分或生产准确率，见 `docs/evaluation/S2-FIX-01.md`。最终验收/合并仍待PO。

### S2-UX-01：学生报修三阶段

本任务继承完整S2-FIX-01基准1d88986，分支`feature/S2-UX-01-repair-flow`、Worktree `C:/Users/77259/Documents/SmartCampus-worktrees/s2-ux-01-repair-flow`。Student在正式`#repair`页面描述故障→“下一步”在线整理→编辑核对四项信息→“确认提交”直接创建→查看进度或继续报修。普通表单始终可用，不增加重复只读确认页。内部规则基线/保存响应评测保留，学生主流程不显示模型、字段来源、回放或模式选项。此前S1流程说明是历史基线，以本节为当前Pilot交互。

启动仍使用既有`python -m backend.run --port 4202`。切换到本任务Worktree后，可复用兄弟目录已安装的Python3.12环境：

```powershell
Set-Location 'C:\Users\77259\Documents\SmartCampus-worktrees\s2-ux-01-repair-flow'
& '..\s2-m04-online-ai\.venv\Scripts\python.exe' -m backend.run --port 4202
```

环境变量或本Worktree的`backend/config.local.yml`配置由用户自行填写，文件被Git忽略；新Worktree不会自动复制其他目录私密YAML或用户SQLite。未配置在线模型时，错误保留原文，直接填写仍可用。右上角演示设置输入本次启动随机码；Staff仍在独立`#staff-repair`受理/完成，备注必填。演示会话不属于生产认证。

核对阶段的“确认提交”是唯一创建入口。未知提交结果保留快照和request_id，原样重试；编辑后须先核实上次结果，不能悄悄换key重复创建。已成功但列表刷新失败仍显示成功。缺失字段留空、多设备需选一个设备并核对描述；超范围/失败不自动模拟提交。编辑原文、切换普通表单、返回或取消解析均会使旧响应失效。

同hostname不同端口共享浏览器cookie，多个本地演示实例可能互相覆盖会话，需要在目标实例重新登录；可用localhost与127.0.0.1分别隔离两次演示。完全刷新仍会丢失未提交内存草稿。代码54d7e7f的Python153/JS71及独立QA通过；三阶段规定尺寸、故障场景和最终代码完整业务旅程见`docs/handoffs/S2-UX-01.md`。本任务待PO验收，不表示整个Sprint2已获合并授权。

### UX-HOME-SERVICES-01：首页直接办理与服务目录

登录仍复用 Auth Lite 账户与服务端会话。首页输入需求后在同一卡片查询或核对办理：学习日程、作业提交、预约、寝室报修、材料申请、本人进度；查询不要求确认，业务写入必须确认。首页与模块页面共享原控制器及请求幂等机制，未知提交结果先核对或原请求重试，不自动换请求创建。

`#admin` 是服务目录，场地入口进入 `#booking`，材料入口进入 `#materials`；两页均可明确返回目录，Staff 审核仍独立。`?motion=off` 关闭页面入口动效。同账号在当前浏览器会话内往返保留草稿，刷新不会新增跨刷新草稿存储。

在本任务 Worktree 使用已有 Python 3.12 和原锁定依赖启动 `python -m backend.run --port 4226`，使用本人配置的被忽略本地 YAML/环境变量；不复制或提交密钥、账号密码或数据库。配置不足时显示错误且允许普通业务表单，不自动回退 Mock。详见 `docs/tasks/UX-HOME-SERVICES-01.md`、`docs/handoffs/UX-HOME-SERVICES-01.md`。本次整改没有后端/依赖/数据库变更，最终 QA 与 PO 验收分开记录。

### REG-CLASS-PROFILE-01：注册、资料与班级课程

Python 3.12：在本任务 Worktree 执行 `python -m pip install -r backend/requirements.txt`，然后 `python -m backend.run --port 4230`。仅新增 Pillow 12.3.0，用于用户上传安全解码和裁切。已有本地 YAML/环境变量配置仍受 Git 忽略；模板不含口令。注册页只创建 Student，创建后再登录；右上角可进入个人资料。

独立管理权限通过私密 YAML 的 `auth.academic_admin_usernames` 明确授权，仅允许 `environment: local` 且显式启用开发账户初始化，并须引用本地 `auth.accounts` 中账户。普通 Staff 不获得管理权限；不提供公开固定管理员口令。已有账户重启不重置密码、角色或业务归属。

启动增量补齐 academic_*、account_profiles、account_permissions 和 registration_requests，不重建原业务表。教学种子固定2026-09-07首周、18周、12节，8班/20课程/46源模式（44源周次+2显式回退）；重复初始化不覆盖编辑。有班学生读取本人班级及分组；无班旧账户保留原课程，管理员可关联。换班后保留本人历史提交，原请求仍可重放；归档不删除历史。没有作业或成绩时显示空状态。

默认9个人+4班级头像使用批准的1254×1254原PNG，SHA256清单位于 `dist/assets/avatars/manifest.json`，包括 `student-goblin-v2`。不提供加工或重新生成默认素材的启动/构建步骤。展示完整缩小，用户上传仍独立安全裁切：2MiB、4096单边、1600万像素；私有原图与派生图位于数据库相邻 `uploads/avatars/`，不入Git。恢复默认不删除上传。服务目录增加同级寝室报修入口，既有API、状态机及首页六卡保持。

本批父基准01073e6尚未合并；仅本地开发，不代表生产认证。部署前需独立认证/注册滥用保护和存储运维审查。回退用旧SHA独立Worktree或revert，保留数据库和上传；旧代码不读取新增资料/管理表，不能用删表方式回退。详细证据和限制见 `docs/handoffs/REG-CLASS-PROFILE-01.md`。
