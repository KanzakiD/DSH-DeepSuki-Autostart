# DSH-DeepSuki-启动器

[![DSH](https://img.shields.io/badge/DSH-%5E0.3.0--rc.4-0ea5e9?style=flat-square)](https://github.com/KanzakiD/DSH-DeepSuki-Autostart)
[![Platform](https://img.shields.io/badge/platform-Windows%20x64-0078D4?style=flat-square&logo=windows11&logoColor=white)](#环境要求)
[![DeepSuki](https://img.shields.io/badge/DeepSuki-v0.2.77-22c55e?style=flat-square)](#环境要求)
[![License](https://img.shields.io/github/license/KanzakiD/DSH-DeepSuki-Autostart?style=flat-square&color=0ea5e9)](./LICENSE)

DSH-DeepSuki-启动器是面向 DeepSeek Harness（DSH）的本地插件，用于统一管理 DeepSuki 的运行生命周期。插件将 QSign、QQNT、WebUI、OneBot 和反向 WebSocket 端点作为一套服务管理，提供自动启动、状态监控、首次安装和版本更新等功能。

本项目为第三方社区插件，并非 DeepSuki 官方项目。

## 功能特性

- **整套生命周期管理**：支持整套启动、全部重启、全部停止和状态刷新。插件卸载或 DSH 退出时，会清理由本插件启动的子进程。
- **按依赖顺序启动**：先启动 QSign 并等待签名端口就绪，再启动 QQNT 和 WebUI，避免服务因依赖未就绪而启动失败。
- **首次自动部署**：安装目录缺少完整程序时，从 GitHub Release 下载官方 Windows x64 一键包，校验 SHA-256 后解压。未安装 QSign 时，通过官方 WebUI 的安装接口完成部署。
- **实时状态同步**：从 DeepSuki 管理接口读取端点信息，显示实际地址与监听状态，同时展示 QQ 登录状态和 OneBot 可用性。
- **扫码与自动登录**：QQ 等待登录时直接显示登录二维码，并可在手机端确认后自动收起；点击「打开 WebUI 控制台」会通过一次性登录入口下发短期会话 Cookie，自动登录并打开 DeepSuki WebUI。
- **版本检查与更新**：支持稳定版和预发布通道，可手动检查或开启自动更新。下载遇到超时或连接中断会自动重试并从断点续传；更新前校验发布包并预检 WebUI 能否加载，备份旧程序，替换失败时回滚，新版本启动失败时自动恢复旧版本。
- **插件自身更新检查**：读取本地 Git 提交并对照 GitHub 仓库 `main` 分支的最新提交；面板显示当前版本/提交、最新提交说明和检查结果。只提示是否有更新，不会自动替换正在运行的插件。
- **日志脱敏**：最近事件和运行日志中的令牌、密码和密钥会被替换为 `***`。

## 启动流程

```mermaid
flowchart LR
    D[DeepSeek Harness] --> L[DeepSuki 启动器]
    L --> Q[QSign :18080]
    Q -->|签名端口就绪| S[run_trial.py]
    S --> N[QQNT + WebUI :6099]
    N --> O[OneBot :5700]
    N --> R[反向 WebSocket 等端点]
```

## 环境要求

- Windows 10/11 x64
- DeepSeek Harness `^0.3.0-rc.4`
- 可访问 GitHub Releases，用于首次安装和版本检查
- 无需单独安装 Node.js 或 Python；DeepSuki 一键包已自带 Python

已在 DeepSuki `v0.2.77`、`v0.4.0`（临时补全官方漏打包的 WebUI 模块）和 QSign `v0.1.4` 上验证。

## 安装

deepseek harness 首页左上角“插件”→右上角“添加插件”→粘贴 “https://github.com/KanzakiD/DSH-DeepSuki-Autostart.git” → 点击“安装”

### 使用已有 DeepSuki

仓库中的 `cordis.patch.yml` 未指定安装路径。默认情况下，插件会将官方包安装到 DSH 数据目录下的 `plugins-data/deepsuki-autostart/deepsuki`。

如需使用已有安装，请在安装前修改 `cordis.patch.yml` 中的 `deepsukiRoot`：

```yaml
- insert:
    - id: deepsuki-autostart
      name: '@local/dsh-deepsuki-autostart'
      config:
        deepsukiRoot: "D:\\DeepSukiQQNT"
        qsignPort: 18080
        managementPort: 6098
        webuiPort: 6099
        onebotPort: 5700
        checkIntervalMs: 2000
        autoStart: true
        autoUpdate: false
        updateChannel: stable
        watchdogEnabled: true
        watchdogMaxRetries: 3
        watchdogCooldownMs: 5000
        watchdogStableMs: 120000
```

## 首次启动

1. 插件检查 `deepsukiRoot` 下是否存在完整程序。缺少程序时，下载官方 DeepSuki 一键包并校验 Release 提供的 SHA-256，校验通过后解压。
2. 如果已安装 QSign，插件会读取或生成 `data\webui\qsign-management.token`，通过 `DEEPSUKI_QSIGN_MANAGEMENT_TOKEN` 传给 QSign，再启动并等待签名端口就绪，保证 v0.4.0 WebUI 的签名服务管理页可以正常鉴权；如果未安装，则先启动 DeepSuki WebUI，登录本机管理接口，并调用官方自带的 QSign 安装器。
3. 插件通过官方 `run_trial.py` 启动 QQNT 和 WebUI，并传入 `--defer-login`，不会自动打开浏览器。
4. 首次使用可直接在启动器面板扫描 QQ 登录二维码，或点击「打开 WebUI 控制台」自动登录后继续操作。登录凭据由 DeepSuki 和 QQ 管理，插件不持久化二维码或登录凭据。

## 使用说明

在 DSH 侧边栏中打开 **DeepSuki 启动器**：

- 顶部为「随 DSH 启动」开关，以及整套启动、全部重启、全部停止、刷新按钮，同时显示当前运行阶段和启动时间。
- 「QQ 扫码登录」卡片在等待扫码时显示二维码和刷新按钮，并随登录状态切换提示；手机确认后二维码自动隐藏。
- 点击「打开 WebUI 控制台」会在新标签页打开 DeepSuki WebUI，并自动完成本机管理员登录。
- 服务状态区域按固定的「服务 / 状态 / 详情」三列对齐，显示 QSign、QQNT、WebUI 的状态，以及从管理接口同步的 OneBot 和反向 WebSocket 端点。
- 运行阶段下方显示自愈监控状态、重试次数、下次自愈时间和最近自愈时间；异常原因会单独标出，自愈恢复后保留为「最近异常 · 已恢复」。
- 版本区域显示当前版本、最新版本、更新通道、自动更新开关、检查更新和更新按钮，并展示下载、校验和解压进度。
- 「插件自身更新」卡片显示本地版本/提交和 GitHub 仓库最新提交，支持手动检查并打开仓库；插件启动时自动检查一次，之后每 6 小时刷新。
- 最近事件区域可展开，用于查看脱敏后的运行日志。

在界面中修改的 `autoStart`、`autoUpdate` 和 `updateChannel` 会保存到 `settings.json`。保存后以界面设置为准，配置文件中的对应字段仅作为首次启动的默认值。

## 配置

| 配置项 | 默认值 | 说明 |
| --- | --- | --- |
| `deepsukiRoot` | 空 | 已有 DeepSuki 的安装目录。留空时使用 `installDir` |
| `installDir` | `<DSH 数据目录>/plugins-data/deepsuki-autostart/deepsuki` | 自动安装目录 |
| `qqntExe` | `qqnt_onebot.exe` | 相对安装目录，也可填写绝对路径 |
| `pythonExe` | `python\python.exe` | 相对安装目录，也可填写绝对路径 |
| `qsignExe` | `data\webui\qsign-app\v0.1.4\DeepSuki-QSign.exe` | 默认路径不存在时，会在 `qsign-app` 下查找已安装的版本 |
| `qsignPort` | `18080` | QSign 签名端口 |
| `managementPort` | `6098` | DeepSuki 本机管理接口端口 |
| `webuiPort` | `6099` | WebUI 端口 |
| `onebotPort` | `5700` | 默认 OneBot 端口，用于停止后清理残留进程 |
| `qsignTimeoutMs` | `25000` | 等待 QSign 就绪的超时，最小值为 `3000` |
| `qsignInstallTimeoutMs` | `900000` | 等待官方 WebUI 部署 QSign 的超时，最小值为 `30000` |
| `startTimeoutMs` | `30000` | 等待 QQNT 和 WebUI 就绪的超时，最小值为 `3000`；首次启动至少为 `180000` |
| `checkIntervalMs` | `2000` | 状态轮询间隔，最小值为 `1000` |
| `autoStart` | `true` | 随 DSH 启动整套服务 |
| `autoUpdate` | `false` | 所选通道存在更高版本时自动更新 |
| `updateChannel` | `stable` | `stable` 或 `prerelease` |
| `watchdogEnabled` | `true` | 运行中检测到核心服务异常时自动重启整套 |
| `watchdogMaxRetries` | `3` | 自愈重启次数上限；达到上限后停止自动重启并保留异常原因，手动操作后重新计数 |
| `watchdogCooldownMs` | `5000` | 首次自愈前等待时间；连续失败按 5 秒、10 秒、20 秒……退避，单次最长 5 分钟 |
| `watchdogStableMs` | `120000` | 自愈成功后连续稳定运行的时长，达到后重置重试计数 |

DSH 数据目录默认为 `%USERPROFILE%\.dsh`，设置 `DSH_HOME` 后使用该环境变量指定的目录。修改配置后需重载插件或重启 DSH。

## 异常自愈

整套服务启动成功后，后台自检会持续检查 QSign、QQNT 管理接口和 WebUI。检测到子进程退出或核心端口无监听时，状态会先变为「部分运行 / 异常」并记录具体原因，然后按冷却时间自动重启整套。连续失败采用指数退避（默认 5 秒、10 秒、20 秒），达到 `watchdogMaxRetries` 后进入「重试已用尽」并停止自动重启。

自愈成功后不会立刻清零重试次数，而是先进入稳定观察期；连续稳定运行达到 `watchdogStableMs` 后才重置计数。手动启动、全部重启、全部停止或更新会取消待执行的自愈并重新计数。界面会显示当前自愈状态、重试次数、下次自愈时间和最近异常原因。

## 自动安装与更新

首次安装和更新均使用官方 Release。下载写入稳定的 `.part` 临时文件；遇到超时、连接重置或不完整响应时自动重试，有进度时通过 HTTP Range 从断点续传，服务器不支持 Range 则自动从头重下。下载完成后校验 SHA-256，不匹配时不会修改现有安装。校验通过后还会用包内自带的 Python 预检 `webui/server.py` 能否导入，缺少依赖模块的坏包会在停止旧服务前被拒绝。替换前备份旧程序文件；替换失败会回滚，新版本无法启动时会自动恢复备份的程序文件并重新拉起旧版本，运行数据 `data/` 始终保留。

更新过程保留 `data/` 目录，登录状态、配置和密码不会因升级被清除。自动更新默认关闭。开启后，插件在每次启动时检查一次，之后每 30 分钟检查一次，仅在所选通道存在更高版本时执行更新。

自动更新目前仅支持 Windows x64。升级会替换程序文件，对 `qqnt_onebot.exe` 或其他程序文件进行的手工修改（例如二进制热修）不会保留。

## HTTP API

WebUI 运行时，面板会在后台预取登录入口。浏览器（`http://` 或 `https://`，包括经 dsh-pocket 的局域网访问）复用已登录的 DSH Web 服务，使用相对当前页面源的入口；插件响应时设置 DeepSuki 会话 Cookie，再进入同源反向代理 `/nyako-deepsuki-v2/api/webui/`，因此不需要额外端口。DSH 桌面窗口运行在 `dsh-app://` 自定义协议下，且交给外部浏览器时没有 DSH 会话，所以桌面端按需懒启动一个仅监听 `127.0.0.1` 随机端口的插件内入口：入口链接 2 分钟内有效、只能使用一次，响应设置 `ds_session` 后直接跳转到 `http://127.0.0.1:6099/`，插件卸载或 DSH 退出时关闭。每次点击都会重新获取会话，密码和 CSRF 令牌不会写入页面或日志；反向代理只向本机 DeepSuki 转发 `ds_session` Cookie，不会转发 DSH 的鉴权 Cookie。

- `GET /nyako-deepsuki-v2/api/status`
- `GET /nyako-deepsuki-v2/api/qr`：获取当前 QQ 登录二维码 PNG
- `GET /nyako-deepsuki-v2/api/open-webui/launch`：返回相对当前页面源的登录入口路径；带 `?desktop=1` 时返回一次性 `127.0.0.1` 回环登录入口的绝对地址（JSON）
- `GET /nyako-deepsuki-v2/api/open-webui`：在 DSH 同源端口下发 WebUI 会话 Cookie 并返回自动跳转页
- `/nyako-deepsuki-v2/api/webui/`：DeepSuki WebUI 的同源反向代理（HTML、JS、CSS 中的根路径自动改写；接口响应保持原样）
- `POST /nyako-deepsuki-v2/api/action`

`POST` 请求体示例：

```json
{ "action": "start" }
{ "action": "stop" }
{ "action": "restart" }
{ "action": "refresh" }
{ "action": "setAutoStart", "autoStart": true }
{ "action": "setAutoUpdate", "autoUpdate": true }
{ "action": "setUpdateChannel", "channel": "prerelease" }
{ "action": "checkUpdate" }
{ "action": "applyUpdate", "tag": "可选，指定版本", "force": false }
{ "action": "checkPluginUpdate" }
{ "action": "retryLogin" }
```

## 日志与数据目录

默认位于 `%USERPROFILE%\.dsh\plugins-data\deepsuki-autostart\`：

| 文件 | 说明 |
| --- | --- |
| `runtime.log` | 插件运行日志，包含启停、安装和更新记录，敏感信息已脱敏 |
| `settings.json` | 从界面保存的设置 |

插件会展示登录状态和二维码；QQ 掉线原因、账号风控或签名失败仍需要查看 DeepSuki WebUI 和 QSign 自身的日志。

## 已知限制

- 仅支持 Windows x64，不支持 Linux、macOS 和 Windows ARM64。
- 插件不提供签名服务，也不处理 QQ 掉线、账号风控或协议错误。
- 首次登录仍需用户用手机 QQ 手动扫码并确认，插件只负责展示二维码和打开 WebUI，不代替手机端确认。
- 更新使用官方程序包，不会保留对程序文件的本地修改。

## 版本规则

版本号格式为 `主版本.功能版本.修订版本`，后两位最小值均为 1：

- 小改动、小 bug 修复：递增修订版本，例如 `2.1.1` → `2.1.2`
- 功能性增改：递增功能版本并将修订版本重置为 1，例如 `2.1.1` → `2.2.1`
- 大版本整改：递增主版本并将功能版本、修订版本重置为 1，例如 `2.1.1` → `3.1.1`

## License

[MIT](./LICENSE)
