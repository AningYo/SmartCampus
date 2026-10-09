# Motion Guidelines

使用项目本地 GSAP，无新增库；沿用已认可首页的时间与 easing。

| 模式 | 实际规则 |
| --- | --- |
| Hover / Focus | 160ms / 200ms；微弱底色、边框、阴影，不推动阅读布局 |
| Panel / Page | 220ms；y 8px / 7px；power2.out；退出 160ms |
| Success | 340ms；scale .97 → 1、y 4 → 0；back.out(1.3) |
| Toast | 入场共用 Panel；3600ms 后 180ms 退出 |
| 识别 / 学生提交 | 480 / 650ms 模拟阶段；保留明确文字，不冒充后台处理 |
| Pixel feedback | 5 颗、3 / 4px；约 440ms；聚合或微散开；清理 DOM，不循环 |
| 首页 B 天空 | 12 秒 / 10px 后停止；4 枚稀疏方点渐淡；离屏与后台暂停 |
| 首页待机 | 2.2 秒时一次 1.9 秒颗粒明暗变化；Hover / Focus 共用 4 秒冷却 |

只优先动画 transform / opacity；不逐帧改变玻璃 blur 或列表尺寸。相同目标覆盖旧 tween，切页清理旧反馈与 context。
AI 图标使用共享图形；业务成功使用同一粒子接口，不为每个点击播放粒子。任务恢复为未完成、错误和不支持的意图不播放成功粒子。
减少动态偏好：GSAP matchMedia 与原有 JS / CSS 检查共同禁用位移、缩放、方点与 spinner 旋转；保留静态标识、状态文字。探索栏已删除，仅保留 ?motion=off 作为内部静态验收入口，不替代全站 OS 偏好。
首页动效位于 homepage-motion.js；普通动效仍保留现有接口，本阶段不重新编排首页动画。
共同时间与位移提取为 dist/motion-tokens.js，既有 JS 接口引用它；数值保持不变。CSS Hover / Focus 时间位于 design-tokens.css。
