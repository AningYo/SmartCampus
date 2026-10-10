# M03-BOOK-02 — 预约读取展示修复

基准main 176bbddd225b68d85290cf618025a54429c3f6da；独立fix/M03-BOOK-02-list-state，与学习修正分开。依据PO授权的产品核查PM-P2-03，范围见docs/tasks/M03-BOOK-02.md。不推送、合并；M05/M06和UNIFY暂停。

仅dist/booking.js/css及tests/booking.test.mjs：首次加载不显示假空；成功空数组才展示无预约。保留旧记录、读取中状态及失败可能非最新提示；恢复后清提示。account epoch及recordVersion防旧账号/旧查询恢复，身份改变清旧记录及加载状态。无后端/API/SQLite/Auth/预约业务、其他页面/令牌/依赖改动。

实施Agent完整JS113/113、语法/diff通过，新增11项慢读取、失败恢复、记录保留、错误结构及旧账号/请求边界测试。精确提交由负责人收尾并独立只读QA；Python代码/测试零变化，沿用已通过main基线结果，不宣称本轮重复运行。

负责人本人真实浏览器自验：专用localhost:4218服务、全新合成账号及测试数据库，无读/复制用户YAML/数据库。仅被忽略的故障harness把GET /api/bookings延迟3秒，校园服务→预约显示“正在加载预约记录…”而非无预约；成功空响应后显示无预约。键盘选次日08:00–09:00、核对、明确确认后创建BK-571a3296f7884245b1a6848e4bea7917。随后2秒延迟及503读失败：原预约一直可读，失败显示“可能不是最新”；恢复成功后清提示。打开取消核对、键盘确认取消后显示已取消，原时段恢复可预约。375/800/1280实际布局均无横向溢出。该浏览器旅程由负责人操作，独立QA只读审阅，不混称QA本人操作。

证据在忽略backend/.runtime/booking-list-first-loading.png、booking-list-failed-retained.png、booking-list-{375,800,1280}.png及booking-list-layouts.json。合成账号、密码、SQLite及故障harness均忽略且不提交，未接触原预览4208或用户数据库。标准预览方式仍README中的backend.run（仅此分支代码改变）；故障harness专用于内部自验。

限制：保留的信息可能已过时，最终取消/预约仍由服务端检验；该改动不增加预约自动轮询。回退使用main原代码服务，不删除配置、表或用户文件，保留全部Worktree。
