# S2-PR-B — Auth Lite 独立增量集成

状态：PO 已验收账户功能，正式授权 PR A 合并后整理、测试、独立 QA、推送和创建 PR B；不授权合并 PR B。UNIFY 继续暂停，无新业务模块。技术负责人为唯一集成写入者。

- 基线：main `743367bb8d940f19b00c440faed1203ae1032d4f`，PR #2 已合并；验收 HEAD `3c97a2b3363ffc288bb1e695da0d837e97fa5b4b` 与 main 树完全一致。源 Auth 已验收 `b6a0cb544a62169248e3e21a7477f760f7cd4ad8`。
- 分支/Worktree：feature/S2-PR-B-auth-lite / C:/Users/77259/Documents/SmartCampus-worktrees/s2-pr-b-auth-integration。保留全部既有 Worktree、配置、数据与正式目录用户文档。
- 需求：AUTH-01 登录/退出/持久会话；AUTH-02 服务端角色与学生数据隔离；AUTH-03 Cookie/CSRF；AUTH-04 本地显式幂等初始化/旧工单安全兼容；AUTH-05 正式 UI；AUTH-06 安全切换账号。此次仅集成已验收实现，不新增功能。
- 允许：将 Auth 最终与 PR A 的必要代码差异移入 backend/app.py/auth.py/auth_config.py/run.py/repair_ai_config.py/config.example.yml/backend/tests/test_auth.py，dist/app.js/auth.js/auth.css/repair-api.js/repair-pilot.js/styles.css，以及 tests/auth/repair-ai/repair-ui/repair-ux 测试；README、Tasks、Auth任务/交付及本集成文档。
- 禁止：回退 PR A 文档/评估；更改 repair_ai.py、store.py、schemas.py、业务API/幂等/Staff状态机、首页主体/其他模块、依赖或在线模型；不复制真实私密 YAML/密码/Key，不删除工单、不启动UNIFY、不推main、不合并本PR。
- 验收：独立完整 Python/JS/语法/依赖检查；代码文件与 Auth 已验收源逐项相同且 PR A 修复无差异；实际隔离浏览器 Student→Staff→Student、登录失败/退出/旧会话失效/两学生隔离、AI→确认→Staff完整业务、刷新与重启持久化；安全扫描/远端PR差异与CI、独立精确提交QA。现有正式用户数据不作测试。
- 回退：未合并时main仍为已验收PR A；旧Worktree/配置/DB全保留。新增Auth表不逆向删除；可恢复PR A旧代码，现有repair表/历史保持。任何后续合并/撤销由PO另批。
