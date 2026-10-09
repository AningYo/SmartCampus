# S2-M04-AI — 本地配置与真实验证交接

状态（2026-10-10）：实现和真实DeepSeek验证已完成本轮检查，待样本人工复核和PO最终验收。没有push/PR/合并/发布授权，不称Sprint2已通过。

无凭据阶段代码 `e2541cd80c571fb2a337683ff9f4652f70deefd8` 已独立QA PASS（初始376e2d8、地点修复36e1106、计量修复e2541cd）。最新配置代码 `39963da4fe4bf83a81d5c9f21647f99bf1c4a870` 再次独立QA PASS：Python103/JS61、pip/语法/diffcheck，业务/UI保护文件无增量差异。后续交接提交仅文档。QA未读取真实本地Key、未调用供应商；真实调用和旅程归实施者，在线证据内部一致性已另行独立重算PASS。没有push/PR/merge。

CFG增量：PO批准持久本地YAML并明确授权暂存和使用其提供的Key，未来真实在线验证默认使用本Worktree被忽略的config.local.yml；不保存到跨项目设置或可提交默认值。新增SafeLoader/Pydantic配置加载、PyYAML6.0.3锁、无Key模板、忽略本地文件、环境字段优先和脱敏503；自动测试隔离真实配置且不联网。新允许backend/tests/conftest.py仅为配置隔离，不改既有业务测试。真实文件创建前确认不存在，独占新建，Key不回显、不记录在交接；本地明文文件可由PO自行编辑/撤销/轮换。README给出Windows持久启动与回退步骤。真实调用已单独记录在evaluation文档，不用故障注入替代。

基准 main `9b459ceef1a028c2e5872f36492ce5882607a67f`；独立分支 `feature/S2-M04-online-ai`；独立 Worktree `C:/Users/77259/Documents/SmartCampus-worktrees/s2-m04-online-ai`。正式目录的既有未提交文档、Proposal、output 和 Sprint1 Worktree／数据库均保留。

代码：`backend/repair_ai.py`（兼容格式适配器/结构及业务校验/限流）、`backend/app.py`（仅增加Student解析API与依赖注入）、`dist/repair-pilot.js`（主动在线入口/字段来源/版本保护/失败保留）、`dist/styles.css`（仅M04作用域）；最新增量为`backend/repair_ai_config.py`、`config.example.yml`、`.gitignore`、`requirements.txt`仅新增PyYAML6.0.3、配置测试/隔离及必要说明。其他业务/首页/旧模型/数据库schema/状态机不改。

验证：保留原Python23/JS50；最新Python103/JS61通过（配置、故障注入、评测工具及异步保护），独立QA再次运行同结果；pip/语法/diffcheck通过。首轮两个P2已修复并由精确e2541cd独立关闭。真实DeepSeek单条smoke及同批24条已运行：24条合法结构24/24、8656 Tokens、mean1062ms、估算USD0.001258–0.002516仅该批非账单；设备24/24、地点16/24、故障15/24、状态16/24，不宣布全面优于规则。gold仍human_reviewed=false，人工复核/PO验收待办。报告含真实response_id/模型/计量；独立QA重算一致。追加真实API与前后全行快照零写入，额外362 Tokens。

浏览器：2026-10-10隔离4196端口/新合成库完成真实AI→编辑→确认创建→Staff working/done各备注→Student三条历史，无处理操作。工单RP-e94d5d3d10c248a59d1f0c5a5fa60fe2；ignored截图live-ai-form/live-staff-working/live-student-done.png，证据和指标见 `../evaluation/S2-M04-AI.md`。前轮4194重启持久化及首页/学习/行政/旧Mock冒烟结果保留；本次不更改用户4194页面/数据库，旧运行进程需下次重启才加载新YAML。正式目录/Sprint1 Worktree及数据库保持原状。独立QA仅审图/只读DB，未亲自操作旅程。

API：`POST /api/repair-parses`，Student会话＋同源JSON；`text: str(1..500)`、`request_version: int(0..2147483647)`，拒额外字段。六字段 `device/description/location/missing_fields/uncertain_fields/status`；设备枚举原五项或null；状态 `ready/needs_review/out_of_scope/invalid_input` 仅解析状态，不是工单状态。附版本、origin、provider/model、field_sources、usage、latency_ms、response_id。明显超范围提前返回origin=server_validation且provider/model空，不装成在线提取。异常401/403/422/429/502/503/504；AI不设置SQLite或工单历史。

配置／启动：README Sprint2节；无Key/坏YAML不会阻止Sprint1手工/规则与Staff服务。服务器只绑定127.0.0.1。DeepSeek官方deepseek-flash非思考，JSON Object经本地严格校验；默认HTTP timeout15s、整体20s、max_tokens700、无重试、同Student1个/全服务2个并发/每Student每分钟10次。配置按字段环境>本地YAML>非敏感默认；API Key不存在源码默认值；显式空envKey禁用本地Key。普通模式回退不受AI配置影响。更换openai_compatible须另行实测。

隐私：只发送用户主动输入的描述和固定指令，省略输入中的11位手机与邮箱；不附账号、资料地点、联系人或历史工单。剩余自由文本仍可能含姓名／房间等信息，前端提示少填个人信息。不记录原文／凭据／reasoning；本地报告仅合成测试内容。API Key为SecretStr，HTTPX不使用环境代理且拒跳转；环境变量不是生产Secret管理。

回退：显式选择规则/手工入口继续原Python闭环，或设置空SMARTCAMPUS_AI_API_KEY并重启以禁用在线调用；移除覆盖项恢复本地YAML。完整代码回退采用获批revert，保留SQLite/localStorage/Worktree及本地配置。停本服务去掉backend=pilot可用旧Mock模式，两套数据不导入、不双写。人工样本审核、真实证据QA及PO验收分开，不自动PR/合并。
