# PUBLIC-SYNC-01 GitHub 公开版本同步

- 用户授权更新已公开的 GitHub 仓库，并要求排除自己的 DeepSeek 密钥。需求为发布可运行的最新源码，并保留仓库已有历史。
- 基准为 GitHub `main` 的 `6e784113c514edf99349b504f9256c35e81e7513`。输入为本地最终课程交付源码 `5dc5a6d854779cd830cfca78affadf5339b8f750`。
- 主协调者在独立工作树负责 `backend/`、`dist/`、`tests/`、`scripts/`、`deploy/`、`packaging/submission/`、Windows 入口、版本标识、README、忽略规则及本任务记录。发布采用源码快照，继续保留未公开的中间历史和私有交付记录。
- 发布前确认源码范围、扫描已知真实密钥和账号凭据、检查脚本和依赖。通过 GitHub PR 运行现有检查后更新默认分支，并复核公开入口。
- 发布问题可通过正常 PR 回退此次合并。云站和用户运行数据独立于本任务。
