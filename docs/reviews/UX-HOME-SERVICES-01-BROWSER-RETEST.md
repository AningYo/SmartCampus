# UX-HOME-SERVICES-01 修复后独立浏览器复测

2026-10-11；独立审查者 `/root/ux_home_browser_retest`。结论：**PASS（本次定向复测范围）**。初审 QA-UX-01 / P1 的独立浏览器关闭条件已满足；本报告与原 QA 报告合并使用，不替代 PO 验收或合并授权。

## 精确版本与验证环境

- 审查代码 `e1d2fa74265045f7e9eb9d5c2a98d4af56143c3f`，开始及结束 `git rev-parse HEAD` 一致。
- Worktree `C:/Users/77259/Documents/SmartCampus-worktrees/ux-home-services-01-home-cards`，分支 `fix/UX-HOME-SERVICES-01-home-cards`。读取实际 AGENTS、项目索引、产品/架构/协作基线、任务卡、原 QA 报告及运行 harness。
- 本人新建独立后台 IAB tab，实际操作 `http://127.0.0.1:4227/?motion=off#home`；本代理浏览器能创建不设置 visible 的 tab。原 QA 代理失去 surface 的事实保留，不能把恢复尝试本身算作通过。
- 4227 使用真实 Auth、领域 API 与隔离 SQLite，模型 transport 是明确模拟响应。只操作合成账号及隔离运行数据；未读取私密 YAML、真实 API Key、用户数据库，没有在线费用。合成登录密码只用于本机登录，不打印/写报告。
- 未修改源码/测试、未提交。仅新增本报告，截图在被忽略的 `backend/.runtime/`。主协调者正在维护 README/handoff 文档，不属于本次代码变更。

## 本人实际操作与结果

| 项目 | 可复现步骤 / 观察 | 结果 |
| --- | --- | --- |
| QA-UX-01 原迟到详情 | 控制文件设置 `delay_path=/api/repairs/RP-a017b357969e4e3d99dfedf05719f9b9, delay=5`；Student B 首页点击本人报修摘要，立即输入“今天的课表”并开始办理。五秒后卡片仍是学习日程/今日课表，`#home-card-detail` 为空，焦点 BODY，没有旧报修详情抢焦点 | PASS |
| 加载详情 Escape | 同一慢读取打开后，真实显示“正在读取工单详情”和“关闭工单详情”；按 Escape。响应到达后详情仍为空，焦点恢复原记录按钮，没有复活 | PASS |
| 路由切换 | 慢详情开始后点击校园服务；响应到达后仍是目录标题，原生 dialog.open 为 false，焦点 H1，没有旧详情覆盖目录 | PASS |
| 新详情优先 | 慢报修详情开始后点击本人材料摘要；当前卡片及详情成为在读证明。旧报修返回后详情标题仍在读证明，正文按详情模式隐藏，没有旧工单覆盖 | PASS |
| 账号切换 | 慢报修详情开始后经用户菜单切换账号，Student B → Student A。新账号首页原文为空、没有旧卡片，摘要为新账号本人记录；旧结果未恢复前账号工单 | PASS |
| 材料关闭桥接与重提 | 实际登录 Staff，在审核页对 Student A 原申请填合成备注并退回；切回 Student A，首页摘要打开退回详情，点击“修改并重提”。详情关闭，原位正文恢复可编辑表单，原用途保留、焦点申请用途；改为合成实习项目并确认重提，原申请待审核、首页回执与摘要更新 | PASS |
| 未知写入快照 | `drop_after_write=/api/repairs` 注入创建真实完成但503响应丢失；首页确认后字段禁用，描述快照“独立 e1d 复测未知结果：空调不制冷”保留，按钮“重试原提交”。再输入预约需求，原工单宿主仍在并提示先核对原提交 | PASS |
| 原请求重试 | 恢复控制文件 `{}`，点击重试原提交，显示报修已提交，原位摘要更新。只读 SQLite 查该合成描述记录数 **1**，没有再次创建 | PASS |

首次 Escape 定位误用“关闭”无匹配，工具操作失败后根据真实 DOM 重新定位“关闭工单详情”再完整开始慢读取并操作；上述通过证据来自重新执行成功的步骤，不把无匹配尝试算通过。

## 文件与证据

- 原 P1 修复位置：`dist/repair-pilot.js:138` 的 detailTicket/identity/home/view 守卫；`dist/app.js:412` 的领域宿主归属、`:436` 的四域 invalidateDetail 关闭桥接；`dist/unify.js:134` 的 detailOwner。
- 材料生命周期：`dist/administration.js:192` 的版本/宿主守卫；`:263` 的回到可编辑正文；`:291` 的重提复用原流程。
- 截图：`backend/.runtime/qa-retest-late-card.png`、`qa-retest-escape.png`、`qa-retest-account-clear.png`、`qa-retest-unknown-protected.png`、`qa-retest-unknown-recovered.png`。均由本审查者实际浏览器捕获，无真实用户数据或密码。
- 本人只读查库输出 `unknown_repair_count 1`；开始/结束 SHA 一致。最后控制文件恢复 `{}`，视口 reset 默认，没有操作或关闭用户原有 tab、未清数据库。

## 与其他证据的界限

原 QA 的六类旅程、18组导航几何、Student/Staff、模拟异常与初审214项测试是**引用原独立 QA**；修复版235项 JS/语法/差异结果也是**引用原 QA 独立执行**，本审查者不冒称重新运行全量测试。实现者471项 Python与原27次在线评估是引用已登记证据；本轮没有重新在线评测，模拟解析不能算真实模型证据。

本次本人主要操作1280×720、motion=off，键盘 Escape、真实账号切换及提交恢复；375/800/1280布局、正常动效、更多键盘与未变化业务回归复用原 QA 和实现者证据，未重复全量。未运行远端 CI；本轮禁止推送。生产部署、完整WCAG、学校接口或真实证明签发未验证且不在本次范围。

没有新阻塞缺陷。未知结果期间禁止新卡替换宿主是已登记安全限制；草稿保存在当前会话内存，硬刷新不保证恢复。交付/整体验收由主协调者与 PO 决定。
