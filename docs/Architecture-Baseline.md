# 当前架构与运行基线

维护者：project_lead。基准 7ee5eb9；审查日期 2026-10-09。

- 原生 HTML/CSS/JavaScript ES Modules，手工维护 dist/；没有 src/、打包器或构建命令，不能将 dist/ 当作可删除产物。
- package.json 有 start/test/check 三脚本，无 dependencies/devDependencies；未发现锁文件。GSAP 3.13.0 随源码置于 dist/vendor/，来源与许可证见 THIRD_PARTY.md。
- server.mjs 只提供静态文件，监听 127.0.0.1，默认 PORT=4173；是本地预览服务，没有业务 API。
- app.js 负责七条 hash 路由、模板渲染、表单、Dialog、Toast、角色演示与动画。components.js 与 design-tokens.css 复用已批准设计；homepage-motion.js 和 motion-tokens.js 管理动效。
- intent.js 使用正则表达式和关键词进行有限匹配，未调用 LLM。model.js 持有模拟学生、课程、任务、申请／工单与状态机；localStorage key 为 smartcampus-calm-v1，旧 smartcampus-demo 尝试迁移。
- 浏览器内 Student／Staff 共用状态。storage 事件提供同源窗口同步，无真实身份隔离、跨设备或服务器同步。审批动作始终是演示工作人员手动决定。
- 课程期限、relative、urgent 及历史时间为固定演示字段，并未实时计算 48 小时。这是展示局限，不擅自修复。
- .openai/hosting.json 为已有 Sites 标识配置，保留不改变身份／可见性。本次 GitHub 上传不等于重新部署网站。

运行：Node.js 22+，node server.mjs 或 Start-SmartCampus.cmd；不用安装依赖。ES Modules 需 HTTP，不能双击 index.html。浏览器数据与源站相隔离，审查使用单独 4183 端口。

检查：node --check 六个业务 JS 模块；node --test tests/*.test.mjs。当前本机 Node v24.19.0，38/38 测试通过。未运行“构建”，因为没有构建步骤；本次不新增框架或依赖。

关键路径：用户输入→recognize→结果或确认表单→createRecord／updateRecord→persist→渲染；Staff 处理同一浏览器 Mock 数据。测试涵盖意图、状态转换、预审不审批、持久化／迁移、组件输出及动效策略，但不覆盖全部真实浏览器旅程。

优先保留现有 UI、状态接口和测试。是否引入后端、身份系统、AI 接口、实时日期计算或数据迁移均需具体批准任务与决策记录。

## Sprint 1 已授权增量（基准 f302ff0，待集成／PO 验收）

以上为原型历史基线。S1-M04 仅为 M04 引入 Python 3.12 / FastAPI / Pydantic v2 / 标准库 sqlite3；依赖完整锁定于 backend/requirements.txt。backend/run.py 本地启动、随机演示码、localhost；app.py 会话／权限／同源检查；schemas.py 严格字段验证；store.py 数据库事务、唯一键、状态机及历史。

FastAPI 最后挂载 dist/，/api 明确先行；未知 API 不落入静态页面。SQLite 每次操作独立连接，BEGIN IMMEDIATE 串行化写入。repairs UNIQUE(student_id,request_id)，相同请求规范化业务内容重放，异内容冲突；更新必须匹配 expected_status，创建／处理与历史在同一事务。状态仅 pending→working→done。服务端 UTC，前端本地化。

显式 URL backend=pilot 由 dist/app.js 路由到 dist/repair-pilot.js / repair-api.js。草稿和重试标识仅在内存，工单只经 API 写 SQLite；普通和规则识别报修走同一确认入口。model.js / intent.js、原存储键和五个模块不变；默认 URL 仍使用旧静态 Mock。不会自动导入／清空 Mock 工单或网络失败回退。

会话使用随机 HttpOnly / SameSite=Strict Cookie，本机演示码每次启动刷新，服务端检查角色／学生记录归属；同源 JSON 写入、Host 校验。仅单进程本地演示，HTTP localhost，不是生产认证或部署。测试为 backend/tests/test_repairs.py 与原 JS 测试，加试点 API 适配器测试；细节见任务卡与交接。
