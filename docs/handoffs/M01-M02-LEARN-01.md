# M01-M02-LEARN-01 — 学习子系统交付记录

PO 本会话确认任务卡全部数据/北京时间/提交规则；基准 `176bbddd225b68d85290cf618025a54429c3f6da`。独立分支 `feature/M01-M02-LEARN-01-learning`，Worktree `C:/Users/77259/Documents/SmartCampus-worktrees/m01-m02-learn-01-learning`。完整子系统已完成本人浏览器自验与精确代码提交独立 QA PASS，待 PO 验收；不推送/合并，UNIFY/M05/M06暂停。

## 实现与代码边界

- `backend/learning.py`：增量建课程、选课、课表、作业、提交及seed记录表，显式本地初始化合成数据；SQLite事务/唯一约束保护一次提交/幂等；account_id归属、截止权威校验与北京时间日程聚合。
- `backend/app.py`：仅学习依赖及7个GET/POST路由注册，复用Auth Cookie/CSRF/最终身份校验。没有修改Auth核心、预约、报修契约或状态机。
- `dist/learning.js/css`：课程/作业详情、可编辑文本、直接确认、只读回执、课表/下一节/48小时提醒；只更新学习DOM、版本防旧账号/旧查询、未知结果快照重试、成功回执不被读失败覆盖、字段转义与键盘焦点。
- `dist/app.js`：学习路由/身份/生命周期挂接、学习业务期间禁止切换账户、学习Dialog关闭焦点兜底；`dist/styles.css`只作用域导入。未改首页模板/共享组件/令牌、旧model.js/Mock存储、M03/M04/行政逻辑、依赖。
- `backend/tests/test_learning*.py`、`tests/learning.test.mjs`：真实Auth/API、Store并发/时间/持久化、前端异常/跨账号/确认行为回归。

## 数据与接口

学生只读取本人已选课程及其作业/课表。提交请求仅request_id与text，由会话account_id确定学生，独立于旧repair_owner_id。每学生每作业一次成功提交，去首尾空白1–5000字符，拒绝NUL；截止前允许。student+request_id与student+assignment唯一，事务写入，回执本身就是状态源；同key同内容重放200（含后来截止后），初次201，异内容/新key重复/截止409。不评分/重提/上传/撤销。

GET `/api/learning/courses`、`/courses/{id}`、`/assignments`、`/assignments/{id}`、`/assignments/{id}/submission`、`/schedule`；POST `/assignments/{id}/submissions`。未提交本人回执返回null、未选课404、未登录401、Staff403；修改前端角色或传student_id不能赋予归属。写入沿用同源JSON/CSRF。

所有时间存UTC，日程按北京时间当日/周一到周日；下一课为最近尚未开始课程，临期为未来48小时（含上界）且未提交，逾期独立标识，提交后立即移出提醒。只读取M02SQL，不复制提交状态。

## 自动化证据

Python3.12与原锁定依赖：后端实施 Agent 执行完整 `python -m pytest backend/tests -q`，**290/290 PASS**，53.20秒、exit0（旧240 + Store40 + 真Auth HTTP10）。覆盖截止/48小时/午夜周界、两学生选课与回执隔离、Staff/未登录/CSRF/伪造owner拒绝、并发不同key/同key、同学生一次提交、截止后原key重放、SQLite重启、显式幂等seed及原Auth/M03/M04rows保持。

技术负责人执行 `node --test tests/*.test.mjs`，**121/121 PASS**（旧102 + 学习19）、exit0；`node --check dist/app.js`、`dist/learning.js`与diff检查通过。新增：提交双击保护/不可替换快照/422改正新key/409原回执/截止跨越/读失败/迟到版本/同账号过期重试/显式退出与新账号清缓存/实际M04身份回调/XSS文本转义，以及慢刷新和失败提交重叠后的加载状态恢复。

## 技术负责人本人真实浏览器自验

使用独立本机预览4214、全新合成账户/SQLite；没有读/复制旧私密YAML或真实Key。

1. Student learner：课程列表→数据库课程详情→关联关系模型作业→文本（含HTML字样）→Tab/Enter明确确认→只读回执。提交原文按文本展示，成功提示得到焦点；回执 `SUB-ec176c19fdb84e75870f413f620d840b` 保存，任务变已提交、从48小时提醒移除。
2. 服务进程重启并刷新，登录与回执保持；已提交筛选可重新查看同一原文、回执及时间，关闭返回可操作学习页。
3. 独立被忽略测试harness对学习路由注入1.5s慢查询/503读失败/真实创建后丢响应：现有数据和骨架保留，键盘刷新焦点保留；未知写入保留原文、readonly快照及“重试原提交”；原请求重试返回唯一回执 `SUB-90acf5cc967b46718dca96e7ea71b8aa`。故意使随后列表503，回执仍显示“作业已提交”，未重新创建。故障工具不进入正式源码/页面/提交；交付预览恢复标准backend.run。
4. Student切换learner2：数据库/交互设计选课区别于learner的数据库/系统分析，原已交关系模型显示为未提交，无前账号回执/草稿；Staff登入仅工作人员导航，伪造#learning仍显示Staff维修页，服务端权限另由HTTP测试证明。
5. M04：未配置在线Key时“下一步”失败保留原文，普通表单确认生成真实工单 `RP-ec01b0123a0e4094b53fac4533780fff`；Staff受理/完成必填备注，Student恢复后查已完成。仅复验失败退路与完整业务，不重新调用在线供应商，AI自动化/保存响应回归通过。
6. M03：校园服务→预约→明日08:00–09:00→核对确认→我的预约→确认取消；时段从占用恢复可预约，原插画/路由保留。Auth错误密码明确拒绝、切换账号结束会话、正常登录恢复导航。
7. normal与motion=off、375/800/1280学习页截图实际查看：移动单列、桌面双列，均无横向溢出；375回执可读、表单与按钮可用，Tab/Enter提交与关闭/筛选键盘检查。今日/本周、未提交/全部/已提交及暂无临期状态正常。
8. 只读main静态首页与当前静态首页，在1280/375比较h1、助手面板、任务面板、底部布局和像素签名的computed色彩/字体/间距/边框/尺寸，完全一致；截图保留home-baseline/current-{375,1280}.png，摘要home-comparison.json。独立隔离静态端口复验旧Mock学习筛选、任务详情/完成/撤销、课程展开，原功能保持；不操作用户原浏览器Mock记录。完成比较后临时服务器已停止。
9. QA发现慢刷新与失败提交重叠会锁住刷新按钮。修复后本人真实浏览器注入3s课程查询及无写入503提交：失败保留原请求快照，aria-busy恢复false，旧查询结束后可关闭详情并用键盘再次刷新成功。证据qa-fix-overlap.png；随后恢复标准服务。修复未更改业务接口或布局。

本机截图/布局证据位于被忽略 `backend/.runtime/`：learning-{375,800,1280}-{normal,off}.png、receipt-desktop.png、receipt-375.png、unknown-result-800.png、success-refresh-failed-800.png、student-two-isolation.png、m04-student-completed.png、browser-layouts.json。独立QA本人操作与上述负责人操作分开记录。

## 启动、保留、限制与回退

启动见README：在本任务Worktree使用既有Python3.12环境运行 `-m backend.run --port 4214 --db backend/.runtime/learning-preview.sqlite3`。本机合成账户仅存在被忽略local YAML与加盐哈希SQLite；配置/用户DB/运行时/截图/venv不提交。前端没有账户密码或密钥，新增请求/错误日志不记录正文。无新增依赖。

合成课表首次生成当周及次周，作业24/48/72小时截止，不随重启重新延长；过期后无后续课/临期是预期。后续新学生无自动选课，未建课程管理后台。一次提交后不可改/撤；未知结果/草稿仅内存，完全刷新后先查已交状态/回执，服务端唯一约束继续防重复。刷新以服务端时间重新计算，不做动态倒计时。首页仍沿用Mock与原视觉，UNIFY暂停；在线AI不因本次学习开发重新评测。

正式main及其未提交docs/Proposal/output保留，全部历史Worktree、配置、数据库保留。回退运行原main服务，不删除学习增量表/用户提交；分支精确提交保留，后续revert/集成需PO授权。

## 精确提交独立 QA 与交付门禁

- 实现提交 `8aa15098ef66910cfd6837b07d1e781c205d1a5f`；加载状态修复提交暨最终代码 SHA `0c7d733b1d16ca97c3f590fd59a2148d09731fa0`。交付记录收尾仅文档，代码证据以该 SHA 为准。
- 独立 qa_reviewer 对首提交自行运行 Python **290/290**、JS **120/120**及语法/diff/依赖检查；发现上述 P2，初审 FAIL。对精确修复提交复审 **PASS**，独立 JS **121/121**、语法/diff检查通过，扩展验证网络失败/422/409、旧查询与新查询重叠、原内容/request_id重试；原 P2关闭，无未关闭阻塞缺陷。
- 后端未在修复中改变，独立 QA 继承自身首审 Python290结果，没有在复审中重复运行。负责人本人操作真实浏览器；QA只读审阅截图/布局与首页比较证据，没有宣称自行操作浏览器。
- QA扫描两代码提交124个唯一Git blob，禁止路径与凭据模式均零匹配；私密YAML、数据库、运行时故障工具/截图及虚拟环境未进入Git。保护的Auth核心、M03/M04、共享设计令牌/组件与依赖零差异，任务Worktree干净。
- 当前未推送，GitHub CI未触发；上述均为本地实际测试。QA PASS不代表PO验收或推送/合并授权。最终文档提交将再核对为仅文档差异，等待PO一次验收。

## PO追加展示微调

基于0bb63d640cdd157a30cce835bc6080c553aebdb6，PO要求隐藏用户回执展示并增加学习插画。仅dist/learning.js/css、新增learning-illustration.js、既有学习测试及任务/交接记录改变。学生仅看“作业已提交”、北京时间及只读内容，隐藏回执编号并精简Toast/列表文案；服务端回执、请求快照、幂等与权限完全不变。

新增静态书本/日程/铅笔SVG继承现有设计令牌，固定占位168×108、800px为126×81、375px为84×54，装饰aria-hidden且不占键盘焦点。没有新增依赖、循环动画、其他模块或共享组件变化。

负责人本人在独立浏览器标签检查正常动效与motion=off的375/800/1280六种截图，无横向溢出；键盘已提交筛选→已有作业→只读详情，提交时间/原文保留、编号不展示，移动端详情可读。仅查询现有数据，不新提交、修改或删除用户作业。截图位于忽略的backend/.runtime/learning-polish-{375,800,1280}-{off,normal}.png及learning-polish-submitted[-375].png。用户正在使用的原预览标签未重新加载。

JS121/121、两个编辑/新增JS语法和diff检查通过；后端零变化，Python沿用前述独立290/290。独立QA复审当前精确提交后在对话报告；不推送/合并。

## PO标注：自动更新与课表插画

输入787ad8a55396a00413c21053e94a467573dc78ca。移除标题区英文编号和手动刷新按钮；原书本改为课表网格SVG，仅在课表标题行的今日/本周左侧展示，桌面112×72、手机84×54，使用原令牌和静态装饰属性。样式仅学习作用域，其他模块与后端零变化。

页面可见且Student时，每次读取结束30秒后重新GET；focus/online/visibility/pageshow恢复时重新读取。单个计时器，查询/提交期间不重叠自动读取；离开学习路由、隐藏、pagehide及身份改变取消计时器，版本防迟到响应/失效计时回调。自动更新仅patch学习主页面，不关闭详情、不覆盖草稿或执行POST；失败保留旧数据显示自动恢复提示，成功后清除提示，提交失败后仍重新安排读取。

负责人本人在独立标签normal/off × 375/800/1280检查六截图、无横向溢出，课表插画在筛选左侧、标题无插画/英文编号/刷新按钮；键盘Enter切换本周及打开详情正常。静态模式保持可见页面并等待32秒，前后草稿、textarea焦点、scrollY152.8及课表矩形完全相同，未提交；截图与观察JSON在忽略的backend/.runtime/learning-auto-*.png及learning-auto-observation.json。原用户标签、账户、配置、数据库未修改/重载。

JS124/124、语法/diff检查通过；新增3项自动更新测试覆盖单计时器/不写入、隐藏/路由/退出/恢复、读取失败恢复、草稿保留、防查询/写入重叠，以及慢读与未知提交失败后的原快照保留。Python后端及原测试不变，沿用独立290/290结果。独立QA将核查精确提交，结果在对话补齐；不推送/合并，UNIFY暂停。
