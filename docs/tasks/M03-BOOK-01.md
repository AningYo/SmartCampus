# M03-BOOK-01 — 场地预约业务切片

状态：首轮PO验收及后续修正历史保留；插画ae278bc独立QA PASS，PO已认可三张插画效果并授权移动标题局部收尾后推送/创建main PR。标题正常/off 320/375/390/800/1280本人实际自验及JS102通过，待精确提交局部QA和PR CI。未获合并授权，UNIFY暂停。

## PO补充授权：前端验收修正

- PO最新标注（输入dfbcadb0cc13606fc7a3ca460e37374f12d63c5c，PR #4）：两张预约插画缩小后分别放入对应场地按钮右侧，替代顶部切换展示；保留选中标识、可访问名称、稳定节点及全部业务逻辑。允许路径仅dist/booking.js、dist/service-illustrations.css、tests/booking.test.mjs及本任务/handoff文档。正常/off 375/800/1280、连续切换及键盘局部自验、JS/语法和独立精确提交QA后更新既有PR #4；既有推送授权有效，不合并，UNIFY暂停。

- PO已认可三张插画，授权移动预约标题局部断行修正（输入7cab3fd9ec2d7a479a28e50192d10bece01dcf3d）：仅dist/booking.js标题标记、dist/service-illustrations.css移动作用域规则及本任务文档；不改插画尺寸/业务。局部normal/off移动浏览器自验及必要JS检查后，允许推送现有分支并创建main PR、检查CI；无需再次整套产品验收，仍禁止合并，UNIFY暂停。

- 新增局部视觉授权（输入e73aa7f4082fe119498bbef3243479d23814fb03）：羽毛球场、讨论室、寝室报修三张统一浅绿/低饱和静态SVG，少量像素颗粒/阶梯细节。预约介绍区按选中场地切换，两个SVG同时保留同尺寸占位，仅显隐变化；学生报修描述区固定通用插画，不跟AI结果变化。桌面靠右、移动缩小，业务阅读优先，无新依赖/循环动画。
- 新增允许路径：dist/service-illustrations.js、dist/service-illustrations.css；dist/booking.js/css的介绍区；dist/repair-pilot.js仅describeHTML展示，dist/styles.css仅导入作用域样式；tests/booking.test.mjs及现有报修UI测试的展示边界验证；本任务卡/Tasks/handoff。M04显示层是PO本轮明确新增授权，AI/确认提交/工单/Staff逻辑不得改；保护首页、共享组件/设计令牌、后端及全部用户数据。
- 自验：正常及motion=off、375/800/1280、连续场地切换稳定占位/节点/焦点、键盘；学生描述区插画固定，表单/成功/Staff不出现插画；语法/原JS全套及精确SHA独立QA，更新同4208预览后等待PO插画效果确认，不推送/合并，UNIFY暂停。
- 预览交付适配：dist/app.js仅给repair-pilot模块导入增加本次静态展示版本参数，避免浏览器沿用旧模块；不改应用路由、回调、Auth或业务代码。实际4208服务已返回新模块，原预览浏览器普通刷新仍缓存旧描述区，独立禁缓存验证端已确认新SVG。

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
