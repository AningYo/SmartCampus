# M03-BOOK-01 交付与验证记录

状态：实施完成，独立技术QA PASS，等待PO功能/视觉验收与后续推送、合并授权。UNIFY暂停，无新业务启动。日期：2026-10-10。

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
