# S2-FIX-01 — M04 AI 提取与服务端校验缺陷修复

状态：2026-10-10 PO本会话正式授权；实施完成，精确代码4c93c66独立QA PASS（Python153/JS64），待PO验收；Sprint2最终验收/合并尚未授权。评估见docs/evaluation/S2-FIX-01.md，交接见docs/handoffs/S2-FIX-01.md。

输入：基准610ba73b38abe4609efdaa18b8abbe43803fe5a9；在线代码39963da；固定样本m04-synthetic-v1及已保存ai-live-evaluation.json（SHA256见回放报告）；独立「产品经理」2026-10-10最后复核报告，建议有条件通过。PM按语义复核，不将实施者旧gold标志自行改成人工金标准，也不改原始响应来提高指标。

批准需求：FIX01明确寝室地点安全规范化及P0六例保留；FIX02否定纠正C15保留照明，真实多故障设备仍待选择；FIX03无报修C16、无关/干扰C21/C22为invalid_input；FIX04保留C17/C18范围拦截；FIX05 C13保留明确故障现象、C05仅从明确原文恢复地点；FIX06固定原始响应离线前后回放、针对性测试，分开报告模型原始/服务端/可提交性。

唯一实施者：技术负责人。按AGENTS独立分支fix/S2-FIX-01-ai-validation；Worktree C:/Users/77259/Documents/SmartCampus-worktrees/s2-fix-01-ai-validation。不覆盖Sprint2 Worktree、本地Key、数据库或预览4196。

允许路径：backend/repair_ai.py（仅提取校验/必要语义护栏和来源元数据）；新增backend/replay_ai.py（离线复用现有真实原始结果，禁止联网/SQLite写入）；backend/tests/test_repair_ai.py仅更新批准变更所涉及的旧否定和原文明示地点断言（不删除旧测试）；新增backend/tests/test_repair_ai_fixes.py、test_repair_ai_replay.py；新增tests/fixtures/repair_ai_saved_outputs.json（仅原24条合成已保存在线输出、原SHA/response_id）；dist/repair-pilot.js仅消费已有field_sources并增加确定性原文提取标签，tests/repair-ai.test.mjs必要来源/拦截回归；docs/tasks/S2-FIX-01.md、docs/handoffs/S2-FIX-01.md、docs/evaluation/S2-FIX-01.md、docs/Tasks.md、README.md必要运行说明。共享维护者为技术负责人，QA仅只读审查。

排除：不改Prompt/模型/依赖/配置机制、业务API/store/schemas/SQLite/Staff状态机、用户确认/幂等、其他模块、共享组件/样式/首页；不读取或复制真实Key，不重新调用付费模型，不改旧gold或既有线上原始结果；不push/PR/merge/清理。

验收：P0六处地点可经原RepairCreate直接验证且有原文依据；C15保留照明及真实故障，C13设备不确定且完整故障可编辑；C16/C21/C22无效，C17/C18超范围，C05唯一明确地点恢复并真实标明系统来源；不完整/多栋/多房间/编造/异常结构负例仍拒绝，字段列表一致；全量Python/JS回归、原样本原始/之前/修复后逐例报告和新增费用0；独立精确SHA QA后交PO验收。

回退：保留基准610ba73与原4196服务/数据；修复代码需撤回时由PO批准revert此分支提交，不删除任何SQLite/localStorage/config；不自行集成至main或宣告Sprint2完成。
