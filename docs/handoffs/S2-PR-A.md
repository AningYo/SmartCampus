# PR A — Sprint 2 独立交付与集成证据

日期：2026-10-10。PO 已授权整理、推送和创建指向 main 的 PR，未授权合并。仅技术负责人维护集成；独立 QA 只读检查。

## 精确代码与组成

- main / origin/main：`9b459ceef1a028c2e5872f36492ce5882607a67f`，正式目录用户修改与 Proposal/output 未触碰。
- 本次最终代码：`3752682711165db08e43688b1d50c08c3686580f`，分支 `feature/S2-PR-A-integration`，独立 Worktree `C:/Users/77259/Documents/SmartCampus-worktrees/s2-pr-a-integration`。
- 完整继承 `e0f7a9d`：包含 Online AI/YAML `610ba73`、S2-FIX-01 `1d88986`、三阶段 UX `54d7e7f`、微调 `a6a532e`/`7a7e62f`/`e0f7a9d`。祖先链完整，无覆盖原 Worktree。
- 从已验收 Auth 依赖链的 `d62289b`/`9ee5485` **仅移植 M04 修复**：repair_ai.py、flexible 回归、repair-pilot.js 原文保护与简称提示、两个 JS 测试，未移植账户接口、会话、配置或 Auth 文档。前两个 Python 文件与 `9ee5485` 逐文件 Git diff 为零。
- 相对 main：AI 适配/配置/评测/回放、backend/app.py 的只读解析端点、新增测试、M04 repair-pilot.js 与 scoped CSS、PO 明确批准的全站 native select 样式、无密钥模板和任务/评估/交付文档。完整文件列表以 PR diff 为准。
- 保护范围零 diff：业务 store.py、schemas.py、run.py、repair-api.js、app.js、model.js、intent.js、首页 motion、components、design tokens、HTML。不含 Auth Lite；M01/M02/M03/M05/M06 未重写。全站下拉框样式是 PO 明确标注的批准增量，保持原值和事件。

## 最终代码验证（本次重新执行）

- Windows / Python 3.12：pytest backend/tests **194 passed**；JS node --test tests/*.test.mjs **73 passed**。
- pip check、实际 24 项锁定依赖版本、Python AST、所有 npm check 对应 JS 模块及 API/pilot 的 node --check、git diff --check 通过。本机 npm 不在 PATH，直接执行等价 node 语法检查；云端 npm 检查由既有 CI 独立运行。
- 原 Python/JS 业务回归全部保留；新增缺失、歧义、多设备/否定、超范围、指令干扰、JSON/枚举、超时/限流/网络错误、配置优先级及脱敏、解析无业务写入、迟到响应/用户编辑保护测试通过。
- 独立只读 QA：精确 `3752682711165db08e43688b1d50c08c3686580f` **PASS**，自行重跑 Python194/JS73、依赖/语法/祖先与变更范围；无阻塞缺陷。QA 未操作浏览器、调用模型、读取凭据或用户数据库，不将技术负责人的浏览器旅程冒称为 QA 亲自执行。
- 代码提交之后仅追加 README、任务状态及本交付文档；最终 HEAD 与 QA SHA 的差异必须再次确认仅文档。远端 CI/PR 范围以实际 GitHub 检查及 PR 描述补充结果为准，本文件不预报通过。

## 本次真实浏览器与持久化

隔离 127.0.0.1:4204，独立合成 `backend/.runtime/pr-a-browser.sqlite3`，未改用户 4203 Auth 页面、既有服务/数据库。忽略目录中的临时验证服务调用当前正式 create_app/RepairParser/CompatibleProvider；通过已有配置加载器使用已获授权的服务端本地 Key，不复制私密 YAML，不输出 Key。

1. Student 使用本次随机演示码建立服务端会话；“南4-203空调不太好一直震动，空气很差！”点击下一步实际请求 DeepSeek：model `deepseek-flash`，response_id `390bc972-55d3-4010-92a0-51f3880719b0`，1203.57ms，输入323/输出37/总360 Tokens，其中缓存128。本次仅一条在线调用；计量不是账单，不重跑24条付费评测。
2. 表单保留设备“空调”、地点“南4栋203”、描述“不太好一直震动，空气很差！”，提示核对简称；未猜测“南区/南湖”。解析后、确认前 repairs=0 / repair_history=0。
3. 核对联系电话使用合成号码后，**确认提交**创建 `RP-cf8cf467fd76477db431f61413a78b8f`；有成功回执，仅一张工单。
4. Staff 正式 #staff-repair 受理、完成，分别填写合成检查/维修备注；切回 Student 可见 pending/working/done 三条历史且无处理操作。错角色视图显示限制，路由不授予身份。
5. 仅停止并重启本次隔离进程，原会话失效，重新建立 Student 会话；同一已完成工单与三条历史仍可见，数据库仍 repairs=1 / repair_history=3。业务库未删除或迁移。
6. 375/800/1280px 核对表单检查：documentWidth 360/785/1265 均不超过视口，表单宽度328/744.8/800，提交控件存在，无横向溢出；临时视口恢复。截图证明视口截屏；fullPage 截图 API 不可用，本次没有将失败捕获说成成功。
7. 首页/学习/行政及独立旧 Mock 报修实际冒烟。学习任务详情、完成、已完成筛选、恢复未完成、课程展开通过；仅本次隔离 origin 的 Mock 记录，完成状态恢复，未重置或删除用户记录。浏览器错误日志为空。

本机截图/计量存于被忽略的 backend/.runtime/：pr-a-review.png、pr-a-student-success.png、pr-a-staff.png、pr-a-student-history.png、pr-a-home-1280.png、pr-a-live-evidence.jsonl、pr-a-browser-layout.json。均为合成业务数据，无密钥/演示码；不入 Git。Student 最终截图显示完成历史；自动测试与实际浏览器是不同证据。

## 安全扫描、启动与限制

对 **每个 outgoing commit 的跟踪树与唯一文件对象** 执行凭据模式及禁止路径扫描，不读取本地私密 YAML 或运行缓存。代码17提交/148唯一对象：API Key/私钥/GitHub token 模式命中0，config.local.yml、DB、runtime、venv、pyc 跟踪路径0；最终文档提交和 PR 远端文件集合再次核对。测试仅有刻意构造的非真实凭据；模板 Key 为空。普通模式扫描不能保证识别未知格式秘密，结合逐文件/提交范围人工审查；不将扫描称为绝对安全证明。

启动见 README 当前交付节：Python3.12 安装 backend/requirements.txt；本地创建不覆盖已有文件的 config.local.yml，用户自行填写；python -m backend.run --port 4180，打开 ?backend=pilot#repair。环境变量 > YAML > 非敏感默认值。PR A 仍是 localhost 单进程随机演示码会话（2小时/重启失效），不是生产认证；Auth Lite 完整账户机制只进入后续 PR B。不同端口同hostname的 Pilot cookie 可能互相覆盖，演示时在目标实例重新建立会话。

模型存在缺失、歧义、片段提取及别名波动；原24条人工复核/原始在线评估和离线修复回放分别保留于 evaluation 文档，不篡改 gold 或把校验恢复说成模型进步。固定24样本历史8656 Tokens与估算美元费用只代表该批，不是持续承诺或账单。本次追加360 Tokens单列。普通表单可用；AI失败不自动规则成功、不自动写Mock、不绕过人工核对。完全刷新丢失未提交内存草稿，旧Mock与SQLite从不自动混合。

## 回退及后续依赖

PR A 未合并时 main 不变；保留所有 Worktree/DB/用户配置。不配置AI可直接填写；停Python并用原Node/不带backend=pilot URL进入旧Mock，保持数据隔离。合并后如需代码撤销另获PO授权采用 revert，不硬重置或删除数据库，不自动回退创建。

PR B **在 PR A 获批合并后才整理**。仓库允许 merge/rebase/squash；若采用 squash，基于合并后main新建受控Auth集成分支，仅移植 Auth 最终树与 PR A 最终树的增量，不合并原Auth祖先链，不把Sprint2重复列为变更。再执行完整账户/隔离/M04回归、独立审查和敏感扫描，另建PR，等待独立合并授权。
