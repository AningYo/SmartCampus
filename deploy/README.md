# PixelCampus 云端部署

本目录包含 Ubuntu 24.04 与 Python 3.12 的部署模板和维护工具。部署前核查目标主机、服务、端口、磁盘与业务数据，把站点域名替换为自己的域名。应用账号、部署凭据、密钥和私有配置存放在发布目录及 Git 仓库之外。

| 用途 | 文件 |
| --- | --- |
| 证书签发前仅 ACME | `nginx/sc.afyer.cn.http.conf` |
| HTTPS + 同源 dist/API | `nginx/sc.afyer.cn.conf` |
| 非 root / production / 自启 | `systemd/smartcampus.service` |
| 无账户密码配置模板 | `config/auth.example.yml`、`config/runtime.env.example` |
| 更新证书后检查并 reload | `certbot/reload-smartcampus-nginx.sh` |
| 一致性备份、校验、隔离恢复 | `scripts/backup_restore.py` |
| 只切代码指针 | `scripts/switch_release.py` |
| 无凭据、无写入、无 AI 公网探测 | `scripts/smoke_public.py` |

## 目录与权限

代码在 `/opt/smartcampus/releases/<精确40位SHA>/`，由 root 管理；`current` 指向已验证 release。每个 release 在 Linux 创建自己的 `.venv`，不得复制 Windows venv。Nginx 只读 `current/dist`，不公开代码根、SQLite、私有上传或配置。

`smartcampus` 为无交互登录的独立应用用户，不授予 sudo；`/var/lib/smartcampus` 模式 0700、归属该用户。数据库为 `smartcampus.sqlite3`，上传沿用数据库父目录下 `uploads/avatars`；迁移备份在同一父目录 `.migration-backups`，均位于 release 外。`/etc/smartcampus` 为 root:smartcampus 0750，`auth.yml` 与可选 `runtime.env` 为 root:smartcampus 0640。备份同时包含私有配置，备份目录 0700、文件 0600；不放入 Web 根或公共下载链接。

先读 `/etc/os-release`、`python3.12 --version`、`ss -lntp`、`systemctl` 与当前 Nginx 站点/磁盘。主协调者选择安装缺失的 `python3.12-venv`、`nginx`、`certbot`；不卸载已有其它服务或整体改写 Nginx/firewall。release 内安装锁定的 `backend/requirements.txt`，运行 `pip check`，记录实际版本与必要 Linux 回归。

新建合成库由主协调者显式执行 `backend.demo_bootstrap --db /var/lib/smartcampus/smartcampus.sqlite3 --credentials-out <仓库外私密JSON> --initialize-demo --production`。默认种子只补缺失；正常 systemd 启动不 seed、重置密码或重新授权。私密 JSON 通过受控方式交付 PO，不输出内容。现有云库须先备份，不覆盖。生产配置模板不包含 accounts 密码或 Provider key，普通表单/人工评分可用，不默认 Replay、不调用付费 AI。

## Nginx、TLS 与 systemd

将 bootstrap 站点作为单独的命名站点安装，创建 `/var/www/smartcampus-acme/.well-known/acme-challenge`。先 `nginx -t`，reload 后从外部验证 ACME 路径。它只为该域名监听 80，应用页面临时 503，不暴露 HTTP 登录。证书签发可用：

```sh
sudo certbot certonly --webroot -w /var/www/smartcampus-acme -d sc.afyer.cn
```

此命令的账户联系资料由主协调者按 PO 信息处理，不编造联系邮箱、不购买服务。Webroot HTTP-01 使用公网 80；若云安全组/平台缺通道，集中反馈缺失通道。[Certbot 官方说明](https://eff-certbot.readthedocs.io/en/stable/using.html#webroot)

确认 `/etc/letsencrypt/live/sc.afyer.cn/{fullchain.pem,privkey.pem}` 后用 HTTPS 站点替换本应用 bootstrap 文件，保留其它站点。再次 `nginx -t` / reload。80 仅保留 ACME 与固定域名 HTTPS 重定向；API 转发头覆盖客户端输入，Python 只监听 127.0.0.1:4260，只信任 127.0.0.1 代理。上游不透明重试写请求，Secure Cookie/CSRF 由 production 应用保留。[Nginx 官方代理说明](https://nginx.org/en/docs/http/ngx_http_proxy_module.html)

HTTPS 的精确 `/` 与 `/index.html` 同样代理至正式应用，由服务端注入 `smartcampus-backend=auth` meta；其余静态资源仍由 Nginx 读取 dist，私密/未知路径仍 404。不能直接静态提供原始 index.html，也不能依赖 `?backend=pilot` 才进入真实 API。公网 smoke 检查两个无参数入口均为 HTML、包含唯一 auth meta 与实际 app.js script，两个入口内容一致且带 HSTS；旧静态 Mock HTML 即使包含 app.js 字符串也会失败。模板检查不替代目标服务器 `nginx -t` 与实际 HTTPS smoke。

安装 systemd 文件后运行 `systemd-analyze verify /etc/systemd/system/smartcampus.service`，`systemctl daemon-reload`，`systemctl enable --now smartcampus`。实际验证进程归属、loopback 监听、只写持久目录、正常退出与重启。单位使用 `User`、`StateDirectory`、只读系统与指定写路径；Linux 目标版本的实际 verify 与权限测试必须完成。[systemd 官方执行规范源码](https://github.com/systemd/systemd/blob/main/man/systemd.exec.xml)

先核对实际 Certbot 安装自带 timer，避免重复加计划。将 reload hook root-owned/executable 安装到 `/etc/letsencrypt/renewal-hooks/deploy/`；运行 `certbot renew --dry-run --run-deploy-hooks`、检查实际 timer、证书链/有效期及 Nginx reload。测试不重复申请正式证书、不手写 renewal 配置。[Certbot 官方续期说明](https://eff-certbot.readthedocs.io/en/stable/using.html#automated-renewals)

## 备份、隔离恢复与代码回退

SQLite 使用标准库 `Connection.backup()`，包含已提交 WAL 内容。为上传与配置同一检查点，**先暂停本应用写入（停止 smartcampus 服务即可），再明确 `--quiesced`**，完成后恢复服务；只停本应用，不停 SSH/Nginx/其它服务。工具不自行管理服务、不读取服务器管理密码。[Python 3.12 官方 SQLite backup 说明](https://docs.python.org/3.12/library/sqlite3.html#sqlite3.Connection.backup)

```sh
sudo systemctl stop smartcampus
sudo python3.12 /opt/smartcampus/current/deploy/scripts/backup_restore.py backup \
  --db /var/lib/smartcampus/smartcampus.sqlite3 \
  --uploads /var/lib/smartcampus/uploads \
  --config /etc/smartcampus \
  --destination-root /var/lib/smartcampus/backups \
  --code-sha <精确40位部署SHA> --quiesced
sudo systemctl start smartcampus
```

失败时保留源数据与不完整备份文件，主协调者恢复原服务并检查私密错误，不把配置/SQL 内容贴入日志。工具校验 SQLite integrity/foreign-key、逐文件大小与 SHA-256；manifest 是完整性清单，不声称签名或加密。备份包含七账号密码哈希与私有配置，需在仓库外受保护保存，定期由主协调者核验恢复，不自动删旧备份。

```sh
sudo python3.12 /opt/smartcampus/current/deploy/scripts/backup_restore.py verify --backup <私密备份目录>
sudo python3.12 /opt/smartcampus/current/deploy/scripts/backup_restore.py restore-isolated \
  --backup <私密备份目录> --destination /var/lib/smartcampus-restore-check/<新唯一目录>
```

恢复拒绝 live `/var/lib/smartcampus`、`/etc/smartcampus`、`/opt/smartcampus`、备份原源路径及已有目标；先在隔离目录比较账号/权限/资料/预约快照/草稿/提交和文件哈希。它从不覆盖线上库、不逆向删表。正常代码回退保留线上数据、上传、secret，且旧目标必须能读取当前迁移后的库；154 旧固定资源代码不能因为回退而删新动态资源。

代码切换前备份、停止服务、确认目标 release 已做兼容性验证，随后：

```sh
sudo python3.12 /opt/smartcampus/current/deploy/scripts/switch_release.py \
  --target-sha <目标40位SHA> --expected-current-sha <当前40位SHA> --schema-compatible
sudo systemctl start smartcampus
```

工具只原子更换 `current` symlink；不安装依赖、执行迁移、删除 release 或触碰数据/config。回退使用同一工具、准确反向 SHAs，切换后须检查应用 restart、静态/API 源码一致和真实登录旅程。首次建立 current 指针由主协调者操作，工具要求已有指针防误覆盖真实目录。

## 必须执行的云证据

- 本地合成工具自测：`python3.12 -m unittest discover -s deploy/tests -v`；三个脚本 `py_compile`。
- 实机 `nginx -t`、systemd verify、Ubuntu/Python/组件/pip check、非 root 服务与 loopback；正常自启/重启且数据库/上传/七账号变更不丢。
- 外部 `python3.12 deploy/scripts/smoke_public.py --url https://sc.afyer.cn`，验证可信 TLS、两个默认 HTML 入口的真实 API 模式与一致性、JS、匿名API拒绝及私密路径404。此 smoke 没有登录、业务写入或AI请求，不能替代七账号完整业务验收。
- 外部七账号权限负例、HTTPS/Secure Cookie/同源CSRF、退出/撤权旧会话失效、教学/作业/测验/人工评分/资源冲突/预约取消/维修/材料，中英/响应式/键盘与原功能证据。
- 正式备份后隔离恢复、兼容代码回退、证书 dry-run 与续期 timer；云安全组80/443通道另核实。Linux实机项未执行前必须登记“未运行”，不能用 Windows 合成自测替代。

在线首页语义未达标、AI参考评分在线未验证继续单列；此批无新供应商预算。部署由主协调者完成工程回归与精确提交独立 QA 后执行，不代表自动合并 main 或正式发布。
