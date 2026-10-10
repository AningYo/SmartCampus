# M03-BOOK-01 — 场地预约业务切片

状态：首轮PO验收未通过；2026-10-10 PO授权的前端修正已完成本人真实浏览器自验，最终代码d6a63514809540618603a4942bbb4334e656442d独立QA PASS（两项P2已关闭）；Python240/JS97通过，等待PO仅复验切换稳定性与校园服务两项。UNIFY继续暂停，暂不推送/合并。

## PO补充授权：前端验收修正

- 后续标注复验：713ed26基线上，PO指出booking-query-status快速切换时文字闪烁；仅在dist/booking.js及对应tests/booking.test.mjs调整查询提示显示时机，保留立即禁用、固定高度、错误重试及业务机制，本任务文档记录证据，不推送/合并。

- 输入代码版本03130cef9af343e0c5a080c94ab4f44e55227228；原main基准、分支、Worktree及业务范围不变。
- M03-UX-01：场地/日期切换局部更新，不重建页面骨架/时段区域；保留区域高度、滚动及焦点；最后一次查询获胜，加载/失败不能确认旧slot；保留确认、幂等、失败恢复。
- M03-UX-02：#admin统一校园服务总览，场地与空间/材料与证明同级分区；材料匹配仅在材料分区，不改变旧材料路由/申请逻辑、预约API及规则。
- 新增前端允许路径：dist/campus-services.js、dist/campus-services.css、tests/campus-services.test.mjs；仍允许dist/app.js、dist/booking.js/css、dist/styles.css导入、tests/booking.test.mjs及本任务文档。技术负责人统一维护，不改Auth/M04/首页/其他业务、后端、依赖或用户数据。
- 验收：本人真实浏览器正常动效与motion=off、375/800/1280、键盘、快速切换、受控慢响应/失败；检查节点/高度/scroll/focus稳定、迟到不覆盖、旧slot不能提交；正式校园服务→预约→查询→取消与原材料申请贯通；Python/JS全套、语法、首页桌面移动回归，然后独立QA精确SHA。注明自验/QA各自证据，不以自动测试替代实际页面。

- 基准：main `43b39fb40f658934d7e158cf0902902f20f27c2e`，Auth Lite PR #3已合并。输入：本提交项目/架构/协作基线、docs/design四份规范及PAGE_INVENTORY，PO本会话最新北京时间规则。
- 分支：feature/M03-BOOK-01-booking；独立Worktree：C:/Users/77259/Documents/SmartCampus-worktrees/m03-book-01-booking。保留正式main的文档改动、Proposal/output、全部旧Worktree、配置、数据库。
- 需求：M03-01 羽毛球场/讨论室各一演示场地；M03-02 可用时段；M03-03 可编辑选择与核对后确认预约；M03-04 我的预约；M03-05 取消/释放；M03-06 并发冲突、请求幂等、归属权限。
- 规则：Asia/Shanghai，北京时间日期/过去判定和展示，UTC数据库时间。今天起7个自然日，08:00–22:00固定60分钟，最后21:00–22:00；只允许尚未开始时段。confirmed→cancelled；重复取消幂等；已取消原创建key重放仍cancelled，新预约用新key。Student只读写自己的订单；Staff不新增预约管理。
- 允许路径：backend/app.py（仅M03接入）、新增backend/booking*.py、backend/tests/test_booking*.py；dist/booking*.js/css、dist/app.js（M03路由/入口/生命周期）、dist/styles.css（导入）；tests/booking*.test.mjs；README、Tasks及docs/tasks/M03-BOOK-01.md、docs/handoffs/M03-BOOK-01.md。不新增依赖；复用Auth Cookie/CSRF及设计令牌/组件。
- 写入归属：后端developer独占backend上述路径；技术负责人独占前端/文档，集成时顺序协调。独立QA只读精确提交，不自行改代码。所有源码编辑用apply_patch；不覆盖他人编辑。
- 排除：保护首页视觉/主体、Auth核心、M04 API/状态机、其他模块；只增量建表，不删除或自动迁移Mock/用户数据；无支付、学校接口、场地后台、测试UI、LLM/RAG新增；不推送/合并，不启新业务。
- 验收：两种场地查看/核对/确认/我的预约/取消闭环；两学生并发同slot仅一成功；同key重试不重复、异payload冲突、cancel重试及旧key取消后重放不占slot；未登录/Staff/跨学生拒绝；上海跨午夜/窗口/整点/过去时段；重启保留账户和预约；375/800/1280、键盘/焦点；Python/JS全套、Auth/M04闭环回归、首页/学习/行政保护；精确提交独立QA PASS，安全扫描，交付可运行预览/截图/SHA/限制。
- 回退：独立分支未合并，main不变；保留新增业务DB与旧配置，不逆向删表，恢复main服务即可。阻塞或范围变化才向PO报告。
