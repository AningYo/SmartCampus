# S2-PR-B — Auth Lite 最终独立集成交付

2026-10-10；技术负责人集成，独立 qa_reviewer 只读审查。PO 已验收源 Auth 功能并授权推送/创建 PR B；本 PR 等待 PO 审查，未授权合并。UNIFY 继续暂停，无新业务模块。

## 已完成的 PR A 合并

- PR #2：https://github.com/AningYo/SmartCampus/pull/2。合并前 HEAD 精确为 `3c97a2b3363ffc288bb1e695da0d837e97fa5b4b`，目标 main，三个 CI 全部成功、可合并。沿用 PR #1 的 merge commit 策略，带 match-head-commit 执行。
- 合并 main：`743367bb8d940f19b00c440faed1203ae1032d4f`；其文件树与批准 HEAD 完全一致。main CI：https://github.com/AningYo/SmartCampus/actions/runs/38043480232，Node22、Node24、Python3.12 全部 SUCCESS。
- 正式 main 本轮重新运行 Python194、JS73 全通过；独立 localhost:4205 启动、静态资源200、未登录401、创建201/同key重试200/异内容409、Student处理403、Staff受理/完成200、三条历史均通过。
- 正式目录原有 Tasks/S1任务文档修改先保存再恢复；Tasks 冲突保留用户原 S1 行和说明，同时纳入新 S2 行。原 Proposal/output 未跟踪文件未编辑；恢复用 stash `28b3d2c9fadbca750e0489bef593e4cddffd5cb8` 保留。所有旧 Worktree、用户配置和数据库保留。

## 独立增量和精确代码

- 分支 `feature/S2-PR-B-auth-lite`，Worktree `C:/Users/77259/Documents/SmartCampus-worktrees/s2-pr-b-auth-integration`，基于上述已合并 main。
- 集成代码提交 `6eddb0bc9a2cd939c488b536ac12d865032a0fd3`：仅移入已验收 Auth 源 `b6a0cb544a62169248e3e21a7477f760f7cd4ad8` 相对 PR A 的最终必要差异，不带入其旧提交链。backend/dist/tests 全部文件树与该源完全一致。后续提交仅本交付文档，代码验证仍对应这一精确提交。
- 范围：账户/会话、启动与共享 YAML 读取、无凭据模板、正式登录/用户菜单/身份API适配、认证及适配测试、README/Tasks/Auth任务和交付文档。没有重复提交 Sprint 2；PR A 评估/任务/交付文档未回退。
- repair_ai.py、store.py、schemas.py、依赖锁定、model.js、intent.js、首页HTML/动画、共享组件与设计令牌相对 main 无变化；app.js 只增加账户接入，不重写其他模块。

## 测试与独立 QA

- 最终代码本轮：Python3.12 `pytest backend/tests -q` **203 passed**；`node --test tests/*.test.mjs` **82 passed**。四个改动 JS 模块语法检查、pip check、git diff --check 均成功。
- 独立 QA 对精确 `6eddb0b` 重新运行 Python203、JS82、JS语法、六个Python模块AST、pip/diff检查：**PASS，无阻塞发现**。24个锁定依赖24/24吻合；确认源代码一致、PR A 护栏未回退、角色/会话/CSRF/旧数据兼容测试覆盖。QA 不读取私密 YAML、用户数据库或真实凭据；真实浏览器与在线调用另列如下，不冒充独立 QA 已执行。
- 最终提交树及所有出站提交另行扫描 API Key/令牌/私钥和禁止路径；实际 PR HEAD/base/files/commits/CI 由发布后远端核对并写入 PR 描述。扫描只读取 Git 对象，不读取私密 YAML/运行时凭据。

## 本轮实际浏览器与 HTTP 证据

使用独立 localhost:4206、全新被忽略的合成数据库及随机本地测试密码，不使用或改动用户演示数据库。以下截图/JSON 位于本 Worktree 的 backend/.runtime，不进入 Git。

1. 错误密码401；Student正确登录/Enter提交，进入学生导航；旧合成工单按明确 legacy_student_id 可见。初始化及服务重启前后业务内容摘要一致，重复初始化不重置账户。原工单不迁移/改归属/删除。
2. 真在线 DeepSeek `deepseek-flash` 整理合成描述“南4-203空调不太好一直震动，空气很差！”；response_id `39a24588-c618-44f9-9771-ef3da80b94d2`，905.55ms，323输入/34输出/357总Token（128缓存输入）。得到空调、南4栋203及有原文依据的故障；用户可编辑，未补猜具体园区。记录只含供应商/模型/ID/用量/延迟，无密钥和原始请求日志。
3. 整理前后均为1工单/1历史，确认前没有新增业务记录；Python自动测试另外验证全行不变。人工补充完整描述后点击“确认提交”生成一张工单。相同key重放200、异内容409，未重复创建。
4. Student→切换账号→Staff→切换账号→Student，通过正式用户菜单和密码登录；切换后当前服务端会话清除，旧token访问401。Staff必填备注受理、完成；Student看见done及pending/working/done三条时间线，没有处理按钮。最终2工单/4历史，旧工单原样保留。
5. 刷新保持登录；只重启本轮新测试实例后，原浏览器会话及工单仍有效。第二学生实际浏览器列表为空，HTTP跨学生详情404；退出后旧会话401。正式演示API404，删除URL参数不能绕过认证。
6. HTTP负例：未登录401、缺CSRF403、Student处理403、Staff创建403、旧状态409、两学生隔离、登录旋转旧会话401、退出旧会话401；全部成功。没有为了验证而新增用户数据。
7. 登录和核对表单375/800/1280无文档横向溢出；375 Staff弹窗宽324px且无溢出。Enter登录/切换、Escape关闭详情可用。首页375和1280与main的背景、字体、标题、圆角/宽度计算样式一致，并保留两组截图。学习筛选/详情/完成后恢复、课程展开、行政入口在独立浏览器正常；原用户浏览器Mock记录未触及。

截图：pr-b-login-{375,800,1280}.png、pr-b-review-{375,800,1280}.png、pr-b-staff-working.png、pr-b-student-done.png、pr-b-second-student.png、pr-b-home-{base,auth}-{375,1280}.png。API、初始化、在线用量和布局证据同目录。使用本地模拟数据，不公开运行时缓存或密码。

## 启动、边界与回退

- 按 README 当前交付节：Python3.12、原锁定依赖；保留已有 config.local.yml。模板密码/API Key 为空；仅本地明确启用初始化，自己选择12–128字密码。初始化后可关闭开关并从私密YAML移除账户明文密码，数据库仅保留加盐scrypt哈希。环境变量优先；生产默认禁用初始化，HTTPS Secure Cookie。
- FastAPI同源 `/` 登录，用户菜单切换/退出均真正终止会话；HttpOnly/SameSite Strict、随机持久会话、写入CSRF/同源验证。无开放注册、找回/改密、OAuth或账户后台，不等同生产学校认证。其他模块仍为原Mock业务，本次仅保证M04服务端账户隔离。
- 明确旧学生关联只首次初始化使用；不自动认领、不混合、冲突拒绝。会话固定到期；刷新丢失未提交的内存草稿；切换账号清除旧草稿。模型可波动，人工核对必须保留；本轮1次在线样本只是回归证据，不替代已记录24样本评估或宣称准确率。
- PR B 尚未合并，main仍是PR A，可继续原Worktree/服务。代码回退到PR A时保留全部配置、DB和auth表，不删除数据；旧代码仍可读原repair表。独立Node Mock可用，不能在Auth服务上删参数假装回退。PR B合并或撤销必须另获PO授权。
