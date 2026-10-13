# LEARN-QUIZ-UX-01 冻结版本独立QA

2026-10-13。独立审查者 `/root/latest_frozen_qa`；精确审查提交 **6873356047cd6bfa6dc693bbf12e74646014df48**。主协调者按独立审查者最终报告归档，不改变其结论；本次仅证据文档提交，业务代码保持冻结。

**结论：本次重点范围PASS，未发现开放P1/P2。** 不代表PO验收、在线AI质量或CI通过。审查者未修改源码/共享文档；审查结束时HEAD仍6873356且工作区干净。

## 独立执行

- 完整JS **362/362 PASS**，包含真实node --check覆盖全部dist模块；差异检查通过。日志 `backend/.runtime/qa-frozen-6873356-js.log`。
- 测验Python **30/30 PASS**；日志 `backend/.runtime/qa-frozen-6873356-assessment.log`。并非本审查者重跑全部Python。
- 13张PNG逐文件与正式主目录原来源SHA-256一致，包括student-goblin-v2。记录 `backend/.runtime/qa-frozen-6873356-avatars.json`；原素材未重新处理。
- 新隔离SQL库初始化38份固定练习；现有自动检查验证实际关联、Project建立有效关联后补齐、固定截止。
- 独立脚本建立已保存attempt、已最终提交attempt、管理员克隆版本并修改标题/题干、关闭原测验、旧文本作业提交。时钟推进30天，三次重建初始化后，全部27个数据表行快照完全一致；答案、saved_at、有效截止、提交/key、管理员编辑与关闭、资料/关联均保留。
- 前后行快照SHA均为 `bb1147c1c89c2f233707dd47faf880086d1575dcf7b565af828c8bcc7572f704`。证据 `backend/.runtime/verification/frozen-6873356-qa/seed-protection.json`；隔离脚本 `backend/.runtime/qa_frozen_seed_protection.py`。快照比较是规范化行内容，不是SQLite二进制文件哈希。

## 审查者实际浏览器操作

使用独立4244、全新 `qa-frozen-6873356.sqlite3`、专用cookie及合成账号；未操作4238用户数据。

1. 首页、学习、校园服务目录、预约、事务、资料六页，在375/800/1280实际导航，采集18张fullpage截图；DOM均无横向溢出。学习周七区和当天高亮正常；原头像natural1254×1254、contain；预约7日/14槽、像素插画及资料分层正常。
2. 事务“核对最新”、预约“刷新预约”、教学管理“重新读取”实际键盘Enter执行正常。读取刷新type=button、名称保留、30px盒/16px图标；预约加载时disabled、完成后enabled。
3. 实际打开材料初始态：既有未提交草稿保留，明确“取消填写”后出现三张说明选项卡，没有空白双线。初次仍显示旧草稿是原数据保护行为。
4. quiz-admin实际登录：#assessment-admin载入40条测验，新增CSIT881练习冻结详情/真实班级/题目可读；#academic-admin载入8班级及编辑表单，读取刷新正常。两管理页正常动效375/800/1280 DOM加载且无横溢出，控制台error为空。
5. 测验管理首个“读取资料”定位发生在自动加载已完成之后，重读DOM已显示40条；该一次定位无匹配不作为产品失败。未加载/未知结果刷新按钮只在特定分支出现，本次未伪称实际操作该分支。

临时tab已关闭、viewport reset；4244最初PID13612，末次检查已无监听，没有停止其他预览。

## 截图审阅与捕获限制

独立审查者实际审阅home1280、材料375、booking375、服务375、profile1280、learning800、progress1280及两管理页代表截图，未见文字/控件横溢出或原图裁切。

normal管理截图部分捕获入场动画中的浅淡状态，仅作为加载证据，不冒称最终静态视觉。fullpage图会保留当前滚动位置的sticky导航；预约实际viewport刷新时导航保持顶部，academic Enter后AX焦点仍为“重新读取”，没有单独重拍academic焦点viewport。

主协调者另行实际审阅learning-1280-matrix、profile-375-matrix、booking-800-matrix、academic-admin-1280四张截图；此项是主协调者截图审阅，不是其本人执行QA浏览器操作。

证据目录 `backend/.runtime/verification/frozen-6873356-qa/`，含 `responsive-layouts.json`、`admin-responsive-layouts.json`、种子快照和各页三宽截图。均为本机保留的忽略运行证据，没有提交演示库、凭据或上传文件。

## 完整Python与历史证据归属

主协调者在冻结6873356运行完整 `python -m pytest backend/tests -q`：**696/696 PASS，129.45秒，exit0**。解释器为已有reg-class-profile-01-registration/.venv；日志 `backend/.runtime/frozen-6873356-full-python.log`。独立QA读取该实际日志作为引用，不声称由其再次执行完整Python。

087c778到6873356的backend/dist/tests差异为空，因此此前362项JS及模块语法证据本可明确复用；本次独立QA仍独立执行了当前362项检查。26dc8a5旧QA的测验闭环、预约取消、权限、未知原key等按原报告精确版本复用，没有重复人工提交所有旧领域；当前全JS与主协调者完整Python补回归。

本次新增范围LQ16–19的背景/像素插画/玻璃attention/材料初态/资料背景/固定课程练习/共享读取刷新，在上述实际范围通过。

## 未运行与保留结论

- assessment-admin未加载/未知结果刷新、registration/profile读取失败按钮、材料详情刷新等故障分支未逐一手动注入；保留源码审阅及当前JS控制器覆盖。
- Windows系统减少动效手动切换、所有路由×状态×尺寸×模式穷举、供应商在线评分/识别、CI、学校集成、PO验收未运行。
- 在线AI评分继续标 **未验证**，预览免费固定回放、无新增付费调用。
- HOME-FIRST-02原60例意图59/60、关键字段55/60、代表旅程14/16及在线语义 **未达标** 结论保持独立待办。
- 功能范围冻结；未推送、创建PR、合并、发布或更新main，未删除用户数据或任何Worktree。
