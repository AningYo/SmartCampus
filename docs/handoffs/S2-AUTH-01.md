# S2-AUTH-01 — Auth Lite 本地交付

状态：实施与验证完成；待 PO 最终验收。未推送、未合并，不表示 Sprint 2 已通过最终验收。

## 依赖与代码

正式工程 main 为 `9b459ceef1a028c2e5872f36492ce5882607a67f`。本任务继承完整 Sprint 2 `610ba73` → S2-FIX-01 `1d88986` → S2-UX-01 `e0f7a9d3d1dabe14c464a1ca0e8cd1ea392afd9c`；原任务 Worktree 保留。

Auth 独立分支 `feature/S2-AUTH-01-auth-lite`，Worktree `C:/Users/77259/Documents/SmartCampus-worktrees/s2-auth-01-auth-lite`。代码提交：`bb3f96f` 账户闭环，`7eb3a015c5720922e9095eef7b91584ab970030f` 会话迟到响应保护，`ae02c7714827de22c72af526d109bed3c2d5adf7` 用户补充授权的切换账号，`6a2064c` 账户文档交付。后续用户验收修复代码见末节，精确最终 SHA 由 Git HEAD 获取。

| 修改范围 | 结果 |
|---|---|
| backend/auth.py、auth_config.py | SQLite 账户与会话、加盐 scrypt、幂等本地初始化、兼容归属 |
| backend/app.py、run.py | 登录/会话/退出接口、角色与 CSRF、正式页面身份模式、取消正式 CDK API |
| backend/repair_ai_config.py、config.example.yml | 原安全 YAML 增量支持 auth；模板空密码/空密钥，无依赖增量 |
| dist/auth.js、auth.css、app.js、styles.css | 统一登录、导航与用户菜单，作用域样式；切换账号/退出 |
| dist/repair-api.js、repair-pilot.js | 新会话适配、旧响应失效、跨账户清草稿；原报修确认/幂等保护保留 |
| backend/tests/test_auth.py、tests/auth.test.mjs 及三个原 repair 测试 | 新认证/切换回归与已有会话 fixture 适配 |
| README、任务卡、本交付 | 配置/启动/风险/验证/回退记录 |

账户切片 ae02c77 时，原工单 store/schema、AI 解析、锁定依赖、model.js、intent.js、共享 components/design-tokens 与首页动效文件相对 e0f7a9d 均无差异。后续用户验收授权的 AI 校验修复见下节，仅 repair_ai.py 增量；其他受保护文件与业务契约仍无差异。没有开发其他模块业务。

## 身份与数据兼容

`POST /api/auth/login` 接收 username/password，`GET /api/auth/session` 恢复身份与 CSRF，`POST /api/auth/logout` 撤销当前会话。Student/Staff 角色由 SQLite 账户确定。原四项工单 API 与 pending→working→done 保持；Student 仅自己的工单，Staff 按原处理权限。

随机会话令牌仅摘要持久化；Cookie HttpOnly/SameSite=Strict，生产 Secure 并拒绝 HTTP。登录要求 JSON/客户端标头与同源校验，已登录写入另校验 CSRF；有限登录限流。前端不保存密码/令牌至 localStorage。旧会话的迟到 200/401 不得覆盖新账户 CSRF。切换必须先安全退出，再输入新账户密码；失败保留原身份，操作期间及双击有保护。

在同一 SQLite 增量创建 auth_accounts/auth_sessions，不重建或改写 repairs/repair_history。新账户默认新工单 owner；首次显式 legacy_student_id 才关联原 owner，保持原历史与幂等键。既有账户不自动改密码/角色/owner，冲突全事务回滚。未关联的旧学生工单保留且不会被新身份默认认领。无破坏性迁移，没有导入或删除 Mock 数据。

## 验证证据

- Python 3.12：原基线 153，本任务 **162 passed**；独立 QA 在 bb3f96f 重跑通过，后续两个代码提交后端零变化。
- 最新 JS **80 passed**（切换前 78），node --check 四个改动模块、git diff --check 与 pip check 通过。新增切换测试覆盖服务端退出完成前不切身份、双击、清草稿、新账号密码登录、网络失败及业务 busy。
- Python 实测：正确/错误登录、退出/过期/轮换/重启、未登录与跨角色拒绝、两学生隔离、创建幂等、非法/过期状态、Staff 必填备注、CSRF/跨源/限流、生产关闭初始化、旧工单显式关联与初始化事务回滚。旧原始令牌退出后请求 401。
- 实际浏览器 Student → 真实在线 AI → 核对确认 → Staff 受理/完成 → Student 查看已完成及三项历史通过；退出、刷新、服务重启后恢复会话通过。浏览器伪造 Staff 路由没有授予学生处理权限。
- 实际在线合成输入“南区4栋212寝室灯泡不亮了”得到照明/南区4栋212/灯泡不亮了，DeepSeek deepseek-flash，response_id `f91b093a-9278-47ea-82a9-99e761b10457`，1070.78ms，319 输入/34 输出/353 总 Tokens（缓存128）。另一空调解析完成时 SQLite 0 工单/0 历史；仅明确确认创建 1 工单，Staff 完成后 3 历史，第二次解析未新增。故障注入自动测试与真实调用分开。
- 新补充交互实际完成 Student → 切换账号 → Staff → 切换账号 → Student。两次切换后只读 SQLite 检查 auth_sessions 均为 0，原 1 工单/3 历史不变；第二学生登录为空列表，原学生重登仍见自己的已完成工单。Enter 激活切换可用。
- 375/800/1280 登录/学生表单无横向溢出，Staff 移动端可用；键盘登录/Tab/按钮/详情 Escape 通过。首页 375/1280 关键计算样式与 UX 基线相同，截图比较保留布局；用户菜单为本任务批准变化。学习筛选/详情/完成反转/课程展开、行政列表及原 JS 回归通过，只操作新测试实例。

独立 QA 核心精确审查 7eb3a01 **PASS**：原 P2 CSRF 竞争已关闭；额外验证旧数据默认隔离、部分初始化回滚、非 ASCII CSRF/跨源拒绝、正式 demo API 404 与 URL 模式不可绕过。切换增量精确审查 ae02c77 **PASS**，独立 JS80/语法/diff；额外内存负例401清身份/草稿，503保留身份/路由且恢复按钮。真实浏览器/在线调用由实施者执行，QA 引用该证据，未独立操作浏览器。最终文档提交不改变已审查代码。

截图与本机证据全部被忽略，位于 `artifacts/local/s2-auth-01/`：login-375/800/1280.png，student-review/success/progress.png，student-375/800/1280.png，staff-detail/after-restart/375.png，home-before/after-375/1280.png，home-style-comparison.json；切换为 account-switch-student/staff/isolation/1280.png。截图没有密码/API Key。数据库与本地 YAML 不进入 Git。

## 启动、预览、限制与回退

Windows Python 3.12 的安装/启动与 auth 配置步骤见 README 首节。只在配置不存在时复制空密钥模板；由用户在忽略的 config.local.yml 自行填写密码/AI Key，显式 local＋bootstrap 才初始化。初始化后可禁用开关并移除明文开发密码，账户哈希保留。生产默认禁用初始化，不提供注册/改密/找回。

实施者预览 `http://127.0.0.1:4203/` 使用独立 auth-preview.sqlite3 和合成账户；随机测试登录密码只在本机被忽略的验收文件，不在聊天、Git、截图或前端。原 localhost:4200 预览、用户草稿、原 DB/Key/Worktree 全部保留。正式 backend.run 读取当前 Worktree 配置；不会自动读取兄弟目录密钥。此次真实验证仅已授权服务器测试进程加载原配置，不复制或展示密钥。

已知限制：这是本地 Auth Lite，生产代理/域名/HTTPS/限流运维须另评审；会话固定最长默认8小时，无开放注册或修改已有密码/归属。其他模块仍是演示 Mock，只有 M04 保证账户数据隔离。未提交草稿完全刷新会丢失；显式退出/切换清除前一账户草稿，需先完成当前操作。旧演示码只在 testing=True 的独立自动测试工具可用。

回退保留独立 UX Worktree/e0f7a9d，或运行原 Node Mock；不删除新旧 SQLite、auth 表、本地 YAML、localStorage 或用户文件。新 auth 表不影响旧工单读取，新账户会话不能复用为旧 CDK。集成先审查完整 Sprint 2，再以 e0f7a9d 为 Auth PR base，保持分批可审查；本轮未推送或合并 main。

## 用户验收增量：故障语义与寝室格式

用户报告“空调不太好一直震动，空气很差！4栋411”进入核对表单后描述为空，并明确要求更灵活的故障/寝室识别。代码提交 `d62289b00ba3a125db89241af0964eaa3ae77f32`，基线 6a2064c。实际在线原输出 description 为“不太好一直震动”，旧服务端因不含故障词将其清空；保存原响应离线回放后，修复保留该字段，无第二次模型调用。

服务端不再强制描述包含有限故障词。模型负责语义提取；服务端保持 Pydantic、原文连续片段、长度、枚举、范围、纯指令及明确无报修需求校验。故障词辅助仍用于旧多设备/否定分析，不能决定单条描述必须清空。模型缺失或不确定的描述在前端保留用户原文供编辑，并显示核对提示，不把该原文标成 AI 成功提取；invalid_input/out_of_scope 不自动转入有效表单。工单确认、状态机、权限、幂等、迟到响应保护及数据库契约没有更改。

地点只规范化明确格式：南4-203 → 南4栋203，北湖4－203 → 北湖4栋203，南区四号楼203室 → 南区4栋203，4幢/4楼/四栋/十四栋等楼栋写法按确定规则转换。不把“南”自动扩成南区/南湖，也不推断房间号；简称提示核对完整地点，多地点/可能/不完整房号仍不确定。尚不支持任意简称、任意中文房号或宿舍名到数字的映射；需要校园权威字典及另行批准。

实施者首轮完整回归 Python182/JS82通过，新增20项 Python 与2项 JS覆盖未列入词表的震动/拟声/怪味/晃动、问候伴随故障、未知设备、伪造字段、简称/中文楼栋、歧义与不完整地点、原文保留及解析无写入。原24条保存响应离线回放结果与6a2064c逐字段相同，未增加模型调用。此次真实浏览器原输入得到“一直震动”、4栋411；“南4-203空调每天都嗡嗡嗡响个不停”得到南4栋203和“每天都嗡嗡嗡响个不停”。模型具体摘录可能变化，用户仍需核对，不宣称所有自然语言已正确识别。

两次浏览器解析前后业务表为2工单/4历史，内容摘要同为 `5451ff8d08c5f9d43add2e33ff49dbf45308cef7e08b1b89b5ac4f545266e51f`；其中第二工单由用户先前测试创建，未改动。原用户标签的空描述草稿未覆盖，独立验证标签保留结果；预览4203已安全重启，已有登录账户和业务数据保留。原描述修复截图 flexible-description.png，简称截图 flexible-location.png，均在上述忽略的 artifacts/local/s2-auth-01/。

独立 QA 首轮发现 P1 区域/简称的纯否定未拦截、P2 空格/逗号分隔不同区域误取首项，均已在 `9ee5485989f7315532f639686a586a8c80a31f19` 修复并新增21项参数化回归。最新精确代码独立 QA **PASS**，全量独立与实施者 Python203/JS82通过；额外未知症状、纯否定、各分隔符/空模型地点、纠正语义、闲聊/指令/超范围均核对。正式预览已加载9ee5485，最终真实在线合并例“南4-203空调不太好一直震动，空气很差！”得到南4栋203与“空调不太好一直震动，空气很差”；截图 flexible-final.png，仍未创建工单，业务摘要保持上述值。最终交付仅文档，不改变该审查代码。本地提交不授权推送/合并，也不表示 PO 最终验收。
# 当前 PR 集成状态（2026-10-10）

PO 已验收 Auth Lite 并授权 PR B 准备，基线为 PR #2 合并后的 main743367bb8d940f19b00c440faed1203ae1032d4f；原 b6a0cb5 Worktree/配置/DB 保留。此文件是原实施阶段证据，最终集成与本轮重新验证以 S2-PR-B.md 为准；未授权合并 PR B。
