# REG-CLASS-PROFILE-01 交付记录

状态：本地实现、自验与独立 QA PASS，等待 Product Owner 整体验收；未推送、未合并、未发布。

## 提交与范围

- 批准依赖基准：`01073e6abf05f29eaec0ab8f912d260215533061`，不是 main 合并授权。
- 实施分支：`feature/REG-CLASS-PROFILE-01-registration`。
- Worktree：`C:/Users/77259/Documents/SmartCampus-worktrees/reg-class-profile-01-registration`。
- 业务代码与原图：`836bcec7770925f40a574fa3a77f9a2028c2d05c`。
- 可在干净检出运行的素材检查修正：`31a6023e16605dc10d4fdcaee6a359a3b5a3fcaa`，相对前者仅一个测试文件，业务代码相同。
- 导航头像显示层纠正：`60600d6db9d0115720fca27906204f1b4b6c73e9`，仅 `dist/avatar.css` 一行作用域规则；去掉旧圆形外框边线，使内图适配原外框，PNG 和用户数据不变。
- 本记录及独立 QA 记录的后续提交只增加文档；最终 HEAD 以 Git 查询为准。

前后端完整切片：注册、个人资料、头像选择与安全上传、八班课程与分组课表、独立教学管理员权限/维护入口、三个同级校园服务入口。共享 app/Auth 身份响应增量接入资料和权限，未更改原角色校验、工单状态机、预约或作业提交政策。首页只增加已批准的粗网格小图标及基于本人真实摘要的引导项，保留六卡控制器。

主要文件：`backend/{academic,registration,profile,avatar}.py`、`backend/{app,auth,auth_config,learning}.py`、锁定 Pillow 12.3.0；`dist/{registration,profile,academic-admin,avatar}.{js,css}`、`dist/app.js`、`dist/auth.js`、校园服务目录及现有首页图标/引导适配；对应 Python/JS 测试和任务/设计文档。

## 数据与接口

- 增量建表：academic 数据、account_profiles、account_permissions、registration_requests、avatar_uploads 及迁移/种子账本。旧账号 ID、密码哈希、会话、工单所有权与旧提交未重置。
- 注册只创建 Student，唯一用户名及请求 key、事务避免重复/残缺开户；成功后通过正式登录页登录。
- 服务端 DEMO 学号唯一且只读。本人仅改姓名、性别、头像；换班及教学数据由显式 `academic_admin` 权限控制，Staff 不自动拥有该权限。
- GET `/api/registration/classes`、POST `/api/auth/register`；GET `/api/avatars`、GET/PATCH/POST `/api/profile`、POST `/api/profile/avatar`、本人 GET `/api/profile/avatar/{id}`；GET `/api/academic/admin`、POST `/api/academic/admin/{resource}`。
- 已批准源 JSON SHA-256：`2620eef0fcd550f7cdb59e0ec7714d40f41fd803b435d1f9239476b9fd977b5a`。8 班、20 课程、46 源模式；44 条采用源周次，仅 CSCI946 两条缺周次采用演示默认。固定 2026-09-07 第一周、18 周、12 节，按北京时间生成，UTC 保存；初始具体时段 1062 条。
- 种子只补缺失，不覆盖管理员修改；班级头像首次分配后保存。课程/班级归档保留历史，换班仍可查本人旧提交；原 key 的已成功提交重放先于截止与当前班级校验。
- 用户上传保持真实格式解码、大小/像素上限、裁切预览、独立私有原图及安全衍生 PNG；默认素材与用户上传流程分开。

## 原始默认头像纠正

按 PO 最新纠正，用正式目录 `output/planning/registration-academic-2026-10-11/avatars/` 的 9 个人与 4 班级 PNG 原字节接入 `dist/assets/avatars/`。哥布林 ID/文件为 `student-goblin-v2`，其它 ID/关系未改。

全部 1254×1254；正式源文件、提交内文件以及服务重启后 HTTP 返回 **13/13 字节与 SHA-256 一致**。逐个摘要保存在已提交 `dist/assets/avatars/manifest.json`。

未提交的规范化工具已移除；不再进行 64 网格、512 重采样、24 色量化、描边/背景/构图处理。设计文档撤销默认素材的强制网格/色盘/安全边距要求。默认显示 `contain` / `auto`，帽子、耳朵及完整画面不裁切；可信静态 URL 固定 `?v=original-v1` 避免缓存处理版。上传图片的必要安全处理保持不变。

## 验证证据

技术负责人执行：

- 全 Python：503 passed，83.32 秒（836bcec 业务代码）；31a6023 仅素材测试修改后，相关 10 passed，7.30 秒。
- 全 JS：268 passed；编辑 JS 的 `node --check`、`pip check`、`git diff --check` 通过。
- 素材逐文件源哈希/尺寸及重启 HTTP 字节比对 13/13 通过；没有读取/输出真实密钥或把用户文件写入 Git。
- 本人真实浏览器：注册选班→登录→学习及首页同源课表；资料修改、默认头像与真实图片上传裁切/保存/刷新；管理员修改授课地点→学生首页/学习读取更新；校园服务三入口及返回。
- 原图最终本人检查：九个个人选项、四个班级选项、八班列表、资料/菜单，naturalWidth 均 1254；375/800/1280 无横向溢出，正常动效和 `motion=off`，键盘选择鹦鹉→保存→刷新；服务重启后班级关系与原图保留。
- 首页 desktop computed styles 与原 4226 同为 1280：body/h1/主按钮/导航字体、颜色、背景、圆角、padding、gap 一致；对照 JSON 与桌面截图保存在本地证据目录。图标及真实空状态文案是已批准的局部变化。
- 首页本人走通查询、预约确认及取消、报修确认、材料申请和本人进度；新班级无作业，作业卡显示真实空状态，未伪造作业来宣称新的提交旅程。原作业提交规则由保留的自动回归和既有验收证据覆盖。
- 此次报修/材料浏览器写入回归使用明确隔离 fixture，仅验证 API/确认/权限闭环，不作为新在线模型质量证据。交付预览已恢复原有真实 Provider 服务端配置；此次无新增付费模型调用。

独立 QA 实际操作与结论另见同日期 QA 记录，不能把上述本人旅程当作 QA 操作。

PO 随后报告导航最右头像上方/左上方线条。负责人复现：旧 `.avatar` 外框带圆形约 1px 边线、移动端 28/桌面30，而内图32px溢出。60600d6只对包含图片的菜单头像移除旧框边线/背景，内图填满原框；字母后备头像保留。本人最终真实 375/800/1280 分别测得内外图28/30/30且坐标一致、border0、natural1254，截图 `navbar-avatar-fixed-{375,800,1280}.jpg`，相关25项 JS通过。QA精确代码与测试复验通过；追加独立浏览器因其环境不可用未运行，详见QA证据边界。

截图在本 Worktree 的被忽略路径 `output/verification/REG-CLASS-PROFILE-01/`：处理前 `profile-1280.jpg`；原图后 `original-learner-profile-1280.jpg`，以及 `original-profile-375.jpg`、`original-profile-800-motion.jpg`、`original-admin-1280.jpg`、`original-admin-375.jpg`。截图仅本地证据，不提交个人页面图片。

## 运行、保护与回退

统一本地预览：`http://127.0.0.1:4230/`，原预览 4226 保留。预览运行在旧数据库的 SQLite 安全备份上，旧库未删未迁移覆盖；新库、上传目录、运行脚本、私密 YAML 和评测缓存均 Git 忽略。

正式启动方式见 README；Python 3.12，使用锁定依赖。在明确 local/bootstrap 配置下只初始化缺失演示账户，不覆盖密码。教学管理员须在私密 YAML 显式列入 `academic_admin_usernames` 且是本地初始化账户，模板不含真实凭据。

保留正式主目录既有修改、Proposal 等未跟踪文件及全部旧 Worktree。提交扫描无 API Key、密码、数据库、私密 YAML、上传文件或虚拟环境。

回退优先停新预览并使用原 4226/依赖基准 Worktree及其原数据库；不对用户库反向删表或硬重置。新库/上传保留用于重新启动。仅取消默认素材纠正可回到原代码提交，但不应恢复已明确拒绝的处理版素材。

限制：本地 Auth Lite 不是生产认证；头像原图约 15.5 MB 合计，按要求不重新量化/缩放；源数据不明确的地点显示待管理员核对，不推测；旧无班账号保留旧学习归属，需管理员关联；本轮无课堂测验、评卷、多语言、教师后台或新增在线质量评估。CI 未运行，因为当前未授权推送；本地测试不能冒称 GitHub CI。
