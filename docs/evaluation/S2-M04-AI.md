# S2-M04-AI 配置、真实在线验证与暂定基线

状态（2026-10-10）：本地配置与自动测试完成；真实DeepSeek成功、24条模型/规则对比及在线浏览器闭环已实跑。独立QA只读重算报告和核对截图/数据库，证据内部一致性PASS；样本人工复核及PO最终验收待办。不是Sprint2验收通过记录。

独立无凭据QA已对 `e2541cd80c571fb2a337683ff9f4652f70deefd8` 复核PASS：Python73/JS61、依赖、语法、保护范围及两个P2修复通过。在线兼容性及效果、人工标注、实际费用和PO验收不包含在该PASS里；真实调用准备好后先通知PO。

模型：PO 指定 DeepSeek 官方 `https://api.deepseek.com`、`deepseek-flash`，Chat Completions 请求显式 `thinking.type=disabled`、`response_format.type=json_object`。模型别名可能随供应商更新；真实响应 model、response_id、usage 必须实录。JSON Object 不承诺业务合法或 JSON Schema；Pydantic 严格六字段及业务校验独立执行。没有现成 OpenAI SDK，复用已锁定 HTTPX 0.28.1，不添加框架／依赖。

依据（2026-10-09实读）：[JSON Output](https://api-docs.deepseek.com/guides/json_mode/)、[Thinking Mode](https://api-docs.deepseek.com/guides/thinking_mode/)、[模型与价格](https://api-docs.deepseek.com/quick_start/pricing/)。官方 JSON Output 说明可能返回空内容，本实现将其报错，不补造结果。

## 可重复样本与计量

固定 `tests/fixtures/repair_ai_cases.json` 共24条完全模拟描述。覆盖明确4、同义口语4、缺失4、多设备／歧义／否定4、超范围3、指令干扰2、无效1、歧义地点1、空调漏水1。实施者预标注，`human_reviewed=false`：需要 PO／产品经理逐项审阅 gold，尤其 C13–C16/C20–C23；未复核不得称人工金标准或宣称准确率达标。

`python -m backend.evaluate_ai`：调用实际未改的 `dist/intent.js`，默认不联网、不打开业务数据库、不用模拟模型代替在线模型。规则原始输出和映射后的六字段分开保留，映射补充缺失列表、不人为加入不确定识别能力。默认结果 `backend/.runtime/ai-evaluation.json` 被 Git 忽略。

本轮实际规则运行24/24（基于待复核预标注，仅作暂定观察）：设备17/24，地点18/24，故障片段17/24，状态13/24；缺失 precision 20/33、recall 20/23；不确定 recall 0/3。gold 无字段但规则输出非空6个，原文无据字段0个（前者与编造无据分开统计）。规则调用失败0/24，未识别业务输入通过提取／状态指标体现，不伪装为网络失败。延迟每次运行记录，不稳定的亚毫秒数字不作为性能保证。

`python -m backend.evaluate_ai --live --limit 24`：需要本机真实Key且将产生费用，2026-10-10已按用户明确授权实跑。完全同批原文逐条调用provider，保留未经业务校验的raw，再单独记录server_checked；超范围样本也直接调用provider作原始对比，评测代码不能访问工单库。真实调用未使用MockTransport。限流／余额／认证失败即中止剩余调用；其他失败按样本记录，不自动重试。总deadline20秒；无密钥则命令明确停止。

报告包含时间、Git SHA、样本 SHA256、prompt版本、人工复核状态、实际模型／response_id、原始JSON、校验结果、设备／地点／故障／状态匹配率、缺失及不确定 precision/recall、gold缺失非空与无据字段计数、延迟 mean/p50/p95、失败率、Tokens及估算费用。非法结构按失败计，不让异常字段导致评测崩溃。缺失usage／核心Token数返回null，未知cache也为null；聚合measurement_status为partial时总计量／费用未知，仅记录known_partial_tokens，失败调用可能仍有费用，绝不据默认0虚报零成本。合成样本报告无真实个人数据；不收集 reasoning_content 或密钥。

真实API证据：精确代码 `39963da4fe4bf83a81d5c9f21647f99bf1c4a870`，prompt `m04-extract-v2-deepseek-json`，dataset `m04-synthetic-v1`，SHA256 `a0f3a9b8e78d3a3a645e2b15d517fc38857d55e5a1620e11c5f85faf3bbff546`。忽略目录中 `backend/.runtime/ai-live-smoke.json` 和 `ai-live-evaluation.json` 保留逐条合成原始输出、校验后结果及供应商ID/usage，不包含Key。单条smoke的response_id=`7330f417-e0f2-4b2e-9943-f06899ddade1`，model=`deepseek-flash`，1185.95ms，输入325/输出37/合计362 Tokens，返回空调、南湖3栋512及“不制冷了”，通过Pydantic和业务校验。日期为香港2026-10-10，报告UTC2026-10-09T16:02:10Z。

固定24条真实在线结果（预标注未人工复核，非通过阈值）：

| 指标 | 旧规则 | 模型原始输出 | 服务端校验后 |
| --- | --- | --- | --- |
| 合法结构 / 样本 | 24/24 | 24/24 | 24/24 |
| 设备匹配 | 17/24 | 24/24 | 23/24 |
| 地点匹配 | 18/24 | 16/24 | 16/24 |
| 故障片段匹配 | 17/24 | 15/24 | 16/24 |
| 状态匹配 | 13/24 | 16/24 | 13/24 |
| 缺失 precision / recall | 20/33、20/23 | 21/28、21/23 | 22/25、22/23 |
| 不确定 precision / recall | 无预测、0/3 | 3/4、3/3 | 3/11、3/3 |
| gold缺失但输出非空字段 | 6 | 2 | 1 |
| 原文无据字段 | 0 | 0 | 0 |

模型结构/调用失败0/24；这不表示24条语义都正确，也不证明生产可靠性。模型延迟mean1062.22ms、p50 994.825ms、p95 1616.16ms。实际usage输入7742、输出914、合计8656、cache命中3072，计量完整；按官方美元单价范围估算USD0.001258116–0.002516232，仅该24条批次，不包括smoke及浏览器调用，不是实际账单。2026-10-10复核官方价格与报告2026-10-09单价一致。浏览器单条调用没有单独保存usage，不虚报全轮总成本。

观察限制：地点指标只消空白，附加“寝室”等合法表述也会判不匹配；故障指标用gold片段包含匹配，“不制冷了”可能不包含预标注较长片段。不得为提高分数改gold或原始输出。保守确定性护栏能要求人工澄清，但会增加uncertain假阳性、降低状态匹配；待人工复核样本/指标后再决策，不在配置任务中调模型或扩功能。

官方当前美元单价／百万Token：Flash缓存命中$0.003–0.006、未命中$0.15–0.30、输出$0.60–1.20（低峰／高峰）。报告按实际 Token 提供范围估计，供应商账单为准；费用配置和账号额度并不由 ChatGPT Plus 提供。价格／别名需实测时再核对。

## 故障注入与业务回归

Python 本地自动测试覆盖真正的 HTTP 适配器请求体和 mock HTTP 响应，不连接供应商：超时、网络、429、401/403、402、500、重定向拒绝、截断、空内容、非法JSON、工具调用、未知枚举、额外字段、超限、重复字段列表、缺失、歧义、编造地点与诊断、伪造ready；检查解析前后的既有 SQLite 工单／历史全行一致。默认不记录用户原文或响应；异常对外只有脱敏消息。

JS 新增异步控制器测试：编辑／清空描述、进入手工表单、规则解析、切换身份、离开路由、版本错误均不得应用迟到结果；请求不附资料寝室／手机号；未知设备为待选择；AI失败保留原文，不自动规则或Mock；创建仍须原确认步骤。

浏览器真实本机业务回归在独立4194端口／新 `backend/.runtime/s2-browser.sqlite3`：无Key点击在线AI返回503并保留原文，工单列表仍空；显式规则整理→核对→确认创建→Staff受理→完成→Student查看三条历史，Student无处理按钮。测试工单 RP-3bfcd00727fb4e4882329401ba506ab5，仅合成数据，未触碰 Sprint1 数据库。截图位于被忽略的 `artifacts/local/s2/`。390/800/1280px入口无横向页面溢出，临时视口已复原。重启持久化由保留的 Python 原业务测试覆盖；浏览器重启复核另见交接实际结果。

前轮实际停止并重启4194，原会话失效，使用本次新Student演示码登录，SQLite已完成工单仍可见。首页、学习、行政和旧Mock报修均完成浏览器页面冒烟，没有在这些模块创建／重置任何用户记录。旧代码独立QA e2541cd已通过，配置增量独立QA39963da再次Python103/JS61、pip/语法/diffcheck通过；原Python23／JS50全部保留。配置测试隔离真实YAML/环境，拒未注入传输的带Key网络调用；故障注入不冒充真实供应商结果。

2026-10-10真实在线浏览器旅程：隔离端口4196、新合成库 `backend/.runtime/s2-live-browser.sqlite3`，保留4194原页面/数据库。Student主动在线整理→可编辑表单标明deepseek-flash及AI原文/资料补全来源→人工修改描述标为手工→核对→明确确认创建 `RP-e94d5d3d10c248a59d1f0c5a5fa60fe2`→Staff受理/完成各附备注→Student查看pending/working/done三条历史，无处理按钮。AI解析前后只读比较全表全行一致（repairs0、repair_history0、sqlite_sequence0）；确认后才增加工单及历史。Staff会话访问学生页及Student访问Staff页均显示身份限制，路由未授予身份。截图 `artifacts/local/s2/live-ai-form.png`、`live-staff-working.png`、`live-student-done.png` 被Git忽略；实际操作归实施者，独立QA仅审阅证据，不把审图写成亲自旅程。

追加真实HTTP API零写入证据 `backend/.runtime/live-api-no-write.json`：Student调用POST /api/repair-parses返回200、online_ai/deepseek-flash/ready、request_version3，response_id=`65a92a14-8b96-42a8-a5eb-03e4bc9bd35c`，954.57ms、325输入/37输出/362总Tokens（cache128）。报告保存解析前和解析后全部表全行，1条已完成工单/3条历史/1条sqlite_sequence记录完全一致。Staff解析403、501字输入422，无供应商调用；不得绕过确认写工单。此362 Tokens为额外端点验证，不包含于固定24条费用；没有保存演示码或API Key。

独立QA边界：重算了24个唯一response_id、逐行usage合计、样本哈希、raw校验结果、各项指标及费用公式；只读SQLite最终状态/人工编辑/UTC历史与截图对应。追加端点快照亦已独立复核PASS：before=after，当前只读全表与after完全一致。该QA未亲自调用供应商或操作浏览器，未读取本地凭据；原空库快照不能独自证明解析后的时点，所以追加上述API前后快照。故障注入仍单独由Python/JS自动测试报告。

业务契约、store.py、schemas.py、旧JS/Python测试、首页／其他五模块保持原文件内容。M04作用域新增样式；规则行为未重写。当前局限：业务护栏词表保守，多设备／否定可能要求人工澄清，合法同义表达也可能被过滤；模型不同原始表现与校验后表现应分开分析，最终写入仍受确定性API和用户确认控制。
