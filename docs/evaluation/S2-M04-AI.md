# S2-M04-AI 无凭据验证与在线评测准备

状态：本地实现及故障注入可检查；真实 DeepSeek 调用、在线模型对比、样本人工复核、独立 QA 与 PO 验收尚未全部完成。不是 Sprint 2 验收通过记录。

独立无凭据QA已对 `e2541cd80c571fb2a337683ff9f4652f70deefd8` 复核PASS：Python73/JS61、依赖、语法、保护范围及两个P2修复通过。在线兼容性及效果、人工标注、实际费用和PO验收不包含在该PASS里；真实调用准备好后先通知PO。

模型：PO 指定 DeepSeek 官方 `https://api.deepseek.com`、`deepseek-flash`，Chat Completions 请求显式 `thinking.type=disabled`、`response_format.type=json_object`。模型别名可能随供应商更新；真实响应 model、response_id、usage 必须实录。JSON Object 不承诺业务合法或 JSON Schema；Pydantic 严格六字段及业务校验独立执行。没有现成 OpenAI SDK，复用已锁定 HTTPX 0.28.1，不添加框架／依赖。

依据（2026-10-09实读）：[JSON Output](https://api-docs.deepseek.com/guides/json_mode/)、[Thinking Mode](https://api-docs.deepseek.com/guides/thinking_mode/)、[模型与价格](https://api-docs.deepseek.com/quick_start/pricing/)。官方 JSON Output 说明可能返回空内容，本实现将其报错，不补造结果。

## 可重复样本与计量

固定 `tests/fixtures/repair_ai_cases.json` 共24条完全模拟描述。覆盖明确4、同义口语4、缺失4、多设备／歧义／否定4、超范围3、指令干扰2、无效1、歧义地点1、空调漏水1。实施者预标注，`human_reviewed=false`：需要 PO／产品经理逐项审阅 gold，尤其 C13–C16/C20–C23；未复核不得称人工金标准或宣称准确率达标。

`python -m backend.evaluate_ai`：调用实际未改的 `dist/intent.js`，默认不联网、不打开业务数据库、不用模拟模型代替在线模型。规则原始输出和映射后的六字段分开保留，映射补充缺失列表、不人为加入不确定识别能力。默认结果 `backend/.runtime/ai-evaluation.json` 被 Git 忽略。

本轮实际规则运行24/24（基于待复核预标注，仅作暂定观察）：设备17/24，地点18/24，故障片段17/24，状态13/24；缺失 precision 20/33、recall 20/23；不确定 recall 0/3。gold 无字段但规则输出非空6个，原文无据字段0个（前者与编造无据分开统计）。规则调用失败0/24，未识别业务输入通过提取／状态指标体现，不伪装为网络失败。延迟每次运行记录，不稳定的亚毫秒数字不作为性能保证。

`python -m backend.evaluate_ai --live --limit 24`：**需要本机真实 Key 且将产生费用，当前未执行**。完全同批原文逐条调用 provider，保留未经业务校验的 raw，再单独记录 server_checked；超范围样本也直接调用 provider 作原始对比，评测代码不能访问工单库。在线时禁止用 HTTPX MockTransport 作为供应商证据。限流／余额／认证失败即中止剩余调用；其他失败按样本记录，不自动重试。总 deadline 20秒；无密钥则命令明确停止。

报告包含时间、Git SHA、样本 SHA256、prompt版本、人工复核状态、实际模型／response_id、原始JSON、校验结果、设备／地点／故障／状态匹配率、缺失及不确定 precision/recall、gold缺失非空与无据字段计数、延迟 mean/p50/p95、失败率、Tokens及估算费用。非法结构按失败计，不让异常字段导致评测崩溃。缺失usage／核心Token数返回null，未知cache也为null；聚合measurement_status为partial时总计量／费用未知，仅记录known_partial_tokens，失败调用可能仍有费用，绝不据默认0虚报零成本。合成样本报告无真实个人数据；不收集 reasoning_content 或密钥。

真实 API 结果：**未运行**，样本0条，Token费用0；不据此断言模型效果、延迟、可靠性或兼容性已通过。

官方当前美元单价／百万Token：Flash缓存命中$0.003–0.006、未命中$0.15–0.30、输出$0.60–1.20（低峰／高峰）。报告按实际 Token 提供范围估计，供应商账单为准；费用配置和账号额度并不由 ChatGPT Plus 提供。价格／别名需实测时再核对。

## 故障注入与业务回归

Python 本地自动测试覆盖真正的 HTTP 适配器请求体和 mock HTTP 响应，不连接供应商：超时、网络、429、401/403、402、500、重定向拒绝、截断、空内容、非法JSON、工具调用、未知枚举、额外字段、超限、重复字段列表、缺失、歧义、编造地点与诊断、伪造ready；检查解析前后的既有 SQLite 工单／历史全行一致。默认不记录用户原文或响应；异常对外只有脱敏消息。

JS 新增异步控制器测试：编辑／清空描述、进入手工表单、规则解析、切换身份、离开路由、版本错误均不得应用迟到结果；请求不附资料寝室／手机号；未知设备为待选择；AI失败保留原文，不自动规则或Mock；创建仍须原确认步骤。

浏览器真实本机业务回归在独立4194端口／新 `backend/.runtime/s2-browser.sqlite3`：无Key点击在线AI返回503并保留原文，工单列表仍空；显式规则整理→核对→确认创建→Staff受理→完成→Student查看三条历史，Student无处理按钮。测试工单 RP-3bfcd00727fb4e4882329401ba506ab5，仅合成数据，未触碰 Sprint1 数据库。截图位于被忽略的 `artifacts/local/s2/`。390/800/1280px入口无横向页面溢出，临时视口已复原。重启持久化由保留的 Python 原业务测试覆盖；浏览器重启复核另见交接实际结果。

本轮实际停止并重启4194，原会话失效，使用本次新Student演示码登录，SQLite已完成工单仍可见。首页、学习、行政和旧Mock报修均完成浏览器页面冒烟，没有在这些模块创建／重置任何用户记录。Python73、JS61本地测试通过；原Python23／JS50全部保留。独立QA曾发现同栋多房间护栏及缺usage虚报零计量缺口，已补充检测／未知计量与六条正负回归测试，待精确修复提交复核。

业务契约、store.py、schemas.py、旧JS/Python测试、首页／其他五模块保持原文件内容。M04作用域新增样式；规则行为未重写。当前局限：业务护栏词表保守，多设备／否定可能要求人工澄清，合法同义表达也可能被过滤；模型不同原始表现与校验后表现应分开分析，最终写入仍受确定性API和用户确认控制。
