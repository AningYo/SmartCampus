# S2-AUTH-01 — Auth Lite

当前集成更新：PO 已完成五项手动验收并授权基于 PR A 合并后的 main743367b 整理独立 PR B，尚未授权合并。源代码 b6a0cb5 保留，最新集成任务以 S2-PR-B.md 为准；下文保留原实施/审查阶段记录，原“不推送”阶段已由本次明确 PR 准备授权取代。

状态：实施与独立 QA 完成（最新验收修复代码 9ee5485，JS82/Python203；账户切片 ae02c77）；待 PO 最终验收。唯一代码实施与集成责任人：技术负责人。未推送或合并。

## 输入与依赖
- 批准来源：PO 本轮 S2-AUTH-01 开发授权；需求 AUTH-01 登录/退出/持久化，AUTH-02 服务端角色与隔离，AUTH-03 安全会话/CSRF，AUTH-04 显式本地幂等初始化及数据兼容，AUTH-05 正式 UI。
- 补充授权 AUTH-06：用户菜单切换账号，先结束服务端会话再登录其他账户；不使用前端角色切换或免验证 Staff 登录。仅菜单、既有认证交互及对应测试增量。
- 验收缺陷补充授权（基线 6a2064c）：修复多样化故障描述被关键词清空、支持明确寝室格式规范化；允许 repair_ai.py、repair-pilot.js 与针对性测试/交付记录，不改工单接口/schema/权限/状态机。未知/歧义地点不猜测，原文保留供用户核对；此增量需重新独立 QA。
- 基线：`e0f7a9d3d1dabe14c464a1ca0e8cd1ea392afd9c`，干净；基线 Python 153 / JS 71 通过。
- 完整依赖：Sprint 2 `610ba73` → S2-FIX-01 `1d88986` → S2-UX-01 `e0f7a9d`。当前 main `9b459ce` 尚不包含上述工作。
- 分支：`feature/S2-AUTH-01-auth-lite`；独立 Worktree `../SmartCampus-worktrees/s2-auth-01-auth-lite`。
- 设计权威：docs/design/ 四份规范；复用现有令牌、组件、用户菜单及导航。此次 PO 授权覆盖 AGENTS 中旧阶段限制，仅限本任务。

## 边界与允许路径
- backend/auth.py、auth_config.py、app.py、run.py、repair_ai_config.py、config.example.yml、README.md、相关测试；现有工单表、业务接口及状态机保持。
- dist/auth.js、app.js、repair-api.js、repair-pilot.js、登录作用域样式；对应 JS 测试。
- 本任务卡与交付文档。忽略的本地配置/测试 DB/截图仅作本机验收，不进入 Git。
- 不修改其他模块业务、model.js、首页主体设计，不增加注册/密码恢复/管理后台、LLM 能力或依赖框架。

## 数据兼容与安全
- 增量创建账户/会话表，不删除或重新归属现有工单、历史或 Mock 数据。
- 新账户默认新工单身份；仅首次初始化的显式 legacy_student_id 配置可关联旧学生 ID，保持原工单内容及幂等键；冲突拒绝，不覆盖已存在账户。
- 生产默认禁用开发账户初始化；本地配置不得提交。密码加盐 scrypt，持久会话只存随机令牌摘要；HttpOnly/Strict Cookie，生产 Secure，写入 CSRF 校验。
- 原演示码 API 仅保留在显式 testing=True 的自动测试适配中，正式运行不注册；技术工具不能进入正式 UI。

## 可观察验收
正确/错误登录、退出、刷新/重启会话、Student/Staff 导航、未登录/跨角色拒绝、两学生隔离；幂等初始化不重置密码；旧数据零改写；AI 解析无工单写入、用户确认唯一写入、幂等及 Staff 冲突保持；正式页面无 CDK/前端角色切换/异常控制；375/800/1280 与键盘；原有 Python/JS + 新认证回归；独立只读 QA。

AUTH-06：Student → 切换账号 → Staff → 切换账号 → Student；原会话失效，登录失败不授予角色，切换网络失败保持原身份，双击及业务执行期间保护；另一个 Student 看不到原 Student 工单。

## 集成与回退
依赖 PR 按 Sprint 2 完整基线先验收，再审查本任务差异（base e0f7a9d）。本授权不允许推送/合并。保留全部既有 Worktree、数据库、私密配置。回退代码至上述基线或直接使用旧 Worktree；新增 auth 表不影响旧 repair 读取，不做数据库逆向删除。
