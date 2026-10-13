# UX-HOME-SERVICES-01 — 首页与校园服务交互整改任务卡

状态：**已按 2026-10-11 PO 授权实施，技术负责人自验及精确代码独立 QA 通过，待 PO 整批复验。** 原批尚未 PO 整体验收，整改后同批复验，不逐卡验收。

输入：2026-10-11 PO 首页两步卡片办理、校园服务同级二级页/返回/扩展、我的事务导航偏移、全站小图标像素风要求；`docs/reviews/2026-10-11/PM-NEXT-VERSION-UX.md` v0.1；原任务/产品/设计/QA；完整 docs/design 权威。图标风格以本次用户明确要求为新增设计输入。

交付输入 SHA `eee3a5f190578b1650fcc03fe05cbef867fbbdf0`，父集成 main `9bb65415acda234e35039dca582f6f35992bd318`。整改依赖未合并原批；开工前核实 HEAD/工作区，不能从旧 main 丢掉原批代码。同任务续做登记修订；若独立任务，从交付 SHA 创建 `fix/UX-HOME-SERVICES-01-home-cards` 及独立 Worktree，不假并行。

| ID | 范围与可观察结果 |
| --- | --- |
| UX-HOME-01 | 首页稳定显示处理状态及卡片，不强制切路由办理 |
| UX-HOME-02 | 学习查询/作业提交/预约/报修/材料/进度六类卡片；查询直接结果，信息完整的写操作一次明确确认得回执 |
| UX-HOME-03 | 缺项/歧义卡内补充；冲突/失败原位恢复；未知结果原 key 核对重试、不重复、不丢草稿 |
| UX-SERVICE-01 | 目录只分类介绍；场地/材料独立同级二级页，面包屑和明确返回目录 |
| UX-SERVICE-02 | 首页/二级页共享状态/API；返回保留条件/草稿并核验时段，账号切换清理；目录可轻量扩展 |
| UX-NAV-01 | 复现定位我的事务导航偏移；同视口各路由导航位置/尺寸稳定 |
| UX-ICON-01 | 全站小图标同一像素风 SVG 图标族，清晰可辨，保留尺寸/颜色/可访问语义与点击区 |

两步为信息完整时的主要动作目标，缺项不伪造，解析不写入，业务均明确确认；不自动审批。不新增课程模块。

## 允许路径与维护权

技术负责人是共享入口唯一维护者。允许 `dist/unify.js/css`、`dist/app.js`、`dist/campus-services.js/css`；`dist/learning.js`、`dist/booking.js`、`dist/repair-pilot.js`、`dist/administration.js` 仅必要宿主/生命周期/状态共享接口。相关模块 CSS 仅本版作用域呈现；`dist/styles.css` 仅作用域导入及复现根因明确的最小导航修复。

`dist/components.js` 只统一 icon 注册/输出及相应小图标，不改其他组件语义；零散小图标纳入时先登记文件，不能借此改插画或页面视觉体系。保护首页 B、设计令牌、动效、颜色、尺寸和业务规则。共享图标改动回归学生与 Staff 页面。

测试允许 `tests/unify*.test.mjs`、`tests/home-card*.test.mjs`、`tests/campus-services.test.mjs`、`tests/components.test.mjs` 和现有模块必要接口回归；文档允许 README、本卡、产品/设计规范、交付/QA及 Tasks/Decisions 增量记录。不加依赖，不改登录核心、领域状态机/次数/截止政策、SQLite/私密配置或用户数据。

默认复用 API；必要只读解析字段扩展先登记具体 schema、兼容性、文件及测试，不自行增加写 API。保持已有供应商/费用边界，卡片刷新不得重复在线解析。

开工前登记控制器接口、宿主切换/事件/焦点归属、双入口未知请求保护、材料路由、导航复现根因及像素图标规范/代表样例。产品、设计、技术在已明确范围内内部协调，不逐个普通细节让 PO 审批。

## 验证、交付与回退

### 实施登记（2026-10-11）

- 实际输入 HEAD `eee3a5f190578b1650fcc03fe05cbef867fbbdf0`；输入 Worktree 干净。新分支 `fix/UX-HOME-SERVICES-01-home-cards`，新 Worktree `C:/Users/77259/Documents/SmartCampus-worktrees/ux-home-services-01-home-cards`。正式 main `9bb65415acda234e35039dca582f6f35992bd318` 的已有改动/未跟踪文件不动。
- 产品输入 `docs/reviews/UX-HOME-SERVICES-01-PRODUCT.md` v1；设计输入 `docs/design/UX-HOME-SERVICES-01.md` v1.0。材料同级二级路由登记为 `#materials`；目录仍 `#admin`，预约仍 `#booking`，Staff 仍独立。
- 控制器保留领域数据/草稿/提交快照与请求 key，统一提供 `homeHTML/openHome/homeActive/leaveHome`。首页一次仅挂一个领域宿主 `#home-card-body`，详情/确认复用原控制器并呈现于 `#home-card-detail`。离开使只读迟到响应失效，保留草稿/未知写入；账号切换清除。事件继续用既有单一委托监听；局部 patch 保留字段/焦点；写成功回调刷新只读摘要，不重复在线解析。
- 复用原 API，无 schema 或后端文件变更。自动查询/匹配不写业务；写操作继续原接口及明确确认。作用域样式允许卡内宿主适配；`dist/styles.css` 补登记同族 select/picker 小图标样式，`dist/index.html` 仅用户菜单下箭头替换。24 网格像素 SVG、currentColor、保留实际尺寸，品牌/插画/令牌不变。
- 导航真实基准复现：1280 viewport 首页 clientWidth1265、progress1280；header 宽1200.8→1216，导航链接 x 全部 +7.6px，而字重变化未改变各链接宽度（56/84）。原因是长短页面滚动条占位变化，不是活动字重。采用根元素稳定 scrollbar gutter 的最小修复，并复测各路由/三个视口。
- 本轮不新增付费调用；在线效果复用原27次评估证据，真实浏览器业务验证使用独立合成环境和明确模拟响应，最终预览沿用原服务端安全配置方式。自验与 QA 分列，不冒称本轮重新在线评估。
- `dist/app.js` 补登记：`motion=off` 同样关闭二级页面入口动效；正常动效结束后，仅在焦点仍为 body 且路由版本未变化时恢复当前标题焦点，不打断用户已进入的控件。保留原动效令牌、时长和首页视觉。
- 实现者证据见 `docs/handoffs/UX-HOME-SERVICES-01.md`；本批代码与测试提交后，独立 QA 只审查该精确版本。没有推送/合并/发布。
- 初审 `8513958` 发现 P1 迟到报修详情跨卡覆盖；纳入原 UX-HOME-03 生命周期修复：领域详情版本/宿主守卫、共享详情归属及 `invalidateDetail()` 关闭桥接，包含 Escape/遮罩。仅修改本卡既有允许的前端/测试路径，不改业务或后端；本人复现修复后再锁定精确提交复核。
- 修复代码锁定 `e1d2fa74265045f7e9eb9d5c2a98d4af56143c3f`。原 QA 独立源码/235 项 JS/语法/差异通过；新独立审查者实际重测迟到详情、新卡、关闭、路由、账号切换、材料退回重提及未知写入原请求重试，通过并关闭 QA-UX-01。证据见 `docs/reviews/UX-HOME-SERVICES-01-QA.md` 与 `UX-HOME-SERVICES-01-BROWSER-RETEST.md`，保留初审 FAIL。最终登记仅文档，不改变审查代码。
- 同批交付预览 `http://localhost:4226/#home`，真实配置与新隔离数据库；仅服务器内存读取已有本机配置，不复制私密 YAML。正式主目录已有修改/Proposal/未跟踪文件和所有旧 Worktree 保留；本轮没有推送、合并、发布或新增付费评测。

逐类首页卡内完整流程和直接入口一致，无重复写入；缺项、慢响应、迟到结果、账号切换、未知请求保护。服务入口直达/刷新/返回可用；固定视口各路由导航对比，小图标全站一致。375/800/1280、键盘、正常/关闭动效；共享布局/图标改动核对首页 computed styles 及桌面/移动截图。

edited JS 的 node --check、node --test tests/*.test.mjs 和必要回归通过；后端未变复用原证据，仅实际变更/失败/未解问题增加相应验证。实现者真实自验、精确版本独立 QA，统一预览/变更/结果/限制/回退，PO 一次整批复验。没有推送/合并/发布授权。

回退至输入交付 SHA，保留原批材料数据、配置、文件及 Worktree，不硬重置、清 Mock 或删库。资料卡、课堂测试/AI 评分和多语言不纳本版。
