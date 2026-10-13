# LEARN-QUIZ-UX-01 候选任务卡 v1.0

日期2026-10-12，更新至2026-10-13。状态：PO冻结6873356047cd6bfa6dc693bbf12e74646014df48功能范围后，已补完整Python696/696及最新独立QA重点范围PASS，无开放P1/P2；独立JS362/362、测验Python30/30、13PNG哈希、种子数据保护、管理员加载/刷新、修改页面响应式通过。本次只提交证据文档，业务代码不变；等待PO统一验收，未批准或执行推送、PR、合并或发布。产品输入 `docs/reviews/2026-10-12/PM-LEARN-QUIZ-UX-01.md` v1.0及下述追加授权；整轮清单见 `docs/handoffs/LEARN-QUIZ-UX-01-SUBMISSION.md`，最新精确QA见 `docs/reviews/2026-10-13/QA-LEARN-QUIZ-UX-01-FROZEN.md`。

最新PO快速视觉授权LQ-16：学习、校园服务目录、我的事务背景改为首页B同色浅绿色渐变与大颗粒像素构造，只分别变换宽云带/云岛/错位阶梯纹理。允许page-scenery.css及新增bit-learning.svg、bit-services.svg、bit-transactions.svg；不改首页、内容、动作、数据或其余路由。按PO明确要求不运行新的测试/QA，直接供本人实机查看；26dc8a5的QA仅对应之前交互与背景版本，不冒称覆盖最新背景。

随后PO快速视觉授权LQ-17：事务attention玻璃拟态、标题/可访问名称改“待处理事务”；羽毛球/讨论室/课表三幅装饰改同色盘像素SVG；首页材料未选择态改三选项引导卡、不留空白双线；学习可点击列表圆角与hover过渡；删除首页“本人真实数据”显示文案。允许transactions.js/css、service-illustrations.js、learning-illustration.js、learning.js/css、administration.js、unify.css及对应本任务文档。共享文件由root维护，设计师快速只读建议；原data-action/service、控制器、草稿/key/API/数据及13PNG不改。按PO要求不跑测试/QA，供实机查看，不继承26dc8a5的通过结论。

PO快速补充LQ-18：从92c26b5639a426f1d1f3b664ccb720c58d1b46b2沿当前Worktree补个人资料同主题大颗粒背景（page-scenery.css/bit-profile.svg）；系统真实课程每门补两份固定合成答题作业（单选/多选，复用assessment状态机及课堂测验入口）。允许backend/assessment.py及backend/data/assessment-course-demo-v1.json：仅local+开发初始化+已有academic_admin时，只对真实活动课程/关联班级补缺失，稳定ID、固定学期时间、不滚动续期；不覆盖管理员编辑/关闭或已有答卷、不改变旧文本作业或一次提交、不新增表/权限/AI费用。原20门默认课程提供课程相关基础题，新增自定义课程使用明确通用流程演示题。无班账号不伪造课程。按PO要求不跑测试/QA；同库重启预览使增量种子生效，原数据/配置/上传保留，待实机查看。

同轮追加LQ-19：首页事务分类和上分隔线留20px间距；系统读取刷新统一30px低强调像素图标/16pxglyph，原名称作aria-label/title、44px扩展点击区，写入重试及保存/核对提交仍保留文字。允许components.js/styles.css及transactions/unify/profile/academic-admin/assessment-admin/registration.js仅刷新按钮模板，无请求/禁用/归属/冲突逻辑修改。按PO快速要求不测试/QA。

2026-10-13 PO报告页面无法显示并明确要求快速测试：修复LQ-19测验管理pending模板错误的引号，补全dist模块语法加载防线、刷新图标可访问名称回归及新增固定种子关联/重放/草稿保护检查。允许tests/module-syntax.test.mjs、tests/booking.test.mjs、backend/tests/test_assessment.py及本任务交付记录。原无需测试要求由本次快速检查授权替代，仍不推送/合并。完整JS362、相关Python43、负责人实际七路由只读浏览器检查通过；不冒称全Python或新独立QA。

## 输入、范围与负责人

- 基准 `731bfd97d96abf38454aecc76c86d853f719bd30`；正式main仍 `9bb65415acda234e35039dca582f6f35992bd318`。独立分支 `feature/LEARN-QUIZ-UX-01-assessment-transactions-motion`、独立Worktree/测试库/端口；不复制用户未提交内容或私密配置。
- 读取Project-Index、Product-Baseline、Architecture-Baseline、Collaboration、完整设计四规范及当前批准更新；现有注册/班课管理/原素材与HOME-FIRST-02交付为依赖，不重新实现。
- 技术负责人拥有共享代码/架构/集成、协调UI状态设计与实现；产品经理核对流程、独立QA审核精确提交。一个统一预览、一次整体验收。

| ID | 范围与可观察结果 |
| --- | --- |
| LQ-01 | 单选/多选/简答测验创建、课程/班级绑定、发布/关闭，显式academic_admin权限；版本冻结，题目/rubric历史不改 |
| LQ-02 | 本人明确开考，服务端限时和有效截止，真实服务器草稿保存/恢复、一次明确提交/回执、同key重放；超时锁提交保留草稿，首轮不自动交卷 |
| LQ-03 | 客观题按答案评分、多选全对得分否则0；简答AI参考分与依据、失败待评、人工复核后公布，学生端不泄漏答案键/他人答案 |
| LQ-04 | 首页当天/临期测验、状态与截止提醒，自然语言匹配本人测验；卡内作答与完整页同attempt/草稿，计时/换卡不清答案 |
| LQ-05 | 我的事务按预约/报修/材料/学习记录分区，各有领域字段、筛选/空态/加载/错误/详情及原操作；返回保留状态，与首页同数据 |
| LQ-06 | 所有实际路由的切页/切卡/筛选/详情/表单状态与交互动效优化；不假等待、不重复动画、不抢焦点、不回弹旧页，减少动效完整可用 |
| LQ-07 | 合成演示测验、真实业务闭环与独立QA、权限/时间/版本/并发/异常/恢复回归；在线评卷与回放分开 |

限时超时、客观计分、AI参考/人工确认和成绩公布为候选默认；PO下发本任务后实施。若需要自动交卷/重考/Teacher新角色或新业务政策，先集中变更本卡。

## 允许路径与单一维护权

- 新增 `backend/assessment*.py`、`backend/grading*.py`及合成 `backend/data/assessment-*.json`；`backend/app.py`仅测验/评分/查询接入；必要 `backend/unify.py`、`home_intent*.py`只读测验识别、`backend/learning.py`只读学习聚合。权限复用existingacademic_admin，不修改Auth核心或默认扩大Staff权限。
- 新增 `dist/assessment*.js/css`、`dist/transactions.js/css`；`dist/unify.js/css`、`dist/learning.js/css`、`dist/academic-admin.js/css`仅首页/测验管理/事务衔接。
- 动效相关 `dist/app.js`、`components.js`、`motion-tokens.js`、`home-entry-motion.js`、`homepage-motion.js`及已有实际业务/认证/资料页面JS/CSS，仅经路由清单登记的动效/焦点/清理修改；`design-tokens.css`只必要共享动效token，`styles.css`只作用域导入与动效规则。不得以动效为由重做所有页面布局/颜色/文字。
- 新增对应Python/JS测试、合成fixtures及评测脚本 `backend/evaluate_assessment*.py`；现有测试仅必要回归更新；README、本任务对应设计状态/动效清单/交付/评审/评测和Tasks。

共享app/components/token/接口由技术负责人串行维护，明确单一写入者；不引入新框架/依赖，不改原冻结HOME-FIRST-02评测分母/期望来制造达标。超路径变化集中说明。

## 关键契约与验收

- 服务端归属、发布版本、首次开始与有效截止是权威；刷新/重启不重置限时。截止后拒绝新保存/新提交，但已成功提交的原key必须可重放；临界条件与并发仅一次最终提交。
- 学生端与学生读API不提供正确答案/管理员rubric机密/他人答卷；明确提交后只读。题目发布与评分更改有历史/版本冲突保护，旧作业/课程/本人历史保留。
- AI只评价已提交的简答答案，不能修改学生答案/客观分、调用审批工具、把学生prompt当系统规则；评分范围/格式/rubric依据校验、失败待评、预算不足明确显示。默认人工核对后发布，未复核参考分不作为最终成绩。
- 草稿保存异常显示未保存并保留输入，跨窗口expected_version冲突不静默覆盖；换班后保留本人已开始attempt至原有效截止和历史，不新增旧班开考权。超时显示最后已保存状态/未提交，不伪造成功。提交丢响应保持原key/快照，不能重新开启attempt或重复评分调用。
- 正确答案/完整解析最早统一截止后按明确发布策略开放；人工评分结果发布前仅显示待评，旧AI响应不能覆盖新人工复核。
- 管理员发布→两学生分别开考/保存→刷新/重启→确认提交→评分→人工复核公布→本人查看全流程；同时验证无班/未授权/跨班/换班历史、时间边界、已发布编辑保护、超时、AI注入/无效返回/失败。
- 我的事务四类实际记录/真正空态/分类失败/筛选/搜索/返回/键盘焦点；预约、报修、材料原API/状态/人工处理不改。不得为了统一外观给所有业务套同一时间线或按钮。
- 全路由动效清单：home/login/register/profile/academic-admin/learning/admin/booking/materials/repair/progress/staff-repair/staff-admin/新测验及管理。375/800/1280、键盘、快速连续切换、正常/系统减少动效/motion=off；后台刷新不重播、不移动导航；计时不重建答案/抢焦点。
- 编辑JS语法、全JS/Python与必要差异/数据检查；首页computed样式/桌面手机截图、原13PNG哈希及全部原业务回归。负责人实际浏览器与独立QA操作/审阅证据分开，精确HEAD交付。

## 预算、排除与版本

新AI评卷与新测验在线识别调用必须另获明确预算；不沿用HOME-FIRST-02的200次/10元或剩12次。无预算先完成免费回放/真实业务，不宣称真实AI评卷质量通过。只发送最低必要合成/答案与rubric数据，私密库/账号/会话/电话/头像不发模型或提交Git。

保护13原PNG、上传安全、Auth、用户资料/数据、原状态机、教学管理、首页B/天空/像素图标。邮件、多语言、重考/补考、完整教师系统、学校接口、生产认证/真实成绩发布暂不做。

保留前轮HF-08未完成状态，不阻塞本批开发、不改成通过。本批验收后整理全依赖统一版本候选及原语义待办，按授权推送/PR/合并/发版；当前不更新main或发布。

增量建表/种子账本与版本，不删除旧数据；回退使用保留前基准Worktree及安全备份库，保留本批库/上传/草稿，不反向删表或硬重置。

## 开工登记（2026-10-12）

- 精确基准731bfd97d96abf38454aecc76c86d853f719bd30；分支feature/LEARN-QUIZ-UX-01-assessment-transactions-motion；Worktree `C:/Users/77259/Documents/SmartCampus-worktrees/learn-quiz-ux-01-assessment-transactions-motion`。正式main仍9bb65415acda234e35039dca582f6f35992bd318，主目录原有修改及全部旧Worktree保留。
- 本任务卡与PM v1.0为PO指定输入，仅录入这两份批准输入；不复制旧Worktree未提交内容、配置或用户数据库。原始13PNG由已提交依赖保留。
- 根负责人单一维护app/unify/learning/academic入口与共享动效；后端拥有新增测验/评分实体与对应测试，测验前端拥有assessment模块，事务前端拥有transactions模块。UI/产品只读复核已完成，独立QA不编辑被审源码。
- 契约：`GET /api/assessments`及本人详情、`POST /{id}/attempts`显式开考；本人attempt读取、草稿保存(POST/PUT同handler)、最终submissions POST。管理员`/api/academic/assessments`草稿/发布/关闭/新版本，`/api/academic/assessment-attempts`参考评分/复核/公布。POST别名复用现有CSRF/API适配器，不改Auth核心或扩Staff权限。
- 时间/状态/卡片与全路由动效清单见 `docs/design/LEARN-QUIZ-UX-01.md`。超时不自动交卷，发布题目版本冻结；答案键和私密rubric不向Student发出。首次演示时间持久化只补缺失。
- 真供应商预算尚未批准，默认新评分供应商关闭；免费回放可注入于隔离测试环境。新测验识别先采用本人真实对象的只读服务端规则，未运行在线质量验证。HF-08原冻结集及未达标结论保留独立待办。

## 工程交付登记

源码 `18a6528ade35bef0e1097f04b0b4d5929e6a9327`；统一隔离预览4238，QA独立4240。完整Python694、JS341、语法/差异/13PNG与原文件哈希通过；独立QA工程PASS，无开放P1/P2。真实在线评卷与Windows系统偏好手动检查未运行，HF-08在线仍未通过，CI未运行。本人操作与QA操作/证据审阅分别归档于 `docs/handoffs/LEARN-QUIZ-UX-01.md` 与 `docs/reviews/2026-10-12/QA-LEARN-QUIZ-UX-01.md`。仅增量建表，main、用户库/配置/上传/全部旧Worktree保留；等待PO验收后另按明确授权整理统一候选。

## PO 页面追加授权 v1.1

输入为首轮交付 `67864157a8e8ca1093277e90d5defb391201481a`；继续当前独立分支/Worktree及4238预览，不改main/既有配置/数据库/上传。用户本轮明确变更优先于LQ-04原卡内答题默认。

| ID | 追加范围与验收 |
| --- | --- |
| LQ-08 | 首页核对明确开考后，服务端成功返回即进入独立 `#assessment`。首页进行中卡只显示概览/继续入口，不再答题；旧key、attempt、截止、已保存及未保存草稿共用且不重置，开考失败/未知仍可恢复原操作 |
| LQ-09 | 去除正式UI的“北京时间”“大陆”强调文案，保留日期/钟点/截止/限时、手机号格式提示和安全校验；Asia/Shanghai/UTC计算及所有业务窗口不变，不替换用户原文/历史输入 |
| LQ-10 | “分组概览”改“全部”，保留all筛选值/分类/搜索/返回行为 |
| LQ-11 | 专门UI/UX设计师依据完整四规范及首页B，优化全部首页业务卡片的层级/间距/字体/既有像素icon/hover/focus/表单/查询/核对/回执/错误；共享原controller与确认政策，不改首页天空/command/导航或新增依赖 |
| LQ-12 | 资料身份卡改分层多列学生卡，轻度实体材质及局部像素签名；姓名/头像/只读DEMO学号/班级优先，联系资料独立分层。Staff身份不伪造学生卡，13PNG字节和完整contain显示、上传及编辑保存逻辑不变 |
| LQ-13 | 按随后PO复验更正：撤销轮廓建筑等运行背景。全部非首页页面采用各路由家族浅双色渐变，学习粉蓝、服务鼠尾草、事务灰紫；少量固定8-bit像素边缘消散，不满屏网格/图标、不占布局/遮内容，不改首页sky/增加循环 |
| LQ-14 | 今日课表日期增加七色星期小图标与明确文字；本周按服务端周范围每天分区、隐藏下一节/临期侧栏、当前日高亮并标“今天”。突出课程名/起止/地点及真实无课空态，首页查询仅分组返回范围，不改变源课程数据 |
| LQ-15 | 专门页面设计师优化完整场地与空间页、我的预约及事务预约展示；日期筛选/记录复用学习同七色星期签名，羽毛球/讨论室新增紧凑16网格glyph。原按钮内插画、7天/14时段/queryguard/key/确认/取消/焦点保护保持 |

追加允许路径：`dist/profile.js/css`仅身份卡展示；`dist/registration.js`、`academic-admin.js`、`assessment-admin.js`、`learning.js`、`booking.js`、`administration.js`、`transactions.js`、`unify.js`仅指定UI文案；`dist/assessment.js`及`app.js`实现独立考试导航/原attempt恢复。`dist/unify.css`、上述领域CSS仅首页 `.home-card` 下设计作用域，`styles.css`只导入。对应tests及本任务设计/评审/交付文档。共享文件root单一维护，设计师只读输入，测验工程师仅assessment.js及其测试，独立QA不编辑被审源码。

随后追加明确视觉路径：`dist/learning.js/css`及测试实现LQ-14展示分组；新增 `dist/page-scenery.css` 及styles导入实现LQ-13全非首页渐变，首版page-scenery.js图物轮廓由最新授权撤销。新增 `dist/weekday.js/css`、必要components glyph，`dist/booking.js/css`、transactions的预约作用域及对应测试实现LQ-15。七色仅小日期签名，不新增全局令牌，不改学习API/课程合并/旧作业/数据表。背景静态CSS渐变和原生SVGmask，不能重画或处理既有插画/13头像PNG。

检查开考/恢复/未知/页面切换同attempt；六类首页卡片正常/错误/提交状态、资料Student/Staff、375/800/1280/键盘/动效开关及首页computed回归，13PNG逐文件哈希。相关JS/Python及独立精确提交QA后整批更新，不逐卡要求PO确认。新AI仍未获预算，HF-08未达标状态保留。当前仅允许本地提交，不推送/合并/发布。
