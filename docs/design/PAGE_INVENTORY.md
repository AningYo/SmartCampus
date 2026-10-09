# 页面盘点与迁移记录

| 已有路由 / 视图 | 当前问题 | 已复用组件 | 必须保留的交互 | 本轮 |
| --- | --- | --- | --- | --- |
| home B | 已认可；规范仍散落于 CSS / 模板 | 导航、Command、AI、白列表、Toast、Dialog | 输入、3 建议、澄清、范围提示、确认提交、A/B | 仅提取，视觉不变 |
| learning | 旧文字/边框令牌、AI 图标表达偏旧、课程风险藏在展开后、列表密度与首页不同 | Button、Tabs、TaskRow、CourseRow、Dialog、Empty | 未完成/全部/已完成、任务详情、完成/恢复、课程展开、查询 | 第一迁移样板 |
| repair | 输入为实体卡、AI 信息提取表达未与首页完整签名统一 | Form、Button、Badge、Error、Success | 描述→编辑→确认→失败重试→进度 | 仅盘点，下一阶段 |
| admin | 服务匹配与预审的紧凑 AI 标签待统一；列表需材质分工 | Form、Badge、Dialog、Success | 3 类材料、用途/语言、确认、退回补充 | 仅盘点，报修之后 |
| progress / 详情 | 旧文字令牌、列表和 Timeline 可继续精修 | Filter、Search、Badge、Dialog、Timeline | 搜索、分类、详情、补充、结果 | 仅盘点，随对应领域迁移 |
| staff-repair | 品牌色仍为旧兼容值，筛选和处理反馈待统一 | Filters、RecordRow、Dialog、Input | 受理→维修→完成、备注、同源状态 | 仅盘点，最后迁移 |
| staff-admin | 同上；需保持高效人工审批，减少装饰 | Filters、RecordRow、Dialog、AI 预审 | 手动批准/退回、备注、学生重新提交 | 仅盘点，最后迁移 |

模块覆盖不变：任务概览/风险、AI 学业查询、智能报修、维修进度、材料申请、辅助预审。
本阶段必须检查首页回归，然后检查学习筛选、详情、完成与恢复、课程展开、智能查询、空状态以及桌面 / 移动布局。验证结果另记 STAGE1_REPORT.md。
