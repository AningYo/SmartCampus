# LEARN-QUIZ-UX-01 整批交付

更新至2026-10-13。功能冻结审查对象 `6873356047cd6bfa6dc693bbf12e74646014df48`（业务代码与087c778一致）；新增完整Python **696/696**，最新独立QA重点范围 **PASS、无开放P1/P2**，独立JS **362/362**、测验Python30/30、13PNG哈希、种子数据保护、管理员加载、刷新及响应式通过。实际操作、截图审阅、复用和未运行项见 [冻结独立QA](../reviews/2026-10-13/QA-LEARN-QUIZ-UX-01-FROZEN.md)。本次只归档证据，等待PO一次整体验收；未推送、创建PR、合并或发布。整轮范围见 [提交准备](LEARN-QUIZ-UX-01-SUBMISSION.md)，下文按版本保留历史证据。

基准 `731bfd97d96abf38454aecc76c86d853f719bd30`；首轮源码精确提交 `18a6528ade35bef0e1097f04b0b4d5929e6a9327`，首轮归档HEAD `67864157a8e8ca1093277e90d5defb391201481a`。页面反馈工程QA源码为 `26dc8a59673bd94e1aa2a1d5aa86ebc809af4cf6`；后续视觉、课程演示题、刷新图标及加载修复推进至当前源码087c778，追加登记见文末。不能将下文首轮卡内答题记录当作当前设计：确认开考后进入独立考试页。最终含文档交付HEAD由交付消息给出。分支 `feature/LEARN-QUIZ-UX-01-assessment-transactions-motion`，独立Worktree `C:/Users/77259/Documents/SmartCampus-worktrees/learn-quiz-ux-01-assessment-transactions-motion`。正式main仍 `9bb65415acda234e35039dca582f6f35992bd318`。

## 可运行预览与启动

- 统一预览 `http://127.0.0.1:4238/#home`；关闭动效 `http://127.0.0.1:4238/?motion=off#home`。学生完整测验 `#assessment`，教学管理员 `#assessment-admin`，事务 `#progress`。
- 2026-10-13冻结补查收尾时，4238原服务已无监听；负责人用原忽略启动脚本、同一quiz-preview.sqlite3和Cookie在后台重新启动，确认application startup complete及127.0.0.1:4238监听。未换库、复制配置或清空记录；启动日志为backend/.runtime/frozen-preview-4238.stderr.log。QA4244隔离服务已无监听，其他预览不停止。
- 当前使用独立 `backend/.runtime/quiz-preview.sqlite3`、独立 Cookie；QA 使用另一份 4240 库/Cookie。不复制原用户数据库，不与旧预览混用会话。现有本地 Auth YAML 仅由服务端 loader 在内存读取，未复制或提交；初始化幂等，不重置已有密码、班级或记录。
- 为本批隔离预览配置了合成 Student、另班 Student、显式 academic_admin；测试凭据仅留在被忽略的本地启动脚本，未写入此文档或前端。旧无班账号须沿用管理员关联班级流程，不默认猜班级。
- 预览测验参考评分明确为免费固定回放；首页旧业务解析也用免费回放。均未向供应商发请求，不能视为在线模型质量验证。普通真实 API/SQLite、权限/CSRF/幂等/人工操作照常运行。

本机重启隔离交付预览（先核实并停止本脚本拥有的 4238 进程，不影响任何旧预览）：

```powershell
Set-Location 'C:/Users/77259/Documents/SmartCampus-worktrees/learn-quiz-ux-01-assessment-transactions-motion'
& '../reg-class-profile-01-registration/.venv/Scripts/python.exe' backend/.runtime/preview_quiz.py
```

该脚本与演示凭据/库是本机忽略的运行资料，保留在本 Worktree，不作为可移植源码。独立新环境使用已有依赖和 `python -m backend.run --port <独立端口> --db <新的独立库>`，由原安全机制显式配置本机 Auth/YAML；默认不接新在线评卷供应商。禁止为启动便利复制真实密码或 API Key 到 Git。

## 实现范围和接口

| 范围 | 文件与结果 |
| --- | --- |
| 测验实体与 API | `backend/assessment.py`、`assessment_api.py`、合成种子；三题型、实际班课/分组绑定、版本冻结、一次 attempt/最终提交、服务器时钟与草稿、评分历史 |
| 参考评分 | `backend/grading.py`；严格 JSON/题目/分值/rubric 依据校验，失败待评，显式请求和人工复核；兼容现有 HTTP 适配器的独立预算守卫，默认关闭 |
| 首页本人测验 | `backend/assessment_home.py`、`unify.py`、`app.py`；服务端本人对象匹配、日期/范围/动作，查询不写入，拒绝 AI 代答；未宣称开放语义或在线识别达标 |
| 学生/管理员页面 | `dist/assessment.js`、`assessment-admin.js`、`assessment.css`；同卡与全页共用 attempt，保存/冲突/未知/超时/只读结果，显式管理员管理入口 |
| 我的事务 | `dist/transactions.js/css`；预约/报修/材料/学习四种独立结构、字段、筛选、空态和失败恢复，共用本人 API 与原领域操作 |
| 衔接和动效 | `dist/app.js`、`unify.js`、`learning.js`、`motion-tokens.js`、`styles.css`；入口/提醒/路由/动画生命周期。`booking.js`、`repair-pilot.js`仅暴露原详情及冷入口/关闭保护，不重写业务 |
| 验证与输入 | 新增测验/评分/首页/事务/动效测试，必要预约回归；本任务卡、PM v1.0、设计清单、QA 和交付文档 |

Student：GET `/api/assessments`、`/{id}`；POST `/{id}/attempts` 显式开考；GET `/api/assessment-attempts/{id}`；POST/PUT `/{id}/draft`，POST `/{id}/submissions`。管理员：`/api/academic/assessments` 创建/读取/修改、`/{id}/publish`、`/close`、`/versions`；`/api/academic/assessment-attempts` 本人授权管理答卷、`/{id}/ai-reference`、`/review`、`/publish-result`。现有 GET/POST 适配器使用同 handler 的 POST 别名，复用原 Auth/CSRF。

学生首考由服务端记录；有效截止取首次开始加限时与发布截止的较早者。保存带 expected_version，跨窗口冲突不静默覆盖。最终提交带原 request_id、版本和固定答案快照；已成功原请求可在截止后重放，非成功新提交在超时后拒绝。每学生每系列仅一次 attempt，发布新版本不创建重考。关闭停止新开考，既有 attempt 仍用原有效截止。客观分不可人工改写，多选全对否则 0；简答参考分未复核不发布为成绩。

## 数据兼容与回退

仅增量创建 `assessments`、`assessment_admin_requests`、`assessment_attempts`、`assessment_start_requests`、`assessment_events`、`assessment_grading_requests`、`assessment_seed_ledger` 和本人索引。复用现有账户/班课外键，不修改旧学习/预约/维修/材料/Auth 表。attempt、系列、提交 key 有数据库唯一约束；写入事务与版本检查保护并发。

两份合成 seed 绑定现有 CSIT881/CSIT883 与实际演示班/分组；北京时间开放固定 2026-10-12 08:00，截止分别 10-22/10-24 22:00。只在显式本地演示初始化与已有教学管理员条件下补缺失；账本防重启覆盖，既有管理员编辑不重置，时间不随启动漂移。展示均标合成，不冒充源课表作业或学校成绩。换班保留已开始 attempt 和原事务历史，不开放旧班新考。

回退保留本任务 Worktree、数据库和上传，切回独立基准 Worktree/原预览服务；不硬重置、不删表、不删除新答卷/历史、不执行数据库降级。将来接入既有库前须先做一致性备份并在副本验证；本轮实际旧数据兼容使用自动测试的保留旧记录数据库验证，未迁移真实用户库。全部既有 Worktree、主目录 Proposal/修改、配置和数据库保留。

## 检查结果与证据归属

负责人最终源码检查：Python **694/694**（完整 `python -m pytest backend/tests -q`，180.18 秒）；JS **341/341**（完整 `node --test tests/*.test.mjs`）；9 个修改 JS `node --check`、Python compileall、git diff --check PASS。日志在 `backend/.runtime/final-python.log`、`final-js.log`，不提交运行缓存。首次误用 unittest 从 backend 目录发现包导入错误，已纠正为项目根目录 pytest；不把错误命令当产品测试失败或隐去。

| 实际页面旅程 | 操作者及证据 |
| --- | --- |
| 创建并发布三题 → 首页匹配/明确开考 → 保存 → 全页 → 刷新/服务重启恢复 → 核对提交 → 免费参考 → 人工复核公布 → 本人只读 | 负责人在 4238 完整操作；同 attempt/有效截止/答案恢复，公布 95/100，`root-grade-published-final.png`。独立 QA 在 4240 另建测验并完整操作，公布 90/100，`qa-student-submitted.png`、`qa-student-published.png` |
| 计时与卡/全页往返，跨班隔离 | QA 实际聚焦简答 31 秒，倒计时更新而输入/焦点不变，未保存答案跨卡保留后真实保存；另一班查询本人同名测验为空。权限/版本/超时/并发/未知/失败由独立 API/临时 SQLite 测试补充 |
| 预约 → 核对提交 → 首页/事务同记录 → 冷详情/取消 | 负责人 4238 实际创建讨论室并取消；QA 4240 独立创建羽毛球、冷页取消核对与明确取消。关闭后原记录焦点/筛选搜索保留，`qa-cold-booking-cancelled.png`、`qa-modal-close-after.json/png` |
| 报修原流程 → 事务详情 → Staff 受理/完成；材料申请 → 事务详情 → Staff 备注退回 | 负责人在 4238 实际操作合成记录，原历史/状态机/API保留；`root-m04-completed.png`、`root-material-returned.png`。该两项不是 QA 本人 UI 操作，QA审查原领域接入及回归测试 |
| 首页/测验/事务 375、800、1280，正常及 motion=off | 负责人实际采样截图与 computed 数据，输入/主按钮清楚、无横向溢出、相同视口导航坐标稳定；`root-home-layouts.json`、`root-quiz-transactions-layouts.json`、`root-transactions-final-layouts.json` 与对应 PNG。QA 独立审阅手机/桌面图及最终 JSON，不冒充 QA 全宽度操作 |
| 管理员发布版本三宽度及键盘 | 负责人实际 375/800/1280 正常动效核对冻结表单，`root-assessment-admin-layouts.json` 与三图。业务闭环使用 Enter/Escape；QA 正常动效快速 learning/服务/事务切换无旧页回弹 |

截图及 JSON 位于本 Worktree `backend/.runtime/verification/`，只含合成业务资料。冻结首页样式截图/字体颜色/间距与原 B 设计保留；13 PNG 直接对照原主目录导师素材与 manifest，**13/13 SHA-256 一致**，`root-avatars-hashes.json`。头像显示代码、设计令牌、Auth 核心、旧 learning 后端和 HF 冻结样本与基准均无差异。无新增依赖。

闭环修复：服务端首页真实 QZ 前缀；事务冷预约详情缓存；取消成功 modal 关闭；二级确认保留原 opener、关闭后异步 focus 失效；预约区与行同类造成网格挤压已限定 article。负责人自验后修复，独立 QA 对精确源码/相关测试/实际操作或截图分别复核，当前无开放 P1/P2。完整独立报告见 `docs/reviews/2026-10-12/QA-LEARN-QUIZ-UX-01.md`；QA最终全 JS341，独立全 Python693+后端增量10的不同测试覆盖映射694，未声称独立完整重跑694。

## PO 页面反馈整批修正 LQ-08–15

### 最新页面恢复与快速检查（2026-10-13）

PO报告无法显示并授权快速测试。根因是d287667的刷新图标模板改动：assessment-admin.js pending状态用单引号HTML包住插值，内部label引号造成SyntaxError；app静态导入该模块，导致整个入口无法加载。改为正确模板字符串，保留刷新图标、未知原key/动作/警告内容。新增所有dist JS的实际Node语法检查回归，避免某个非当前路由模块阻断全站加载。

完整JS **362/362 PASS**，含所有浏览器JS模块语法；相关Python assessment/API/home **43/43 PASS**。日志quick-display-js.log/quick-display-python.log。旧刷新测试把可见文字当按钮存在判据，已改核对原action、aria-label和失败后仍可用；旧默认种子测试固定只2条，已改验证重放前后ID不变，并新增真实关联课程覆盖、未绑定Project等待真实关联、关闭发布/重启草稿与截止保护。新增测试初版把已有inactive Project关联用INSERT模拟导致唯一约束失败，改为启用原关联后通过，未改应用规则或用户数据库。

负责人使用新临时tab、现有4238会话只读实际查看首页、学习、校园服务目录、预约、我的事务、个人资料、课堂测验：课表/时段/资料/新增答题作业列表成功返回，事务刷新icon实际点击读取正常，浏览器error日志空；normal及motion=off页面均加载。没有新开考、提交/取消事务或修改用户资料。恢复截图backend/.runtime/verification/quick-display/recovered-learning.jpg；未强制刷新用户原页面，临时tab关闭。此轮是快速修复/负责人验证，未重跑完整Python/全面响应式矩阵或新增独立QA，未调用供应商、未推送/合并。

**最新快速背景LQ-16**：PO随后要求学习/校园服务目录/我的事务采用首页同浅绿色主题渐变及大颗粒像素，仅纹理不同。已只改page-scenery.css及三种静态SVG，取代这三页的旧不同色浅渐变和小边缘mask，首页保持。按PO明确要求没有新增测试或QA，供本人实机查看；下述完整自动/实际验证和独立QA对应精确26dc8a5交互版本，旧背景截图不作为最新背景通过证据。最新HEAD另由交付消息给出。

**快速卡片LQ-17**：随后事务提示改玻璃拟态/待处理事务，三幅指定装饰改像素SVG；首页材料初选改引导+三选择卡、去空白双线；学习可点击列表圆角hover过渡；删首页本人真实数据尾注。只改展示/必要条件class及本卡允许的前端路径，原动作字段/控制器/数据/13PNG保持。按PO要求未跑测试/新QA，不能沿用下述26dc8a5作为此轮视觉版本通过声明。统一4238预览刷新查看；未推送/合并。

**LQ-18/19快速补充**：个人资料同浅绿色大颗粒背景；首页事务分类上留20px；全系统读取刷新采用小号像素icon，保留可访问名称/title及原动作，写入按钮不变。20门原课程各准备两份固定合成答题作业模板（40份/80题，单选+多选），在学习页“课堂测验”入口复用答题；实际分发须绑定真实活动课程及关联班级。用原库重启后只读登记：19门关联课程生成38份，CSIT999/Project原本没有班级关联，题目已备好但不伪造关联分发，管理员关联后下次初始化补齐。固定开放2026-09-07、统一截止2027-01-10 23:59:59（服务端UTC存储），限时20/10分钟；不随重启滚动延长。稳定course hash系列ID，INSERT OR IGNORE只补缺失，不重新打开关闭的种子/覆盖管理员编辑/重置已有答卷；只local bootstrap且显式已有教学管理员。自定义课程补通用流程演示题，不冒充教学原题；无班/无关联课程保留原规则。没有新增表、AI调用或依赖。本次用原quiz-preview库重启4238使种子生效，原配置/用户记录/上传保留；启动日志记录服务正常，只读计数不是测试或QA。按PO要求未运行测试/浏览器自验/新QA，不能沿用26dc8a5结论。回退旧源码保留新记录及库，不反向删答卷或自动重考；待PO实机查看。

沿当前独立分支，自首轮归档67864157推进源码0be7815及最终视觉收尾26dc8a59673bd94e1aa2a1d5aa86ebc809af4cf6；任务卡v1.1/设计v1.2登记允许路径。root维护共享文件，专门UI/UX设计师实际审阅18张最终截图并给出页面规范，领域工程师实施assessment/learning/booking/transactions，独立QA单独审查精确源码。未更新main或引入费用/依赖。

- 首页明确开考后进入独立考试页，首页仅概览/继续/最后草稿入口；同attempt、答案、截止、原key。补计时跨截止时概览徽标/提示/入口同步，计时不重建答题输入。
- 六类首页卡片统一阅读层级、标题小图标、间距、字体、hover/focus和原位核对/回执；原控制器不复制。材料首页已有草稿时只显示一段已整理提示，原文及缺项/错误仍保留。
- 学生身份卡分层、多列与联系资料带，Staff保持身份卡；原PNG完整contain。全站UI移除地区/时区强调字样，Asia/Shanghai/UTC、手机号校验及用户原文不变。
- 课表按服务端范围分日、七色星期签名；周视图七天单列且无临期侧栏、当前日唯一浅框及“今天”。今日仍保留下一节/临期信息，首页查询不补范围外日期。
- 全部非首页改浅双色渐变及稀疏静态8-bit边缘消散，旧物体轮廓退出；首页天空/command/导航不改。
- 完整场地页重新整理资源/日期/时段/记录，日期筛选、本人预约及事务预约共享星期签名；真实羽毛球/讨论室类型对应compact图标，未知类型不猜。保留原插画、7天/14槽、确认/取消/key及focus保护。hover浅于选中，阅读记录不设hover。
- 事务“分组概览”改“全部”，筛选值及返回状态保持。

本轮没有后端、数据库迁移、默认PNG、共享设计令牌或包依赖差异。13原PNG与正式来源目录逐文件SHA256及manifest一致。原所有Worktree、main已有未提交文件、配置和用户库/上传保留。4238和weekday.js返回200；此次仅前端更新，不重启用户预览或强制刷新正在填写的页面。

### 负责人本轮实际验证

隔离4240库/Cookie，所有本轮写入仅合成测试账户；未对4238用户页面执行刷新/写入。免费回放不是在线语义评测。

| 区域 | 本人实际操作与结果 |
| --- | --- |
| 独立考试 | 首页真实匹配项目管理第1组演示测验→确认开考自动进入#assessment→选答案并保存21:58→回首页只概览。超过原22:07截止后进入考试草稿，答案仍选中、保存/新提交禁用、未自动交卷；不重设截止/attempt |
| 首页六类 | “今天有什么课”真实返回10/12三条源时段、375/800/1280无溢出（home-today-query三图）；作业填写/预约明确时段核对/报修可编辑/英文材料核对/本人预约进度各实际打开。此轮不重复提交未改变的作业/报修/材料业务。原完整业务证据及本轮全回归分别登记 |
| 场地与空间 | 周六10/17讨论室09–10选择→核对→真实确认→回执与记录同星期签名；详情自动focus关闭、Esc回opener；明确取消→modal关闭、已取消回执并释放时段。周日日期Enter选择正常 |
| 事务预约 | 合成羽毛球/讨论室记录呈对应类型小图标、日期/星期/起止分层；“全部”和预约分类正常，375实际无横向溢出 |
| 学习 | 周视图7日含周末真实空态、今天唯一高亮、无侧栏；375/800/1280实际检查及截图；日期分组/午夜及查询范围回归测试通过 |
| 资料 | Student身份多列及联系带，375/800/1280实际查看，原默认头像contain；保存/上传规则未改，用原业务证据及本轮完整测试回归，不声称本轮新上传 |
| 视觉与动效 | 375/800/1280首页normal/off六场景，与上一轮computed字号、command文字颜色/圆角、四个导航矩形对照，均未变化（矩形容差0.1px）。正常模式检查预约日期键盘与学习/目录/事务/资料/材料/报修/考试渐变及无溢出 |

截图及DOM/computed原始证据位于被忽略 `backend/.runtime/verification/ux-refinement/`，只把`*-final.jpg`及`home-computed-final.json`/`route-backgrounds-final.json`当最新证据。初版物体轮廓、旧侧栏、早期失真的viewport截图不作为最新验收图。`home-learning-1280-final.jpg`实际为作业选择卡，已由设计师明确纠正归属，不以文件名伪造查询操作。

负责人完整Python694/694（128.07秒，refinement-python.log），JS361/361（视觉收尾后重跑，refinement-js.log），编辑13个JS语法/差异检查通过。一次unittest从backend发现0用例未计入覆盖，随后纠正为项目根pytest backend/tests；一次computed采集误用不存在的hero节点，改为实际main h1后重新六场景对照。以上工具/采集错误不作为应用失败，也不隐去。

本轮独立QA精确源码26dc8a5工程候选PASS，无开放P1/P2；独立4242库实际操作/截图审阅/未运行分别见QA追加报告。设计师发现的hover与selected过近、材料双提示已收尾，QA实际复验颜色差异和原文保留；旧home-learning图名证据问题由本人及QA各补真实当天查询截图。新付费评分/测验识别预算未批准、供应商调用0；在线质量、Windows系统减少动效手动检查、CI及生产集成未运行。HOME-FIRST-02冻结集和未达标结论不变；截图审阅不等同业务操作或PO验收。

### 本轮回退

使用保留首轮67864157源码及现有库/配置/上传启动旧预览，或者在当前任务分支revert本轮源提交；不硬重置用户工作，不反向删表、不清除提交/上传/草稿。此轮前端未增加迁移，原服务端attempt和事务仍可读取。完整依赖链/统一main候选只在PO整体验收后另行整理，当前不推送/PR/合并/发布。

敏感扫描：tracked 私密 YAML、SQLite、runtime/上传/venv 路径 **0**；本批修改文本中常见真实 sk-key 与私钥模式 **0 命中**。这是指定路径/模式检查，不是完整安全审计；测试合成数据与密码示例不等于真实密钥。未上传截图或调用付费供应商。**CI 未运行**（未推送/无新 PR），本地测试不能称 GitHub CI。

## 限制与未运行项

- 新 AI 评卷/测验识别预算未批准，本轮供应商调用 **0**；真实在线评分与准确率评估未运行。默认 provider 关闭并返回待评错误，管理员仍可人工复核；隔离预览的回放参考已标注来源。启用在线适配器须另获独立预算并注入计数/费用守卫，不读取旧 HF 剩余额度，不由启动自动开启。
- HOME-FIRST-02 的在线门槛仍 **未通过**：现有冻结 60 例，意图 59/60、关键字段 55/60、代表旅程 14/16；原集、分母及结论未修改，保留 HF-08 独立待办。
- 系统级减少动效未手动切换 Windows 偏好；现有 prefers-reduced-motion 分支、motion=off 与生命周期自动测试通过，实际 motion=off 旅程已完成。未声称全路由×全尺寸×系统偏好穷举，也未声称 QA 本人全宽度矩阵。
- 未保存答案/未知提交原快照在同账号同运行页面切卡/全页间保留；完全刷新只恢复服务器已保存草稿/已提交结果，不将未保存内存草稿冒称持久化。结果未知应先核实或原 key 重试；服务器一次最终提交约束始终生效。
- 单机 SQLite/本地 Auth 与合成成绩，非生产认证、正式考试平台或学校成绩。没有 Teacher 全角色、自动交卷/重考、上传测验答案、在线 AI 代答、新框架或装饰循环。
- 本轮完成工程交付后仍待 PO 整体验收；验收后才整理统一候选依赖链/净差异，推送/PR/合并/发版继续需要明确授权。
