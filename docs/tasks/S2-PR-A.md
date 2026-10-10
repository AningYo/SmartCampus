# S2-PR-A — Sprint 2 最终 PR 集成

状态：PO 已授权整理、推送与创建 PR；未授权合并。集成唯一维护者：技术负责人。

- 需求依据：本轮 PO 最终 PR 集成授权，PR A 含真实 DeepSeek、YAML、S2-FIX-01、S2-UX-01、已批准 UI 与必要测试；不含 Auth Lite。
- 基线：远端/正式 main `9b459ceef1a028c2e5872f36492ce5882607a67f`；集成起点 UX `e0f7a9d3d1dabe14c464a1ca0e8cd1ea392afd9c`（含 Online AI 610ba73 与 FIX 1d88986）。额外已验收 M04 校验修复源 `d62289b`/`9ee5485`，Auth 最终 `b6a0cb5` 仅作为只读差异来源。
- 分支/Worktree：`feature/S2-PR-A-integration` / `C:/Users/77259/Documents/SmartCampus-worktrees/s2-pr-a-integration`；原 Worktree/用户文件/数据保留。
- 允许：继承 UX 完整提交链，移植 M04 repair_ai.py 的最终校验、repair-pilot.js 的原文保护/简称提示及对应测试；测试仍使用 PR A 原演示 create_app 与 testing=True 的测试 Host 白名单，不引入账户接口；集成 README/任务/交付文档。
- 禁止：auth.py/auth_config.py/auth.js/auth.css、账户表/会话/API/初始化、正式登录入口、Auth task/handoff、业务 store/schema/Staff 状态机改动、其他模块业务、密钥/用户 DB/运行缓存/venv 入 Git；不推 main、不合并。
- 验收：最终独立 Python/JS/语法/依赖检查、独立 QA 精确提交、真实浏览器 Student→Staff→Student、解析零写入、首页/Mock 回归、敏感扫描；远端 PR diff 与本地一致，CI 实际结果。
- PR B 依赖：PR A 合并后才执行。若 squash，以合并后 main 创建新 Auth 集成分支，只移植最终 Auth 与 PR A 的差异，不合并原祖先链、不重复 Sprint 2；该增量再全量验收。
- 回退：PR A 未合并无需撤销 main；保留任务 Worktree与所有配置/数据。合并后回退须另获 PO 授权使用 revert，不删除数据，不自动回退 Mock 写入。
