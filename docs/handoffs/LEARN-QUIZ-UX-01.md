# LEARN-QUIZ-UX-01 整批交付

2026-10-12。工程检查与独立 QA 通过，等待 PO 一次整体验收；未推送、创建 PR、合并或发布。

基准 `731bfd97d96abf38454aecc76c86d853f719bd30`；源码精确提交 `18a6528ade35bef0e1097f04b0b4d5929e6a9327`。之后的归档提交仅修改本任务文档及 README，最终交付 HEAD 由交付消息给出。分支 `feature/LEARN-QUIZ-UX-01-assessment-transactions-motion`，独立 Worktree `C:/Users/77259/Documents/SmartCampus-worktrees/learn-quiz-ux-01-assessment-transactions-motion`。正式 main 仍 `9bb65415acda234e35039dca582f6f35992bd318`。

## 可运行预览与启动

- 统一预览 `http://127.0.0.1:4238/#home`；关闭动效 `http://127.0.0.1:4238/?motion=off#home`。学生完整测验 `#assessment`，教学管理员 `#assessment-admin`，事务 `#progress`。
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

敏感扫描：tracked 私密 YAML、SQLite、runtime/上传/venv 路径 **0**；本批修改文本中常见真实 sk-key 与私钥模式 **0 命中**。这是指定路径/模式检查，不是完整安全审计；测试合成数据与密码示例不等于真实密钥。未上传截图或调用付费供应商。**CI 未运行**（未推送/无新 PR），本地测试不能称 GitHub CI。

## 限制与未运行项

- 新 AI 评卷/测验识别预算未批准，本轮供应商调用 **0**；真实在线评分与准确率评估未运行。默认 provider 关闭并返回待评错误，管理员仍可人工复核；隔离预览的回放参考已标注来源。启用在线适配器须另获独立预算并注入计数/费用守卫，不读取旧 HF 剩余额度，不由启动自动开启。
- HOME-FIRST-02 的在线门槛仍 **未通过**：现有冻结 60 例，意图 59/60、关键字段 55/60、代表旅程 14/16；原集、分母及结论未修改，保留 HF-08 独立待办。
- 系统级减少动效未手动切换 Windows 偏好；现有 prefers-reduced-motion 分支、motion=off 与生命周期自动测试通过，实际 motion=off 旅程已完成。未声称全路由×全尺寸×系统偏好穷举，也未声称 QA 本人全宽度矩阵。
- 未保存答案/未知提交原快照在同账号同运行页面切卡/全页间保留；完全刷新只恢复服务器已保存草稿/已提交结果，不将未保存内存草稿冒称持久化。结果未知应先核实或原 key 重试；服务器一次最终提交约束始终生效。
- 单机 SQLite/本地 Auth 与合成成绩，非生产认证、正式考试平台或学校成绩。没有 Teacher 全角色、自动交卷/重考、上传测验答案、在线 AI 代答、新框架或装饰循环。
- 本轮完成工程交付后仍待 PO 整体验收；验收后才整理统一候选依赖链/净差异，推送/PR/合并/发版继续需要明确授权。
