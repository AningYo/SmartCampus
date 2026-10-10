# M03-BOOK-01 交付与验证记录

状态：PO已认可三张插画效果，授权移动预约标题局部收尾、自验后推送并创建main PR，暂不合并。已有功能/视觉修正和精确ae278bc独立QA记录保留；本次不重复整套产品验收。UNIFY暂停。日期：2026-10-10。以下保留各轮修正和首轮交付历史。

## PR准备授权与移动标题收尾

### PR #4后续标注：插画移入场地按钮

输入dfbcadb0cc13606fc7a3ca460e37374f12d63c5c；该提交独立局部QA PASS且CI运行38056215041的Node22/24、Python3.12全部SUCCESS。PO随后标注两张预约插画缩小并放进对应按钮右侧，本轮替代原顶部切图展示。先补任务卡，修改booking.js展示结构、service-illustrations.css预约作用域及booking测试；旧装饰图标由本场地插画替代，名称与selected勾、aria-pressed、业务/API/patch逻辑保留。两图总是各在所属按钮内，无切换显隐、额外资源加载或循环动画；报修插画及M04逻辑不变。仍仅更新既有PR，不合并，UNIFY暂停。

本人真实4208截图及同资产GET只读4210观察端验证：normal/off各375/800/1280，无横向溢出、插画超出按钮或文字/勾重叠；图片分别72×46、80×52、96×62，两按钮等高。Enter选择场地后焦点保留且outline可见。连续切换逐帧shell/grid/时段按钮/场地按钮/插画/SVG引用全稳定；慢响应日期11→12最后仍12，查询期间0可用slot，旧响应不覆盖，panel高度964、scroll40保持。失败时明确重试提示，0可用slot、核对禁用，插画与焦点保留。浮点高度微差仅小于0.00004px舍入。没有业务写入、账户切换、在线AI调用或数据库/配置操作。

本轮JS102/102、原check六模块加booking/repair/service-illustrations语法及git diff --check通过。Python本地未重复执行（后端零差异），待推送后CI核验最终代码。独立精确提交局部QA随后执行，实际结论及最终SHA记录在PR #4；不将本人浏览器操作冒称QA操作。证据全部忽略：backend/.runtime/m03-card-{normal,off}-{375,800,1280}.png、m03-card-layouts.json、m03-card-{fast,slow,fail}-800.json。任务Worktree、所有用户文件及4208原服务保留，代码回退使用独立revert，不处理数据。

输入7cab3fd9ec2d7a479a28e50192d10bece01dcf3d，PO确认三张插画并明确允许推送现有feature/M03-BOOK-01-booking分支、创建main PR但不得合并。仅booking.js将标题两段包入span、service-illustrations.css在≤540px作用域中按短句换行且不拆句；桌面仍inline。不改插画尺寸、页面patch器、请求/写入/业务/后端或共享样式。允许范围已先补记任务卡。

本人同4208实际浏览器normal/off各320/375/390/800/1280局部自验：移动两行“给计划，”与“留一片空间。”，无孤字/横向溢出，两段均不溢出文本列；桌面两段inline。Enter连续选讨论室/羽毛球场后焦点正确，插画占位98×63/168×108/224×144不变，时段区高度差最大0.000122px舍入误差。实际375及1280截图本人已查看，证据m03-title-{normal,off}-{375,1280}.png、m03-title-check.json（忽略目录）。node --check booking.js、JS102/102和diff检查通过；Python本次未重跑，后端与此前240通过版本一致，PR CI将核验最终提交。独立局部QA与云CI待创建PR后记录，不冒称已通过。没有重新执行业务写入或在线模型调用。

## PO新增视觉授权：三张静态插画

输入e73aa7f4082fe119498bbef3243479d23814fb03，先补记任务卡范围。新增service-illustrations.js/css：手工轻量内联SVG，沿用浅绿设计令牌，球拍/羽毛球/场地、桌椅/书本/对话、寝室设施/工具统一风格，少量像素颗粒及阶梯细节。没有新依赖、图像请求或循环动画。booking介绍区同时保留两张矢量，固定占位只切换visibility；repair-pilot只改学生describeHTML，固定通用插画。styles.css只加作用域样式导入，app.js只给repair-pilot导入增加展示版本参数解决旧预览模块缓存，不改路由/回调/业务逻辑。

本人真实浏览器自验先于独立QA：正常及motion=off各375/800/1280，预约两图同尺寸98×63、168×108、224×144；学生描述图84×54、126×81、168×108，均无横向溢出，桌面靠右、移动不挡文本/控件。真实连续切换4次/组合，额外正常1280十次及375受控慢响应切换；GET只读代理逐帧记录两SVG/shell/grid/14按钮节点恒定、每帧唯一可见图与当前场地一致、图占位尺寸不变。慢请求结束后仍讨论室/date12、焦点date12。没有重建页面、异步图片闪白或新增位移动画；切换不同控件时工具主动滚入视野与查询导致跳动需区分。

真实键盘：正常Enter选择讨论室/date13；motion=off375 Enter选场地/date11/09点→核对，Escape后Dialog关闭、焦点回核对按钮，未确认写入。学生textarea Tab到下一步且焦点可见，Enter直接表单后无插画；返回描述保留原文并恢复固定图。独立localhost临时Staff会话只读查看，无学生描述表单/插画，随后退出此临时会话；用户127预览Student会话及业务记录保持。首页375/1280截图及相同#intent-form计算样式与原main基准一致，无插画泄漏。没有AI调用或业务创建/取消/状态更新。

本轮主负责人：node --check app.js/booking.js/repair-pilot.js/service-illustrations.js、JS102/102、Python240/240（42.12秒）通过。新增两项测试验证两张场地图均保留且切换零写入，以及维修图仅Student描述、核对/Staff不出现。后端、Auth核心、AI/工单接口、数据库结构、共享组件/设计令牌及首页模板零差异。

实际截图与脱敏采样留在忽略的backend/.runtime：m03-art-badminton-1280.png、m03-art-discussion-1280.png、m03-art-repair-{normal,off}-{375,800,1280}.png、m03-art-booking-{normal,off}-{375,800,1280}.png；m03-art-layouts.json、m03-art-frames-*.json、m03-art-switch-summary.json、m03-art-keyboard.json、m03-art-home.json。截图本人已查看。服务仍4208，用户旧页面请刷新加载新模块，未主动清空/刷新用户页面。此次仅装饰性展示；模型/业务能力和原已知限制不变。等待PO确认插画，不推送/合并，UNIFY暂停。

独立qa_reviewer精确ae278bcdf22170482a20a1664c526ab00d3ca3fc PASS：独立JS102/102、四个JS语法、diff/保护范围/装饰无障碍通过；只读审阅移动预约/报修与桌面讨论室/报修截图无遮挡，重新汇总七组原始frame，节点引用及可见图匹配全true，宽度偏差0，高度最大0.000030517578125px（浮点舍入，非布局跳动，原严格sizes_stable false需如此解释）。QA没有独立操作浏览器、读取私密配置/DB或调用在线模型；后端零差异所以本轮QA未重跑Python，本人本轮240与原独立240分开报告。技术PASS不代表PO视觉验收。

后续交付提交仅更新本任务文档，源码与ae278bc相同。Git全部提交树/对象扫描147个唯一tracked blob，禁止文件及凭据模式均0，不读取私密文件；配置/DB/运行时证据依旧忽略。已停止本人GET只读代理、关闭本人临时验证页并恢复视口；4208原进程42332保持监听，HTTP200；正式main43b39fb及原修改/Proposal/output/所有Worktree保持。回退本次插画可在获授权后恢复输入e73aa7f对应代码，无数据库或业务数据回退操作。

## 后续标注：查询区域文字闪烁

基于713ed26，5358d21为查询提示增加250ms延迟，快速响应不短暂显示文字；时段禁用/aria-busy仍立即生效，原48px区域高度保留，错误/重试不延迟。仅改dist/booking.js、tests/booking.test.mjs和本任务文档。QA对5358d21判FAIL：旧慢提示已出现后新查询仍继承queryFeedback；5693955在新查询update前清除该状态，新增慢→快切换回归。旧计时器、旧请求和跨账户回调均不能恢复提示，业务写入机制不变。

本人真实浏览器：正常动效800连续点击六个日期，逐帧均无短暂提示/重试按钮，节点稳定、区域高度变化0；慢4秒出现明确查询提示且0时段可点；503显示错误和重试，重试后14时段恢复、焦点date14、提示为空；motion=off375键盘切日期/讨论室后最终选择正确、焦点保留、提示为空。额外motion=off1280慢→快切换，旧慢文字清除，新查询逐帧文字为空，旧响应结束后仍date13/14可点/焦点date13，节点/高度稳定。记录均来自忽略目录的只读GET代理，不改业务API、不创建/取消数据；m03-flash-fast.json、m03-flash-slow-fast.json、m03-flash-fixed-800.png。本人已查看截图，实际操作与QA分开。

主负责人及独立QA均JS100/100、booking.js语法和diff检查通过。独立QA精确56939558b1f9773e19c6db02edaee7b90da9e0a0 PASS，用独立fake scheduler验证慢→快、过期timer/请求、跨账号及零写入；QA未操作浏览器/数据库/私密配置。本次小修后端/其他页面/CSS/依赖零差异，未重跑Python，沿用之前240/240。最终仅文档追加提交，代码与5693955相同。4208同预览仍运行；请刷新旧页面加载更新，不主动刷新或清空用户正在操作的页面。只读代理已停止，所有用户文件/配置/SQLite/Worktree保留；未推送/合并。

## PO前端复验修正（M03-UX-01 / M03-UX-02）

- 输入版本03130cef9af343e0c5a080c94ab4f44e55227228；页面修正提交93c7957939c32aaf7c70ff8a385d814c1db3df35，最终代码修复提交d6a63514809540618603a4942bbb4334e656442d。仍在feature/M03-BOOK-01-booking原Worktree，任务卡已先补记授权和新增允许路径。
- dist/booking.js/css：保留页面骨架、14个时段节点及区域高度，局部更新文字、选中状态和禁用状态；resource/date/version校验丢弃迟到结果；查询及失败期间不显示可提交旧时段。场地切换保留日期，失败明确重试；重试按钮收起后焦点回选中日期并preventScroll。确认快照、request_id、失败恢复和原业务契约不变。
- dist/campus-services.js/css、dist/app.js的adminPage及styles.css导入：统一校园服务标题和同级“场地与空间”“材料与证明”；仅材料分区显示原材料匹配和三个材料申请入口。原admin-query/admin-result、申请表单和业务handler保留。样式限campus-services-shell/booking作用域，无共享组件/设计令牌改动。
- tests/booking.test.mjs新增加载旧时段阻止、连续切换/迟到结果和失败重试；tests/campus-services.test.mjs验证分区、材料范围、原表单/入口和Mock边界。
- 本轮对后端、Auth核心、M04、model/intent、首页、依赖零修改。仅新增前端允许路径和本任务文档；材料申请仍是原有本地Mock，预约仍是原真实API/SQLite，未混合数据源。

### 本人真实浏览器自验（先于独立QA）

技术负责人通过Codex真实浏览器操作，同一个4208预览已更新静态前端。为保留用户localhost会话，在127.0.0.1:4208以现有studenttwo登录；未重置账户、读取用户私密YAML或清理任何数据。

| 检查 | 本人观察结果 |
|---|---|
| 校园服务/预约，正常动效及motion=off，375/800/1280 | 六组均无横向溢出；两个服务分区同级；固定14时段区域；正常页面进入动效保留，查询不再重启动效 |
| 快速日期/场地切换，慢响应乱序 | 六组均只呈现最后日期10/13与对应场地；加载时可点slot=0；shell/grid/14个button节点保持、区域高度变化0；最后选择后查询期间scroll变化0、焦点仍为最后日期 |
| 查询503与重试 | 保留选中日期及14个禁用时段，显示明确错误；旧结果不能确认；重试成功恢复新结果，收起重试按钮时键盘焦点回选中日期 |
| 正式校园服务→预约→查询→取消 | 键盘进入预约，讨论室10/13 08–09核对/Enter确认，BK-04be2d62886548cd85d38038858741c3；我的预约确认取消后已取消，同slot可预约 |
| 原材料匹配/申请及直接申请 | “实习需要在读证明”匹配→可编辑原表单→确认生成本地A2126待审核；直接成绩单入口和原类型/语言/用途表单正常，取消草稿正常 |
| 表单/Dialog与键盘 | 材料表单及预约Dialog在375/800/1280无横向溢出；Enter核对/确认/取消，Escape关闭预约核对后焦点返回核对预约按钮 |
| 首页375/1280 | 实际main基准和本轮截图布局保持；背景、字体、标题字号/行高/颜色、输入区域宽度/圆角computed样式一致；隔离账号/Mock记录不同保留，不以数据差异冒称视觉回归 |

慢响应/503使用被忽略.runtime内的GET只读代理4210，不修改产品API、增加正式测试入口或发送业务写入；真实预约和材料旅程均在4208完成。页面DOM采样记录高度、节点引用、scroll、opacity及焦点。正常页面进入动效结束后才采样查询（主内容opacity=1）；工具将跨行焦点目标滚入视野可能产生主动滚动，不能声称所有控件切换的总scroll为0，最后一次选择后的异步查询没有额外滚动。

自验发现重试按钮收起时焦点可能丢失，已在93c7957修复并实际复验。受控自验摘要backend/.runtime/m03-fix-observations.json、m03-fix-layouts.json；校园服务/预约normal及off六尺寸截图m03-fix-campus-{normal,off}-{375,800,1280}.png、m03-fix-booking-{normal,off}-{375,800,1280}.png；m03-fix-dialog-off-*.png、m03-fix-material-form-*.png、m03-fix-material-success.png、m03-fix-failure-375.png、m03-fix-home-*.png。全部忽略，不提交运行时截图/缓存。

### 本轮自动化、独立QA与交付边界

主负责人Python全套240/240，JS全套97/97；app.js/booking.js/campus-services.js语法及diff空白检查通过。Python包含Auth/M04和原M03并发、幂等、权限、时段与重启持久化回归；本轮没有重新调用在线AI，也不把首轮M04浏览器旅程冒称本轮重新操作。CI未运行（没有推送授权）。真实浏览器操作属于上述本人自验。

独立QA对93c7957首次判FAIL并复现两个P2：旧首次slot/list请求挡住新slot；较早资源刷新返回清空后来日期选择。d6a6351将资源发现loading与slot/list等待拆开，并保留刷新期间当前日期/场地，新增三条针对首次/刷新/晚选择的回归。本人额外真实浏览器复验：旧slot15秒、list18秒下切讨论室，新时段可键盘选择核对；资源刷新8秒期间选10/13/讨论室，旧刷新返回后仍为10/13/讨论室、14可点、焦点保留。摘要m03-fix-refresh-boundary.json；不将首次QA失败掩盖为首次通过。

按QA建议补齐证据：m03-fix-observations.json六组都有故障禁用记录，normal375补录实际innerWidth=375及恢复14可点/焦点date14/status空；m03-fix-dialog-clear-375.png显示清晰375预约Dialog，实际宽324、无横向溢出；m03-fix-material-record-clear-375.png显示已提交A2126编号/用途/成功历史；m03-fix-top-booking-375.png及m03-fix-top-layout.json记录scrollY=0、header底117.6/heading顶149.6、焦点非skiplink，初始页无遮挡。较早非零滚动fullPage截图的fixed header位置可能是截图伪影，不用它证明初始布局。

独立qa_reviewer最终只读复审d6a63514809540618603a4942bbb4334e656442d：PASS。独立内存事件模拟复现验证两个P2关闭；全JS97/97、三个模块语法、diff及保护范围检查通过。确认后端/Auth核心/M04/首页/model/依赖零差异，沿用该QA此前Python240/240独立结果，本轮Python全套由主负责人重新运行通过，QA未重复运行。QA亲自只读审阅上述清晰截图与六组记录，未操作浏览器、读取配置/数据库或修改文件。技术PASS不替代PO视觉验收。此代码提交之后仅追加README/Tasks/任务卡/本交付文档，最终SHA以Git和交付回复为准。

Git对象扫描覆盖main基准之后每个提交：禁止路径及密钥/私钥/token模式均0；不读取私密配置，未提交YAML、凭据、SQLite、虚拟环境或.runtime证据。只读故障代理4210及本人临时验证标签已关闭；正式4208预览继续运行，未清理Worktree或数据库。

预览地址仍http://localhost:4208/#admin，学生登录进入校园服务；正常动效默认启用，?motion=off可关闭。仅新增合成的自验取消预约及本人隔离Mock材料记录；保留用户已有记录、配置、SQLite、Worktree、正式main未跟踪文件。main仍43b39fb40f658934d7e158cf0902902f20f27c2e。回退可使用修正前代码或main服务，保留全部数据，不删表/硬重置。原固定场地、7日窗口、材料Mock、未知失败快照仅内存等限制不变。等待PO只复验两项修正，未推送/合并，UNIFY暂停。

## 首轮技术交付历史（随后PO前端验收未通过）

## 精确基线和范围

- main基准：43b39fb40f658934d7e158cf0902902f20f27c2e。
- 独立分支：feature/M03-BOOK-01-booking。
- Worktree：C:/Users/77259/Documents/SmartCampus-worktrees/m03-book-01-booking。
- 功能提交：e59f38dc04af9bd0c065001542054fdf5cd99b05。
- 修复及独立QA代码提交：7ab4d2e98023ea43fe3ba387891d9d25b787bd2c。随后只追加README/任务状态/本交付记录；最终SHA以交付回复和Git为准，代码与此精确QA提交相同。
- 代码路径：backend/booking.py、backend/app.py、backend/tests/test_booking.py；dist/booking.js、dist/booking.css、dist/app.js、dist/styles.css；tests/booking.test.mjs。
- 文档路径：README.md、docs/Tasks.md、docs/tasks/M03-BOOK-01.md、docs/handoffs/M03-BOOK-01.md。
- Auth核心、M04代码/API/状态机、旧model/intent、设计令牌/共享组件、首页及依赖锁定均零差异。app.js只接入M03路由、校园服务入口、身份生命周期、写入中切换保护及预约Dialog焦点恢复；现有行政表单/业务不变。styles.css只导入M03作用域样式。

## 可运行预览与启动

已启动 http://localhost:4208/?motion=off#booking 。正式入口：统一登录→校园服务→预约场地。两场地各一个演示资源；不向Mock模式新增伪持久化预约或测试入口。

预览使用本任务独立、被Git忽略的backend/config.local.yml及backend/.runtime/m03-preview.sqlite3，不复制、读取或改写用户旧私密YAML/数据库。student、studenttwo、staff为随机密码的合成开发账户；本机查看backend/.runtime/m03-preview-accounts.txt，凭据不进入Git/网页。当前浏览器已登录student。

使用既有Python3.12虚拟环境或按原requirements.txt安装，在本Worktree运行：

```powershell
python -m backend.run --port 4208 --db backend/.runtime/m03-preview.sqlite3
```

新环境按README Auth Lite说明显式初始化账户，不覆盖已有本地配置。此隔离预览未配置在线AI Key，M04普通表单可用；在线AI代码及测试保持，本次M03验证没有重新调用DeepSeek，不将旧在线验证算作新调用。

## 接口与持久化

| 接口 | 行为 |
|---|---|
| GET /api/booking-resources | 已登录账户读固定羽毛球场/讨论室，不暴露预约者 |
| GET /api/booking-resources/{id}/slots?date=YYYY-MM-DD | 服务端北京时间窗口/可用性；省略date使用服务端今天 |
| POST /api/bookings | Student确认写入request_id/resource_id/start_at；201新建、200重放 |
| GET /api/bookings | 当前Student自己的预约 |
| GET /api/bookings/{id} | 当前Student详情；跨学生404 |
| POST /api/bookings/{id}/cancel | 空JSON，当前Student取消；重复200 |

复用Auth Lite HttpOnly Cookie、服务端角色及CSRF。未登录401，非Student订单操作403；时间/字段非法422，抢占/不同内容同key/已开始409。未知API错误保持既有行为；legacy grants测试不注册M03，GET404、POST405，不能通过旧测试会话预约。

SQLite只增量创建bookings及索引，UNIQUE(student_id,request_id)及confirmed活动slot部分唯一索引。创建、取消在BEGIN IMMEDIATE事务中，抢同slot仅一成功；同key不同payload409。重放先查原记录，cancelled旧key不会重新占slot，重新预约用新key。所有权来自服务端账户ID，拒绝前端传owner。保留已有auth/repairs/history数据。

业务窗口今天起7自然日，每天08–22的14个60分钟整点时段，最后21–22；未来开始才可创建和取消。日期、过去判断及页面均Asia/Shanghai，DB/接口UTC。Windows服务端用命名Asia/Shanghai的UTC+08:00处理当前窗口，无新增tzdata依赖；页面Intl显式指定Asia/Shanghai。

## 自动测试及独立QA

| 检查 | 观察结果 |
|---|---|
| Python全套pytest backend/tests -q | 240/240（原203+M03 37）；主开发与独立QA均运行 |
| JavaScript node --test tests/*.test.mjs | 89/89（原82+M03 7）；主负责人及独立QA均运行 |
| node --check app.js/booking.js、Python AST、pip check、git diff --check | 通过 |
| 精确7ab4d2e独立QA | PASS；后端全套在e59f38d运行，至7ab后端零差异，JS最终89重新运行 |
| CI | 未运行；本任务尚无推送/PR授权，不能报告云端CI通过 |

回归覆盖两资源、上海跨午夜与第7日边界、最后时段、整点/时区、过去拒绝；不同学生/Staff/CSRF拒绝；同key并发、同slot并发、取消与抢占事务、重复取消、旧取消key与新key；SQLite重启及原数据兼容。前端覆盖读取/核对无写入、双击单写、未知失败保留key、成功后刷新失败仍成功、冲突需重选、取消需确认、身份及迟到响应。

独立QA发现M04会话刷新到另一账号时，实际app回调未清M03旧记录/未知提交快照。7ab修复同步bookingUI.setIdentity；新增测试执行真实app回调结合预约控制器，验证A→B→null清缓存且不写旧请求。独立QA复现并关闭该缺陷。QA未独立操作浏览器或在线模型，以下浏览器证据由主负责人提供；技术PASS不是PO验收。

## 实际API与浏览器证据

- 本任务4208真实HTTPX两学生并发抢讨论室10/16 08:00，响应[201,409]。验证401/Staff403/CSRF403/跨学生404、同key200、异payload409、非法字段/窗口422、重复取消200、取消key重放保持cancelled、新key重订及释放。脱敏摘要backend/.runtime/m03-live-smoke.json。
- Student键盘选羽毛球场10/11 09–10→核对→确认，BK-1712c4505a2543039d9f10fb53cbbb14；取消后原slot释放。
- 讨论室10/11 10–11确认按钮双击，BK-5d5dad3e84804d759ea183008e505413；SQLite该slot仅一条confirmed记录。
- studenttwo登录后“我的预约”为空，共享时段仍显示10/11 10–11被预约，但不显示student资料/订单。切回student，原记录保持。
- 重启本任务4208服务，保留同SQLite；原Cookie仍登录，四条预约（1confirmed/3cancelled）及原M04 completed/history仍保留，没有重复初始化重置账户。
- M04普通表单创建RP-63e683de316e4f5ea2851a7b23151310；账号切换Staff受理→完成，再切Student查看同工单三条pending/working/done历史，无Staff操作暴露。使用合成电话/描述，不触碰用户旧工单。
- 375/800/1280页面及Dialog截图/DOM尺寸核对无横向溢出；日期/时段/核对/确认/取消Enter操作，Escape关闭核对后焦点返回核对按钮。视口测试后reset。
- 首页375/1280 computed样式与正式main静态页面一致（字体、字号/行高/颜色、入口宽度/圆角、背景）；截图布局保持。不同隔离数据的记录数量差异不是视觉重设计。
- 学习已完成/全部筛选、任务详情、完成→撤销恢复原状态及课程展开通过；行政原服务入口保留，新增预约卡之外没有业务变化。独立端口Mock数据不影响用户已有localStorage。

本机截图全部位于被忽略backend/.runtime：m03-final.png；m03-success-{375,800,1280}.png；m03-dialog-viewport-{375,800,1280}.png；m03-student-isolation.png；m03-m04-regression.png；m03-home-{375,1280}.png及m03-baseline-home-{375,1280}.png。尺寸/样式摘要m03-browser-evidence.json。截图/运行时缓存不提交Git。

## 安全扫描、保留与限制

对基准之后每个提交的全部Git树和唯一文件对象扫描密钥/私钥/token模式及禁止路径，未发现凭据模式、私密YAML、DB、虚拟环境、运行时文件。只读取Git对象，不读取用户私密配置；实际忽略规则覆盖本任务配置/合成凭据/SQLite。没有新增依赖/学校连接/支付/场地后台。

正式main仍43b39fb，保留原docs/Tasks.md、S1-M04.md、S1-UI-01.md本地修改和未跟踪Proposal/output，以及所有旧Worktree、配置、数据库。此任务tracked工作区交付时干净，ignored运行数据保留；未推送/合并。

首轮固定资源，不自动把过往confirmed改状态；开始后不可取消。未提交选择及未知失败快照仅内存，完全刷新后先检查“我的预约”；不自动重试换key、不自动回退Mock。预览是本地演示，不是校园上线服务。

回退：main未变，切回原main服务即可；保留本任务Worktree与SQLite新增表/全部数据，不删表、不硬重置。后续若已合并，代码revert与集成仍须PO授权，无逆向破坏数据迁移。
