# LEARN-QUIZ-UX-01 页面反馈独立 QA 补充

审查者 /root/quiz_refinement_independent_qa；2026-10-12。最终精确源码 **26dc8a59673bd94e1aa2a1d5aa86ebc809af4cf6**，首次本轮审查 0be7815e240e1e941d8f766be1c3fde08363f687；追加输入67864157a8e8ca1093277e90d5defb391201481a。读取实际 AGENTS.md、四项目基线、完整四设计规范、PM v1.0、任务 LQ-08–15、设计 v1.1/v1.2、原交付与原 QA。正式 main 未改变。

结论：**工程 QA PASS，无开放 P1/P2**。仅对本轮允许范围与下列实际/独立执行/证据审阅给出结论，不表示 PO 验收、在线模型质量或 CI。没有修改被审源码/共享文档、集成、付费调用、推送或合并。本报告和截图只写主协调者指定 ignored 验证目录。

## 本轮独立执行

- 全 JS **361/361 PASS**，0 fail/cancel/skip/todo；在 0be7815 和最终26dc8a5分别运行。最终日志 `backend/.runtime/qa-refinement-js.log`。
- 所有13个增量 dist JS `node --check`、全范围 `git diff --check 67864157 HEAD` PASS；最终三文件补充逐行复核，并再次运行 administration 语法。
- 13/13 PNG 直接和正式主目录 `output/planning/registration-academic-2026-10-11/avatars/` 同名来源逐文件 SHA-256 一致，包含 student-goblin-v2。backend、原PNG、design-tokens.css、package.json 在追加输入到最终源码的 diff 为空。
- dist 源码“北京时间”/“大陆”静态扫描无命中；阅读 formatter 仍 Asia/Shanghai，用户原文非批量替换；相关测试覆盖原文本保留、UTC午夜及业务边界。
- 原 request key、关闭/迟到响应、未知开考恢复、未知提交截止后重试、草稿保存失败/冲突、账号切换、预约加载失败、数据类型映射等由独立全 JS 执行核验。相关业务后端本轮无改动，原独立 API/SQLite 验证继承原 QA 的明确映射；**本轮未独立新跑完整 Python**。负责人完整694/694是引用证据，不冒称本审查者本轮独立执行。
- 最终 delta 0be7815→26dc8a5 只有 booking.css hover、administration.js两个展示class标记和 unify.css首页draft已有时去重复ready提示；未改请求、规则、校验或状态机。

## 审查者本人实际浏览器

只用独立4242、专用 Cookie/新合成库 `quiz-followup-qa.sqlite3`，新临时tab；未操作用户4238或根4240。所有业务是实际API/SQLite，不是静态Mock；解析/评分环境为免费回放，不是供应商在线质量。

1. quiz-student 首页输入“开始《项目管理第1组测验（合成演示）》”，明确“确认开考”键盘Enter后自动进入 **#assessment**。单选勾选“说明范围变化并确认”，明确保存显示 **10/12 22:41**。有效截止 **10/12 22:50**。
2. 返回首页输入“继续《项目管理第1组测验（合成演示）》”：只读概览、原截止/保存时间和“继续考试”，没有答题、保存、最终提交控件。Enter继续进入独立页，刷新后从测验列表重新打开，同单选仍checked、同截止/保存时间。`qa-refinement-exam-restored.jpg`。本次没有最终提交、重考或等候实际超时。
3. 三项同级服务目录→场地预约，首次加载是加载状态、响应后真实空记录。键盘选 **10/17 周六**、羽毛球09:00–10:00、明确核对→确认，真实成功回执；该槽随后已被预约。记录显示周六和badminton glyph。
4. 实际viewport **375/800/1280**：各7日、14槽、7种同学习palette图标、无横向溢出；日期列4/4/7，槽列2/3/4，资源插画及文字完整。`qa-refinement-layouts.json`、`qa-refinement-booking-{375,800,1280}.jpg`。
5. 最新源码实际鼠标停讨论室后键盘选择羽毛球，读DOMcomputed：未选hover `rgb(243,247,244)`/边框 `rgb(185,206,193)`，已选 `rgb(231,243,236)`/`rgb(24,121,90)`，没有混淆选中。此项是实际hover，不是仅CSS阅读。
6. 我的预约详情实际焦点“关闭预约详情”；Escape回原booking-detail。事务“全部”→“我的预约”、搜索羽毛→查看或取消→取消核对，Escape恢复原 **transactions-record** 并保留“羽毛”。再明确确认取消成功关闭modal，保留原记录操作焦点；当前控件被聚焦时记录显示“已有更新，离开当前操作后显示”是原保焦点延迟更新。额外read-only新隔离库查询确认 **仅1条booking且cancelled**；没有新建第二条。
7. 正常动效学习“本周”实际7组10/12–18；当前日高亮 **1** 个，“今天”可见，下一节/临期侧栏 **0**，周末真实无课；原今日视图仍有下一节与临期。
8. 首页真实输入 **“今天有什么课”**，结果为10/12、3条Strategic Network Design真实时段18:30–20:10/20:20–21:05/21:15–22:00，地点8314，与学习页相同；`qa-refinement-home-real-course-query.jpg`。不是错误命名的历史作业图。
9. 首页“申请英文在读证明用于签证”：材料/英文/签证可编辑，只有1段可见整理提示，原始描述展开仍完整；完整#materials仍显示原“已整理，请在下方核对并补充信息”。未实际提交材料。`qa-refinement-home-material.jpg`。
10. Student本人资料卡有校园学生卡、DEMO、两列资料/联系分层；原图natural1254×1254、object-fit contain。切换quiz-admin后Staff为 **校园身份卡/工作人员**，无Student DEMO/学号或班级；`qa-refinement-staff-profile.jpg`。本轮未编辑资料/上传，继承此前业务验证。

本轮本人实际操作normal和motion=off、Enter/Escape、路由切换；不声称本人穷举所有路由×宽度×两模式。viewport已reset、自己的临时tab关闭，用户和根tab未关闭。浏览器visible在子线程不支持，省略参数后正常创建；原生AX把pressed button呈为checkbox，按DOM实际button角色处理；短响应过程/搜索重建造成两个初次locator timeout，经当前DOM再定位成功，不视为产品缺陷。

## 审阅负责人证据（不是本人操作）

实际查看 `ux-refinement/learning-week-1280-final.jpg`、`booking-375-final.jpg`、`profile-375-final.jpg`、`home-booking-375-final.jpg`：周七天全宽分组、唯一今天框、周末空态；375日期/场地/操作无挤压；身份卡原图与表单分层；首页预约核对域明确。本人也查看自己的真实课表查询和375预约完整截图。

读取负责人 `home-computed-final.json`、`route-backgrounds-final.json`，与源码各家族渐变/稀疏mask匹配。首页未触及sky/command/nav，computed对照是负责人操作并由审查者读取；非home色彩属于浅背景，白业务面/正文不被染色。13图素材一致是本审查者独立重新计算。其余六类首页全旅程、root三宽全场景截图及过期考试恢复引用负责人本轮证据；未把该操作重新归为本审查者。

## 条目映射

| ID | 本轮结果与依据 |
|---|---|
| LQ-08 | PASS：本人开考自动全页、同答案保存/恢复/截止；未知原key/迟到/截止测试独立执行。实际服务重启与未知网络故障未本轮手动注入 |
| LQ-09 | PASS：源文案扫描、timezone/旧原文测试、实际课表/考试/材料/UI日期保留；不改后端手机号规则 |
| LQ-10 | PASS：本人全部/预约分类、搜索、详情返回 |
| LQ-11 | PASS被验证范围：本人学习查询/材料/测验概览，root六域证据/设计师；未独立重新提交所有六域 |
| LQ-12 | PASS：本人Student/Staff、原图contain1254、root手机图；编辑上传业务继承不改 |
| LQ-13 | PASS被验证范围：root多路由computed/图与CSS独立阅读；本人normal/off主路由实际，无轮廓物体运行。非每个Staff页面均新截图 |
| LQ-14 | PASS：本人今日/周切换、七组/今天唯一/无侧栏、真实首页范围；午夜切换由独立自动测试，不是本人等候午夜 |
| LQ-15 | PASS：本人三宽7日14槽/周六预约/类型图标/详情取消/Esc/hover区分；未知类型映射/UTC午夜/原key回归独立测试 |

未运行：本轮独立完整Python、线上供应商识别/评卷/准确率、Windows系统偏好手动切换、全路由全尺寸全模式穷举、真实学校集成/生产认证、CI、PO验收。本轮不新增预算或模型请求；HOME-FIRST-02冻结60例意图59/60、字段55/60、代表14/16与未达标结论保留。未做AI代答或给正式成绩。无开放P1/P2不等同所有环境已验证。
