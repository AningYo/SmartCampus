# S2-M04-AI — 无凭据阶段交接

状态：实现中／待真实 API、在线评测及验收。2026-10-09 PO 指定 DeepSeek，并要求先完成不依赖凭据实现。没有合并／发布授权，不称 Sprint 2 已通过。

无凭据阶段代码已完成并通过独立本地QA，精确代码提交 `e2541cd80c571fb2a337683ff9f4652f70deefd8`（初始实现376e2d8、地点修复36e1106、计量修复e2541cd）。QA独立Python73/JS61、pip／语法／差异检查通过；两个P2独立关闭、保护文件无差异、树干净。QA全程未调用供应商、仅只读查看浏览器截图；实际旅程属于实施者证据。后续提交只补文档；真实在线、人工样本、成本、在线QA和PO验收均待完成，没有push／PR／merge。

基准 main `9b459ceef1a028c2e5872f36492ce5882607a67f`；独立分支 `feature/S2-M04-online-ai`；独立 Worktree `C:/Users/77259/Documents/SmartCampus-worktrees/s2-m04-online-ai`。正式目录的既有未提交文档、Proposal、output 和 Sprint1 Worktree／数据库均保留。

代码：`backend/repair_ai.py`（配置／兼容格式适配器／结构及业务校验／限流），`backend/app.py`（仅增加Student解析API与依赖注入），`dist/repair-pilot.js`（主动在线入口／字段来源／版本保护／失败保留），`dist/styles.css`（仅M04作用域）。依赖锁不变；其他业务／首页／旧模型／数据库schema／状态机不改。

验证：保留原Python23/JS50；本轮Python73/JS61通过（故障注入、评测工具和异步保护）；`node --check`、`node --test tests/*.test.mjs`、`python -m pytest backend/tests -q`、`pip check`、`git diff --check`为交付检查。独立QA在首轮审查376e2d8发现同栋多房间未标歧义与缺usage默认零计量，实施者分别修复：双地点／省略楼栋负例及相同地点重复正例；缺失usage返回null，未知cache为null，聚合计量不完整则总数／费用未知并另列已知部分，不伪造零费用。修复提交需再次QA。业务浏览器真实回归及规则预标注结果见 `../evaluation/S2-M04-AI.md`；供应商真实成功和准确率不以故障注入冒充。实际停止并重启4194服务，旧会话失效，重新登录后仍可查看已完成工单；首页、学习、行政和旧Mock报修页面冒烟可用。正式目录与Sprint1 Worktree状态保持检查前一致。

API：`POST /api/repair-parses`，Student会话＋同源JSON；`text: str(1..500)`、`request_version: int(0..2147483647)`，拒额外字段。六字段 `device/description/location/missing_fields/uncertain_fields/status`；设备枚举原五项或null；状态 `ready/needs_review/out_of_scope/invalid_input` 仅解析状态，不是工单状态。附版本、origin、provider/model、field_sources、usage、latency_ms、response_id。明显超范围提前返回origin=server_validation且provider/model空，不装成在线提取。异常401/403/422/429/502/503/504；AI不设置SQLite或工单历史。

配置／启动：README Sprint2节；未配置Key不会阻止Sprint1手工／规则与Staff服务。服务器只绑定127.0.0.1。DeepSeek官方 `deepseek-flash` 非思考，JSON Object，经本地严格校验；默认HTTP timeout15s、整体20s、max_tokens700、无重试、同Student1个／全服务2个并发／每Student每分钟10次。Provider/BaseURL/Model/Key/limits都为服务端环境配置；更换`openai_compatible`需要供应商另行实测，不声称所有兼容服务即插即用。

隐私：只发送用户主动输入的描述和固定指令，省略输入中的11位手机与邮箱；不附账号、资料地点、联系人或历史工单。剩余自由文本仍可能含姓名／房间等信息，前端提示少填个人信息。不记录原文／凭据／reasoning；本地报告仅合成测试内容。API Key为SecretStr，HTTPX不使用环境代理且拒跳转；环境变量不是生产Secret管理。

回退：撤掉当前终端Key或选择显式规则／手工入口，可继续原Python闭环；完整代码回退采用获批revert该任务提交，保留SQLite/localStorage和所有Worktree。停本服务去掉`backend=pilot`可用旧Mock模式，两套数据不导入、不双写。未运行在线评测前须再通知PO配置Key，人工审核样本，真实评测、独立QA、PO验收分开完成；不自动PR/合并。
