# PixelCampus 一素校园

PixelCampus 是面向学生和校园工作人员的课程演示项目。学生可在首页用中英文说明需求，查询本人课表与待办，核对预约、报修和材料申请，再确认提交。工作人员按职责处理请求，并管理课程、作业、测验、场地和账号。

| 子系统 | 功能 |
| --- | --- |
| 学习 | 课表与学习提醒、课程与作业、课堂测验 |
| 校园设施 | 场地查询与预约、寝室报修与进度跟踪 |
| 行政服务 | 材料申请、预检、人工审核与退回 |

网站使用原生 JavaScript、FastAPI 和 SQLite。演示账号与数据由本地启动器生成，校务安排和证明使用演示数据。[在线演示](https://sc.afyer.cn/)

## 本地运行

Windows 安装 **Python 3.12** 后，双击 `Start-SmartCampus.cmd`。启动器自动安装锁定的依赖、打开浏览器并在交互式终端显示演示账号。默认端口为 4268，占用时以终端显示的网址为准。

也可用 Python 3.12 在已激活的虚拟环境中启动：

```sh
python -m pip install -r backend/requirements.txt
python -m backend.local_demo_launcher
```

首次运行会创建本机的合成演示数据。之后重启沿用数据和账号。浏览器应访问启动器给出的网址，项目的静态预览入口仅供查看早期界面原型。

## 在线 AI

本地规则和普通表单不需要密钥。若要使用 DeepSeek，将 [空密钥模板](packaging/submission/ai.local.example.yml) 复制到用户主目录下的 `.smartcampus/home-intelligence-01/ai.local.yml`，填写你自己的有效 API Key 后重启。也可以设置 `SMARTCAMPUS_AI_CONFIG` 指向仓库外的配置文件。

在线模型用于理解请求和生成回复，后端负责查询和校验实际数据。预约、报修和材料业务由用户确认后写入。使用自己的密钥和账户额度，配置文件留在本机。

## 检查与部署

```sh
node --test tests/*.test.mjs
python -m pytest -q backend/tests deploy/tests
```

- [Windows 课程包运行说明](packaging/submission/DEPLOYMENT.md)
- [Linux 与 HTTPS 部署](deploy/README.md)
- [第三方组件说明](THIRD_PARTY.md)
