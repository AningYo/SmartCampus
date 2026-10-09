# SmartCampus · Calm, Alive & Playful
意图驱动的智能校园服务平台 · Phase 1 高保真交互原型

所有用户、任务、工单、申请与处理结果均为演示。不是学校官方上线平台，不连接真实校园系统。默认是旧 Mock 模式；Sprint 1 新增可选 M04 Backend Pilot，将演示报修存入本机 SQLite。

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
真实 LLM、生产认证、学校接口、自动派单、复杂审批、真实材料签发及下载。默认旧原型不包含业务数据库或跨设备同步；Sprint 1 的本地 SQLite 与角色权限仅覆盖 M04 Pilot。
减少动态效果的系统偏好已支持；没有完整屏幕阅读器、旧浏览器、真实低端设备性能审计。
