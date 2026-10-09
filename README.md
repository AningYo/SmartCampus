# SmartCampus · Calm, Alive & Playful
意图驱动的智能校园服务平台 · Phase 1 高保真交互原型

所有用户、任务、工单、申请与处理结果均为模拟。不是学校官方上线平台，不连接真实校园系统。

## 运行
1. 解压源代码包，双击 Windows 下的 Start-SmartCampus.cmd；也可以在项目目录运行 node server.mjs。
2. 保持启动窗口运行，浏览器打开 http://127.0.0.1:4173/。
3. 如果端口已被本原型占用，直接打开已有地址。不要同时启动两份。
4. macOS / Linux 或独立环境需要 Node.js 22+，执行 node server.mjs 即可。

无需安装前端依赖、配置数据库或执行构建。不要双击 dist/index.html：ES Modules 需要 HTTP 服务。

## 首页视觉探索
A 轻盈：http://127.0.0.1:4173/?look=a#home；B 活力：http://127.0.0.1:4173/?look=b#home。
首页底部可切换风格、静态预览或重播动效。两版使用相同业务规则，不改变输入与模拟记录。
详细设计判断、动效节奏与验证范围见 docs/Homepage-Exploration.md。

## 已认可的设计基准与学业样板
首页 B 是唯一直接视觉基准，本轮保持其视觉不变。学业任务页：http://127.0.0.1:4173/?look=b#learning。
正式设计规范位于 docs/design/：DESIGN_SYSTEM.md、VISUAL_GUIDELINES.md、MOTION_GUIDELINES.md、COMPONENT_GUIDELINES.md。
PAGE_INVENTORY.md 记录全页面盘点；STAGE1_REPORT.md 记录迁移与验证结果。根目录 AGENTS.md 要求后续工作先读取这些规范。
本轮只迁移学业页面。报修、行政、事务与工作人员页面保留原有视觉及业务；逐页迁移，不全局覆盖。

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

数据仅保存在当前浏览器的 localStorage（smartcampus-calm-v1）。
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
真实 LLM、认证权限、学校接口、数据库、自动派单、复杂审批、真实材料签发及下载、跨设备同步。它们不是此原型的验收范围。
减少动态效果的系统偏好已支持；没有完整屏幕阅读器、旧浏览器、真实低端设备性能审计。
