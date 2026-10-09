# S2-M04-AI — Online AI Repair Parsing

状态：2026-10-09 Product Owner 本会话正式批准，实施中；主协调者为唯一主要代码实施者，独立 QA 只读审查。没有合并或启动其他模块的授权。

阶段更新（2026-10-10）：配置增量精确代码 `39963da4fe4bf83a81d5c9f21647f99bf1c4a870` 独立QA PASS，Python103/JS61。用户授权本地凭据已用于真实DeepSeek单条成功、同批24条在线对比及浏览器在线AI→确认创建→Staff受理/完成→Student查询；报告保留真实response_id、Tokens和估算费用。独立QA另已重算在线报告并只读核对截图/数据库，证据内部一致性PASS；追加真实API前后全行一致快照，不把审图写成QA亲自操作。人工gold复核及PO最终验收待办，不宣布Sprint2通过，不push/PR/merge。

2026-10-09补充授权CFG01–CFG03（本会话，输入SHA88bfaca）：持久本地YAML、环境变量>YAML>非敏感默认、明确脱敏错误及必要测试；新增允许`.gitignore`、`backend/config.example.yml`、`backend/repair_ai_config.py`、`backend/requirements.txt`仅锁PyYAML、`backend/tests/conftest.py`仅隔离配置／网络、`backend/tests/test_repair_ai_config.py`及README／本任务交接。沿用当前Sprint2分支／Worktree作为增量收尾，不新建独立Sprint。用户随后明确授权使用其提供的Key，只能写本Worktree被忽略的`backend/config.local.yml`，若存在不得覆盖，不把密钥作为源码默认值；自动测试不读取真实本地配置。通过后继续真实DeepSeek验证，不扩大页面或业务接口，真实失败如实报告。

基准：main 9b459ceef1a028c2e5872f36492ce5882607a67f（Sprint 1 PR #1 已合并）。分支 feature/S2-M04-online-ai；独立 Worktree C:/Users/77259/Documents/SmartCampus-worktrees/s2-m04-online-ai。不复用 Sprint 1 Worktree，不复制主目录未提交文档和用户文件。

输入：本会话 Sprint 2 正式授权；基准的 AGENTS、Project-Index、Product-Baseline、Architecture-Baseline、Collaboration、Tasks、Decisions；docs/design/ 四份规范和 PAGE_INVENTORY；S1-M04 与 S1-UI-01 任务／交接。旧阶段限制仅被本次明确 M04 授权覆盖。

需求 AI01：不超过500字，学生主动请求服务端在线结构化解析，无浏览器密钥。AI02：device/description/location 可空；missing_fields/uncertain_fields/status 经 Pydantic、原设备枚举和业务白名单校验；不以“其他”伪装确定。AI03：解析无 SQLite／历史写入，无模型工具；沿用可编辑表单和原确认创建。AI04：迟到响应不覆盖编辑、视图／身份切换；区分在线提取、规则模拟、资料补全、手工修改来源。AI05：超时／限流／网络／非法结构／未知枚举／歧义／超范围处理，原文和手工入口保留，禁止失败自动Mock。AI06：固定模拟样本，规则与真实模型原始输出比较；设备、地点、故障、缺失／不确定、编造、延迟、失败率、Token与费用；真实在线与故障注入分开报告，不预先承诺准确率。

允许修改：backend/app.py（只增解析端点／配置注入，不改既有维修权限／API）、backend/run.py（服务端配置说明）、新增 backend/repair_ai*.py、backend/evaluate_ai.py、backend/tests/test_repair_ai*.py；dist/repair-pilot.js、必要dist/repair-api.js和M04作用域styles.css；tests/repair-ai*.test.mjs、tests/fixtures/repair_ai_cases.json、tests/helpers/repair-rule-baseline.mjs；必要 README、.env.example（占位说明，无密钥）、docs/tasks/S2-M04-AI.md、docs/handoffs/S2-M04-AI.md、docs/evaluation/S2-M04-AI.md、docs/Tasks.md、docs/Decisions.md、docs/Architecture-Baseline.md、docs/Project-Index.md。保留已有测试，不重写旧JS模型；HTTPX已锁定可复用，优先不增依赖。

禁止修改 backend/store.py、backend/schemas.py 的既有业务契约、旧 backend/tests/test_repairs.py、其他五模块、首页/导航视觉、共享组件/令牌/动效、Sites配置；不引入RAG、Agent框架、向量库、不迁移用户数据；不提交密钥、运行演示码、数据库、环境。

实现接口：POST /api/repair-parses，Student会话、同源JSON，输入 text + request_version；结果上述六字段，附可信来源／供应商模型／版本及只含计量的元数据。它不是 POST /api/repairs 的替代，解析模块不接触 RepairStore。2026-10-09 PO 明确改选 DeepSeek 官方 API、deepseek-flash、非思考模式。采用 OpenAI 格式 Chat Completions、JSON Object；它不是服务端 JSON Schema 保证，应用端必须做严格 Pydantic 和业务校验。当前工程没有 OpenAI SDK，模型调用复用已锁定 HTTPX；本地配置仅新增PyYAML6.0.3，无新框架。无工具、无自动重试，API Key只读服务端环境或被忽略的本地YAML。官方依据：https://api-docs.deepseek.com/guides/json_mode/ 与 https://api-docs.deepseek.com/guides/thinking_mode/（2026-10-09核对）。

前置与限制：最初要求先完成无凭据实现；随后PO明确授权暂存和使用其提供的Key，后续真实在线测试默认使用本Worktree本地YAML，自动测试保持隔离。真实成功和对比已实跑，但样本为实施者预标注、human_reviewed=false，不能称人工已批准金标准；PO验收尚未完成。

验收：旧JS50/Python23全部保留通过；新增真实HTTP适配器MockTransport故障／服务端校验及无业务写入证据；异步JS延迟响应编辑／身份／视图切换负例；三尺寸及Student→Staff→Student回归；至少一次真实模型成功、固定样本在线对比及费用实录；精确提交独立QA，PO最终验收另行处理。没有凭据时仅在线部分待验证，明确报告阻塞。

回退：可只使用规则模拟或普通表单继续Sprint1 API；未配置Key不影响业务。需要撤回代码时使用获批revert恢复9b459ce，不删除SQLite/localStorage、不强推、不清理旧Worktree。交接包含文件、SHA、检查、实际／未运行证据、成本／限制与回退。
