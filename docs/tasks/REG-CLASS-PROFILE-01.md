# REG-CLASS-PROFILE-01 — 注册、资料与班级课程整批任务卡

## 2026-10-11 执行登记（PO 已授权）

- 实际父 SHA：01073e6abf05f29eaec0ab8f912d260215533061；独立分支 feature/REG-CLASS-PROFILE-01-registration；Worktree C:/Users/77259/Documents/SmartCampus-worktrees/reg-class-profile-01-registration。正式 main 9bb65415acda234e35039dca582f6f35992bd318，所有旧 Worktree 保留。
- 产品输入 v0.3 / 正式交接 2026-10-11；修正种子 SHA256 2620EEF0FCD550F7CDB59E0EC7714D40F41FD803B435D1F9239476B9FD977B5A，原样登记 backend/data/academic/academic-demo-v1.json。44 条源周次 / 两条显式回退。设计延续现有四规范，注册→登录→资料；Admin 是独立管理页，具体状态规范实施时登记。
- 接口：GET /api/registration/classes（匿名只读）；POST /api/auth/register（同源、JSON、web 客户端头、服务端 Student-only、request_id 唯一和内容指纹）；GET/PATCH /api/profile；POST /api/profile/avatar（受控 JSON 图片 base64、裁切参数，复用 CSRF）；GET /api/profile/avatar/{id}（本人私有派生图）；GET /api/avatars（无凭据预设目录）；GET /api/academic/admin（管理数据）；POST /api/academic/admin/{resource}（版本化事务编辑，resource=classes/courses/links/patterns/calendar/students）。注册成功不绕过登录，不把密码写入恢复状态。
- 新增 academic_*、account_profiles、account_permissions、registration_requests 表，沿用 auth_accounts ID/密码哈希/repair_owner_id 与所有业务表。独立 migration ledger，不依赖原 RepairStore 每次设置的 user_version。先在隔离副本验证；绝不覆盖原库。Admin 仅显式本地私密配置 academic_admin_usernames 授权现有账户，不因 Staff 角色授权；生产默认空。
- 学习读取对有班学生采用 academic 数据及本班实例；无班沿用原选课。历史本人提交可读；旧请求重放优先检查原请求，不因换班或截止失去恢复路径。增量种子只补缺失，编辑保护、未来实例更新和归档不删除历史。
- 用户上传使用 Pillow 12.3.0，私有保存原图并安全重编码派生图；2MiB /4096边长/1600万像素限制。默认13张头像按PO最新纠正原样1254PNG接入，不经过规范化；不新增在线图片或 LLM 调用。
- 共享 app.py/auth.py/auth_config.py/learning.py/app.js/auth.js/components.js/README/任务与交接由技术负责人维护；领域新增模块分别指定唯一写入者，不递归委派。
- 同时纳入 PO 最新首页标注：components.js 简化小图标网格、右向三角与工具箱；unify.js/css 及对应测试允许确定性、本人真实摘要驱动的引导推荐（无在线调用、无编造故障、保留卡内业务与未知提交保护）。此为既有明确视觉授权，保护品牌、插画与首页布局令牌。
- 本批验收 A01–A10；包括注册并发/回放、非 Admin Staff 拒绝、个人上传负例、全部班级模式/源哈希、历史兼容、种子保护、首页六卡/三目录、375/800/1280/键盘/正常与关闭动效、精确提交独立 QA。交付仅本地，不推送/合并。

状态：PO 已授权整批实施；当前处于负责人验证与独立QA，待最终交付及PO验收。未推送、合并或发布；父交付尚未验收不因依赖开发改变。

## 批次、版本与来源

- 目标：新注册学生得到真实持久化资料、正确班级课程与课表；管理员可维护；学习页与首页同源；补齐报修服务入口。
- 基准：01073e6abf05f29eaec0ab8f912d260215533061（UX依赖交付，尚未合并main），不得从旧main开发遗漏首页卡。
- 基准Worktree：C:/Users/77259/Documents/SmartCampus-worktrees/ux-home-services-01-home-cards，已核对干净、HEAD一致。
- 当前主目录main HEAD：9bb65415acda234e35039dca582f6f35992bd318。前批是否接受/合并仍由PO决定；依赖开发不代替该决定。
- 新分支：feature/REG-CLASS-PROFILE-01-registration；独立Worktree、独立端口与隔离合成数据。不得复用原任务目录写代码。
- 负责人：技术负责人协调产品、设计、开发和独立QA；共享文件单一维护者为技术负责人，不递归委派。
- 产品输入：reviews/2026-10-11/PM-REG-CLASS-PROFILE-01-HANDOFF.md；PM-REGISTRATION-ACADEMIC-PROFILE.md v0.3；此前用户注册/班级课程/头像/生成默认时间的明确要求。
- 数据及样稿：主目录 output/planning/registration-academic-2026-10-11/；不是既有产品功能或数据库。
- 设计输入：完整docs/design四规范及PAGE_INVENTORY；认可头像样稿、AVATAR-SPEC.md。设计师补充注册/资料/管理页面及全部状态规范，内部完成，不重新探索另一视觉体系。
- 开工登记：输入文件版本/哈希、实际父SHA、接口/数据迁移方案、Admin初始化、图片依赖版本、设计规范版本及验证方案。登记是技术负责人工作，不逐条再索取普通细节批准。

## 需求、规则与边界

| ID | 实施要求 |
| --- | --- |
| REG-01 | 登录页有注册入口/明确返回；用户名、密码、姓名、性别、有效班级；确认密码；服务端只能注册Student，选班即生效 |
| REG-02 | 资料卡姓名、只读演示学号、性别、班级及头像；允许本人改姓名/性别/头像，刷新/重启保留 |
| REG-03 | 8演示班/20课程/46源时段模式，生成当期具体课表；学习课程详情/今日/本周/下一节与首页日程查询和已有提醒同一数据 |
| REG-04 | 独立Admin班级/课程/班级课程关联/授课模式/学期时间/班级头像及学生换班；管理界面独立，不占用校园服务目录 |
| REG-05 | 稳定ID、版本、事务/幂等初始化，保留旧无班账号原选课与全部提交/办理历史；重启不重置管理改动 |
| REG-06 | 9个人+4班级像素预设；本人可上传和恢复默认；班级创建时随机一次持久化，Admin可改 |
| REG-07 | 校园服务目录补寝室报修，场地/材料/报修三个同级子页面均有面包屑/明确返回；保留#repair与首页报修卡 |

姓名去首尾空白后1–40字符；性别首版男/女/不愿透露。用户名复用现有3–40字符规则、统一大小写；新密码12–128字符，复用scrypt与会话机制。唯一演示学号由服务端生成并标DEMO，不能提升权限或冒充学校核验身份。注册重试/并发相同用户名不得创建多个账户，失败不残留半套账户/资料/班级关联；未知注册结果提供稳定恢复路径。

注册后换班与旧无班账号关联由Admin；保留原选课/历史直到明确关联规则生效，历史本人提交不受新班级关联丢失。换班改变未来课程/课表，不赋予访问其他学生提交的权限。

Admin是独立服务端管理能力，不自动把所有Staff升级。优先新增权限表，不为了新角色清空或重建身份关系；若采用其他必要迁移，登记并验证原账户ID/password_hash/repair_owner_id/会话兼容。初始化仅显式本地私密机制，不默认生成固定公开管理员口令。

管理员首轮提供创建/编辑/停用班级和课程、关联/解除班级课程、编辑教学周/单双周/星期/节次/地点、调整学期与节次、改班及头像。有关联或历史时归档/停用，不级联删除。时段编辑做冲突提示/拒绝，保存失败保留输入，防重复及迟到覆盖。配置修改更新未来实例，不重写历史业务时间。管理员修改后学生学习/首页数据一致，并遵守现有约30秒刷新契约；不扩大为实时消息系统。

数据使用修正JSON：44条源周次，仅CSCI946 E5/E6缺周次采用7–17周演示回退；保留源坐标。第一周周一2026-09-07、18周、12节钟点；北京时间计算展示、UTC存储；固定不随启动漂移。AI班暂分组1、SE班暂分组2是演示设定。CSIT998/CSIT999二选一，首版默认CSIT998，另一门保留目录并允许Admin调整。不要显示本班不对应的tutorial/lab或把全部班级课程自动赋给每个人。

种子只补缺失，不覆写管理员改动；新版本应用需记录差异。没有作业/成绩的新增课程显示真实空状态，课表文件不能当作作业/成绩来源。本批不增加测验、AI评卷、成绩管理或教师后台。

REG-06 素材纠正（2026-10-11，PO 直接授权，替代本卡此前的生产规范化要求）：默认头像全部使用正式主目录 `output/planning/registration-academic-2026-10-11/avatars/` 的13张原始PNG，哥布林为 `student-goblin-v2.png`，保留现有ID和选择关系。原图1254×1254，逐文件SHA-256一致；禁止64网格转换、512重采样、24色量化、重描边、换背景或构图调整。停用默认规范化流程，展示用contain完整显示，检查32/48/64/96px及375/800/1280布局。原先规范化方案已撤销，不再作为验收标准。学位头像纯装饰。

个人上传仍采用裁切预览/明确保存，不强制像素化；原图保留在私有运行时目录，安全重编码派生图用于展示。首轮PNG/JPEG/WebP、输入<=2MiB、解码<=4096×4096且总像素<=1600万，校验实际格式/解码及资源限制，拒绝SVG/伪图。必要图像库固定版本、记录安装与检查，不另加框架。用户原图/派生上传/凭据/DB不入Git，默认素材及脱敏教学种子可入Git。

## 允许路径与共享所有权

后端可新增 backend/registration*.py、profile*.py、academic*.py、avatar*.py、migration*.py 及对应 backend/tests/test_registration*.py、test_profile*.py、test_academic*.py、test_avatar*.py、test_migration*.py。

必要接入允许 backend/app.py、auth.py、auth_config.py、learning.py、unify.py 及对应现有测试；backend/store.py 仅必要共用事务/迁移辅助，不能改M04状态机。backend/requirements.txt仅图像依赖固定版本；.gitignore仅新上传运行时排除。

前端可新增 dist/registration*.js/css、profile*.js/css、academic-admin*.js/css、avatar*.js/css、dist/assets/avatars/；必要接入允许 dist/auth.js/css、app.js、learning.js/css、unify.js、campus-services.js/css、repair-pilot.js、repair-pilot.css（若实际存在）、styles.css、components.js。模块已有业务仅数据读取/生命周期/导航适配，components仅复用头像呈现；不重写领域控制器。

测试：对应新增 tests/registration*.test.mjs、profile*.test.mjs、academic*.test.mjs、avatar*.test.mjs 及现有Auth/学习/首页/校园服务必要回归。教学种子置 backend/data/academic/（新目录），素材规格/出处与提示词可置docs/design/，保留明确演示标识，原Excel不必整体入Git。

文档：README、本任务卡、任务/设计/产品/交付/QA指定记录、Tasks/Decisions增量。不得改用户私密配置、原库、既有Mock模型/存储键、Sites身份、homepage-motion或全局设计令牌。本卡允许Auth/学习必要增量，取代原任务对这些路径的保护，仅限本批列明范围。

## 内部实施顺序

1. 将指定产品文档与修正数据/素材从主目录复制到新Worktree，登记版本与方案；设计注册/资料/管理流程。
2. 完成迁移/种子/独立管理权限/注册事务，复用Auth；再接班级课程与课表及首页读取。
3. 完成头像与管理界面，最小补报修服务入口；负责人真实浏览器自验并修复。
4. 独立QA对精确代码提交，问题闭环后同一预览一次整批交付。

独立内部开发可按模块安排写入者，共享文件仅技术负责人维护，不假并行；普通细节由团队解决，只在真实阻塞或范围变化时找PO。任务直接依赖未合并父交付，后续PR待父批整合后核对净差异，不重复打包父批；不得自行推送/合并。

## 可观察验收

| ID | 场景与预期 |
| --- | --- |
| A01 | 新学生完成注册、重试/并发、退出/再登录；仅一账户、资料完整、正确班级；角色/学号/归属伪造被拒绝 |
| A02 | 学习页/首页同班课程、不同分组时段和北京时间一致；正确周次/单双周/跨午夜/学期边界；空数据/失败可恢复 |
| A03 | 本人改资料、切预设、上传、恢复默认、刷新/重启；持久化、同组件一致、不能修改别人资料 |
| A04 | Admin维护班级/课程/关系/时间/头像、换班；Student/无管理授权Staff的API直调均拒绝；已引用对象归档历史仍读 |
| A05 | 修正种子真实导入后检查8班时段、二选一项目、重复播种不覆盖管理编辑，班级头像不重抽 |
| A06 | 隔离旧DB副本升级、旧账户登录/原选课/提交与所有事务可读；改班后本人旧回执可读；重启持久化/迁移重入不重复 |
| A07 | 上传伪格式、超容量、超像素、非法文件名、无权限、跨源/缺CSRF被拒绝；注册不能全局豁免其他业务安全边界 |
| A08 | 三项目录→对应二级页→显式返回；草稿/焦点/未知写入原key保留；首页六卡仍原位办理、不退回跳转流程 |
| A09 | 375/800/1280、正常/motion=off/减少动态、键盘；导航位置稳定、像素图标、头像安全区可辨识，首页B计算样式及截图对比 |
| A10 | 全量Python/JS、编辑JS node--check、git diff--check、新依赖安装一致性；独立QA精确提交；记录通过/失败/未运行与证据来源 |

本轮没有新在线评测或付费调用预算，故使用明确回放/模拟解析配真实业务API进行回归，不把它称真实在线模型评测；保留原在线证据，不重复调用。

## 交付与回退

统一预览、必要测试步骤、最终精确SHA/分支/父SHA、修改文件、实际测试与独立QA、限制、种子/迁移/依赖/运行时路径说明。默认不推送/合并/发布，不清理旧Worktree。前批验收与本批依赖状态准确列明。

回退使用revert或独立旧SHA Worktree；保留全部原/新增资料、权限、种子、上传及业务表，不删账户/回执/数据库。旧代码不能读新字段时说明兼容恢复方法，不声称切代码即可完全回退数据。
