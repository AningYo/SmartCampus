# SmartCampus — Calm & Alive / Design System
版本：2026-10-09 · Phase 1 交互原型

首页最新探索见 Homepage-Exploration.md：仅首页采用 A / B 两个相近变体、独立 AI 签名、有限背景动态及交互颗粒；其他页面维持本文件的原有规范。首页使用 #17241F / #66746E / #E1EAE4，绿色仍限于主要操作与小面积品牌点缀。

## 重构依据
原版有多层样式覆盖、过于相似的玻璃卡片、固定表单填值、静态统计和不完整的状态反馈。
本版沿用纯前端与静态路由，不新增后端。移除未引用的旧 focus.css、theme.css、ui.js；历史版本可通过 Git 恢复。新视觉只有一份 styles.css。

设计取向：安静的白色内容底、中性灰组件、少量绿色主要操作、通透材质、输入驱动的服务组织。
依据最新反馈，整站绿色已收敛：导航、AI 标签、图标底色与普通提示使用中性灰；背景以极浅雾灰、冷白与微暖灰渐变衬托毛玻璃。仅首页上部加入极弱鼠尾草绿像素天空作为品牌点缀。
参考 Apple 的层级与材质思路、Raycast 的输入优先、Linear 的事务列表思路、Notion 的阅读空间。它们是设计方向，不是复制页面，也不宣称获得任何设计奖项。

参考入口：
- Apple HIG：https://developer.apple.com/design/human-interface-guidelines
- Raycast：https://www.raycast.com/
- Linear：https://linear.app/
- Notion Calendar：https://www.notion.com/product/calendar
- GSAP reduced-motion 支持：https://gsap.com/docs/v3/GSAP/gsap.matchMedia()/

## Tokens
| 用途 | 值 |
| --- | --- |
| Primary / Hover / Soft | #18795A / #126447 / #F0F3F1 |
| Background / Surface | #FAFBFA / #FFFFFF |
| Text / Secondary | #202522 / #69706C |
| Border | #E3E7E4 |
| Blue / Soft | #41687D / #EDF3F7 |
| Amber / Soft | #8A5A14 / #FBF4E7 |
| Red / Soft | #A54540 / #FBEFED |
| 控件 / 卡片 / 大面板 | 12px / 16px / 24px |
| 内容最大宽度 | 1104px（包含左右留白） |
| 智能入口最大宽度 | 800px |
| 导航最大宽度 | 1264px |
| 间距尺度 | 4 / 8 / 12 / 16 / 24 / 32 / 48 / 64px |

系统无衬线字体；英文优先 Inter，未安装时使用系统字体；中文使用系统无衬线。
主标题桌面 30–36px / 移动 26–30px，Section 17–19px，正文 14–16px，次级 11–13px。
主文字 #202522、正文次级 #69706C。为细节可读性收深了原来过浅的辅助文字；不可只用颜色表达状态。

## 材质分工
玻璃：悬浮导航、首页智能输入、用户 Popover、临时反馈、Dialog。
实体白：任务与工单列表、报修与申请表单、课程卡片、详情信息。
导航和智能输入模糊约 24px，适度白色透明、细白边与低强度投影。全站背景以极浅中性渐变为主，首页像素天空见下述规则。不使用持续漂浮、发光、厚重渐变或整屏透明卡片。
独立几何 SmartCampus 标识，不使用或仿冒学校官方 Logo。

## 信息架构
| 场景 | 视图 / 承载方式 |
| --- | --- |
| 首页 | 欢迎、智能输入、3 个意图建议、必要关注、正在办理 |
| 学习 | 任务筛选、课程状态、展开建议、任务详情 Dialog |
| 报修 | 描述 → 可编辑确认 → Loading → Success → 详情 Timeline |
| 校园服务 | 需求匹配、3 类材料、申请确认、辅助预审说明 |
| 我的事务 | 分类筛选、搜索、维修 / 申请详情、退回补充 |
| Staff | 维修列表 + 处理 Dialog；行政列表 + 人工审核 Dialog |

智能入口跨域组织已有能力，不是第七个业务模块。
Student / Staff 通过角色演示菜单切换，非生产权限模型。

## 组件与状态约定
- Navigation：按用户任务组织；当前页面 aria-current；移动端保持五个主要入口。
- Button：Primary / Secondary / Ghost / Danger / Small，Hover、按压、Disabled、Loading。
- Input：固定布局的 Focus Ring；所有字段有 Label；错误消息通过 role=alert 呈现。
- AI Badge：智能匹配、提取和预审必须标注 AI；同时注明规则模拟。
- Card：实体阅读表面；只有可操作行有 Hover。
- Filter / Tabs：语义按钮，筛选状态不修改业务数据；小屏可局部横向滚动。
- Dialog：原生 modal，焦点约束，Esc 退出，关闭恢复触发点；没有提交成功就自动审批的流程。
- Structured Action：可编辑字段、取消、显式确认；提交中禁用字段，防止与已确认数据不一致。
- Timeline：文字状态、勾选符号、处理备注、演示时间；完成和当前步骤均有非颜色区别。
- Toast：成功 / 失败 / 提示；不挡住表单；出现后自动消失。
- Loading：480ms 意图匹配、650ms 学生提交；spinner 与简洁 skeleton，只用于实际模拟处理阶段。
- Empty：任务完成或筛选无记录，有明确说明。
- Error：必填与格式检查、明确的重复申请拦截、可控失败演示。
- Success：生成 Mock 编号，提供真实可点击详情入口，不宣称完成真实业务。

## 动效
Hover / Active：160ms；Focus：200ms；Panel：220ms 进入 / 160ms 退出；
Page：220ms，位移 7px；Success：340ms，极小缩放与轻微弹性；Toast：180ms 退出。
GSAP core / timeline / context，优先 opacity、transform，不动画布局尺寸。
页面旧动画会清理，重复同一目标前终止旧 tween。
prefers-reduced-motion 时取消位移、缩放、CSS 过渡及旋转动画，保留文本处理反馈。
不使用无意义循环动效；只有 Loading spinner 在处理中旋转。

## 响应式与可访问性
1100px 收紧导航；800px 改为两层导航、业务单列；540px 表单双列变一列。
触摸设备主要按钮、导航、建议与筛选至少 44px 高。
原生链接 / 按钮支持键盘；输入支持 Enter / Shift Enter / Ctrl 或 Command K。
存在跳过导航链接、可见焦点、Label、Live Region、Dialog 名称。
主文本配色以 WCAG AA 为目标；不能因此宣称完成完整 WCAG 合规认证。

## 领域与扩展边界
像素视觉实验见 Bit-Experiment.md：Modern Minimal UI + Subtle Pixel Accents；80%–90% 现代界面、10%–20% 点缀是风格权重而非要求铺满像素面积。
局部使用 AI 阶梯星芒、首页低对比天空、42px 空状态云、短促一次性方形粒子；其他业务图标、正文、表单、导航与卡片边框不变。
新增 Tokens：Pixel Accent #7B9E8A；Sky Opacity 0.55（叠加 SVG 内部低透明度）；Particle Size 3px / 4px。
粒子仅用于已匹配 AI 结果与学生提交成功，5 颗、约 440ms、只动画 transform / opacity，不循环、不发光、不随机。不支持的意图与提交错误不播放成功粒子；导航和减少动态偏好变化时清理。
prefers-reduced-motion 时保留静态像素标识，完全移除粒子；不以动效作为唯一状态反馈。
原始白灰版保留于 design/calm-alive-before-bit；静态试验保留于 design/restrained-bit-v1 标签。

学习提醒：成绩低于 60；临期且未完成任务按固定演示规则标记。不是机器学习预测。
维修：待受理 → 维修中 → 已完成，Staff 逐步推进且填写备注。
行政：待审核 → Staff 批准或退回；学生补充 → 待审核，预审绝不批准。
Mock Intent Engine 负责识别、提取、澄清、路由；领域状态负责确认与执行。
后续以正式 API 替换 model.js 的本地数据层，不破坏上述确认与审批边界。
