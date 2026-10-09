# Component Guidelines

项目为 buildless HTML / 原生 ES Modules，不迁移 React。纯渲染函数与 CSS 类构成当前组件系统，不引入复杂组件基础设施。

## 共享接口
dist/components.js：
- icon(name)：普通线性图标及紧凑像素星芒；保留原始 SVG 输出。
- ai(label)：明确 AI 文本 + 紧凑签名，兼容旧业务页。
- aiIdentity()：保留首页 B 的像素签名，按负责人批准精简为“校园助手 + AI”；首页与学业页共用，不叠加重复品牌名或副标题。页面决定材质而非重画图形。
- mark.svg：导航与 favicon 共用像素树苗，32 网格、浅绿圆角底座、少量绿色阶梯叶片；不是 AI 图标，智能功能仍使用原有像素星芒。
- button(label, action, classes, attrs)：保留 data-action 与调用方式；label / attrs 为可信模板，动态文本必须 escapeHTML，不传未经转义的用户输入。
- statusBadge(status, states)：状态文字与语义色，使用传入的原状态映射，不拥有业务逻辑。
- filterTabs(items, selected, action, label)：统一 aria-pressed 与既有 data-action 筛选接口。
- taskRow(task, course, options)：默认兼容旧任务行；learning 变体使用首页白色列表语汇，不更改任务内容、时限或状态。
- emptyState(symbol, title, text)：复用原有像素云与文字说明，不新增装饰内容。

## 现有基础类
.btn / .input / .surface / .glass / .badge / .tabs：本轮原地复用，参数引用 design-tokens.css。
.learning-ai-entry：智能查询的轻玻璃入口，复用 aiIdentity；不新增业务表单或真实 AI。
.learning-shell：作用域隔离，只迁移学业页，不影响首页、报修、行政、Staff。
Dialog 仍使用原生 modal + 标签、Esc、焦点恢复；Toast / Empty / Loading / Error 仍使用原有逻辑与 Live Region。

## 状态要求
按钮：Hover、Active、Disabled、Loading；输入：Label、Focus、Error；列表：正常、筛选、Empty；任务：未完成 / 临期 / 已完成；课程：折叠 / 展开 / 风险。
阅读卡片不伪装为按钮。任务行只打开详情，标记完成须在详情中确认；不将任务行改成直接完成开关。
保留全部路由、Mock 模型、存储键及确认 / 人工审批边界。UI 组件不可修改领域数据。
