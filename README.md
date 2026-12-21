<div align="center">
  <img src="./icon.svg" width="76" alt="DeepSuki 启动器图标">
  <h1>DeepSuki 启动器</h1>
  <p><strong>DSH 醒了，DeepSuki 也别想赖床。</strong></p>
  <p>给 DeepSeek Harness 用的 DeepSuki 整套管理插件</p>
  <p>
    <img alt="DSH" src="https://img.shields.io/badge/DSH-%5E0.3.0--rc.4-0ea5e9?style=flat-square">
    <img alt="平台" src="https://img.shields.io/badge/platform-Windows%20x64-0078D4?style=flat-square&logo=windows11&logoColor=white">
    <img alt="测试版本" src="https://img.shields.io/badge/DeepSuki-v0.2.77-22c55e?style=flat-square">
    <img alt="许可证" src="https://img.shields.io/github/license/KanzakiD/dsh-deepsuki-autostart?style=flat-square&color=0ea5e9">
  </p>
</div>

## 这玩意儿是干嘛的

DeepSuki 启动器是个跑在 DeepSeek Harness 里的本地插件，管的是 DeepSuki 这套东西的开关、状态和版本。

QSign、QQNT、WebUI、OneBot、反向 WS 本来就拴在一根绳上，少一个都不算整套。这个插件把它们收进同一份生命周期：DSH 起来它跟着起，点停止就一起收，侧边栏里还能重启、看端口、查版本、升级。

不是官方项目。它最初只是因为 DSH 重启后 DeepSuki 没跟着起来，旧启动器又只拉 QSign 和 QQNT、把 WebUI 忘在一边，才被折腾出来的。

```mermaid
flowchart LR
    D[DeepSeek Harness] --> L[DeepSuki 启动器]
    L --> Q[QSign :18080]
    Q -->|签名端口就绪| S[run_trial.py]
    S --> N[QQNT + WebUI :6099]
    N --> O[OneBot :5700]
    N --> R[反向 WS 等端点]
```

## 它管什么

| 事项 | 具体表现 |
| --- | --- |
| 整套启停 | 整套启动、全部重启、全部停止、刷新。插件卸载或 DSH 退出时，会收掉自己拉起来的子进程 |
| 按顺序启动 | 先拉 QSign，等签名端口真的能连上，再启动 QQNT 和 WebUI。不会三个进程一起冲出去互相干等 |
| 缺啥补啥 | 目录里没有完整的 DeepSuki，就去 GitHub Release 下官方 Windows x64 一键包，核对 SHA-256 再解压；QSign 没装，就调用官方 WebUI 自带的安装器去部署 |
| 状态看实时的 | 从 DeepSuki 管理接口同步端点，端口在不在听、QQ 有没有登录、OneBot 通不通都摆出来。整套停了不会还挂着过期端点在装正常 |
| 版本和更新 | 看当前版本、最新版本，支持稳定版和预发布通道、手动检查、自动更新。升级前备份旧程序，替换失败回滚，新版起不来会试着把旧版拉回来 |
| 日志脱敏 | 最近事件和运行日志里的令牌、密码、密钥会被替换成 `***` |

## 它不管什么

- 不是签名服务，也不修 QQ 掉线、风控、协议报错。这些得看 DeepSuki 和 QSign 自己的日志。
- 不替你扫码。第一次登录还是得打开 WebUI 用手机 QQ 扫。
- 不支持 Linux、macOS 和 Windows ARM64。自动安装和进程管理都是照 Windows x64 写的。
- 不保留你对程序文件做的手工修改。升级用的是官方包，二进制热修、魔改 DLL 之类的升级后会没，得自己重打。

## 装之前

- Windows 10/11 x64。
- DeepSeek Harness `^0.3.0-rc.4`。
- 机器能访问 GitHub Releases，第一次安装和检查更新都要联网。
- 不需要另装 Node.js 或 Python：插件跟着 DSH 跑，DeepSuki 一键包里自带 Python。

## 安装

把仓库放到一个固定位置，别搁临时目录：

```sh
git clone https://github.com/KanzakiD/dsh-deepsuki-autostart.git
```

在 DSH 里打开 **插件 → 添加插件**（英文界面是 **Plugins → Add plugin**），选这个目录。装好后重载插件或重启 DSH，侧边栏里应该能看到 **DeepSuki**。

仓库自带的 `cordis.patch.yml` 没有写死安装路径。全新安装会走自动部署，把官方包放进 DSH 插件数据目录里的 `plugins-data/deepsuki-autostart/deepsuki`。如果你已经有 DeepSuki，不想让它再下一份，装之前把 `deepsukiRoot` 改成自己的目录：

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
```

## 第一次启动会发生什么

1. 插件先看 `deepsukiRoot` 下有没有完整的程序。没有就下载官方 DeepSuki 一键包，核对 Release 里的 SHA-256，通过后才解压。
2. 找到 QSign 就启动并等端口就绪；没找到就先把 DeepSuki 的 WebUI 拉起来，登录本机管理接口，调用官方自带的 QSign 安装器。下载、校验、启动都是官方 WebUI 在干，插件只负责点按钮和等结果。
3. 用官方 `run_trial.py` 拉起 QQNT 和 WebUI，参数里带 `--defer-login`，不会自己弹浏览器。
4. 第一次用还是要打开 `http://127.0.0.1:6099` 扫码登录。之后登录态由 QQ 自己保存，插件不碰二维码和登录凭据。

## 侧边栏里有什么

在 DSH 侧栏点 **DeepSuki**：

- 顶部是「随 DSH 启动」开关，以及整套启动、全部重启、全部停止、刷新按钮，旁边显示当前阶段和本次启动时间。
- 中间是 QSign、QQNT、WebUI 的状态，以及从管理接口实时同步的 OneBot、反向 WS 端点。
- 再往下是当前版本、最新版本、稳定版/预发布通道、自动更新开关、检查更新和更新按钮。下载、校验、解压时会显示进度。
- 最下面是可展开的最近事件，内容已脱敏。

在 UI 里改的 `autoStart`、`autoUpdate`、`updateChannel` 会写进 `settings.json`，之后以这里为准；配置文件里的同名项只是第一次启动时的默认值。

## 配置项

| 键 | 默认值 | 说明 |
| --- | --- | --- |
| `deepsukiRoot` | 空 | 现有 DeepSuki 安装目录。留空就用 `installDir` |
| `installDir` | `<DSH 数据目录>/plugins-data/deepsuki-autostart/deepsuki` | 自动安装的位置 |
| `qqntExe` | `qqnt_onebot.exe` | 相对安装目录，也可写绝对路径 |
| `pythonExe` | `python\python.exe` | 相对安装目录，也可写绝对路径 |
| `qsignExe` | `data\webui\qsign-app\v0.1.4\DeepSuki-QSign.exe` | 默认路径不存在时会去 `qsign-app` 下找已安装的版本 |
| `qsignPort` | `18080` | QSign 签名端口 |
| `managementPort` | `6098` | DeepSuki 本机管理接口端口 |
| `webuiPort` | `6099` | WebUI 端口 |
| `onebotPort` | `5700` | 默认 OneBot 端口，用于停止后清理残留进程 |
| `qsignTimeoutMs` | `25000` | 等 QSign 就绪的超时，最少 3000 |
| `qsignInstallTimeoutMs` | `900000` | 等官方 WebUI 部署 QSign 的超时，最少 30000 |
| `startTimeoutMs` | `30000` | 等 QQNT/WebUI 就绪的超时，最少 3000；首次启动至少给 180000 |
| `checkIntervalMs` | `2000` | 状态轮询间隔，最少 1000 |
| `autoStart` | `true` | 随 DSH 启动整套 |
| `autoUpdate` | `false` | 发现所选通道有更高版本时自动升级 |
| `updateChannel` | `stable` | `stable` 或 `prerelease` |

`DSH 数据目录` 默认是 `%USERPROFILE%\.dsh`，设置了 `DSH_HOME` 就用它。改完配置让插件重载或重启 DSH 生效。

## 更新和备份

更新只认官方 Release。下载完先核对 Release 里的 SHA-256，不匹配就不动现有安装。通过校验后停掉服务，把旧的程序文件挪去备份，再放新版本；替换出错会回滚。新版本拉不起来时，会尝试用备份把旧版拉回来。`data/` 目录保留，登录态、配置和密码不会因为升级被清掉。

自动更新默认是关的。打开后，每次启动检查一次，之后每 30 分钟看一次，只会在所选通道确实有更高版本时动手。只支持 Windows x64。

手工给 `qqnt_onebot.exe` 打过热修、或者改过程序文件的，开自动更新前想清楚：升级会换回官方二进制，原来的修改就没了。

## 接口

插件复用 DSH 的 Web 服务和同源鉴权，不额外开端口。

- `GET /nyako-deepsuki-v2/api/status`
- `POST /nyako-deepsuki-v2/api/action`

`action` 的请求体：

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
```

## 出问题看哪儿

- 插件日志：`%USERPROFILE%\.dsh\plugins-data\deepsuki-autostart\runtime.log`
- UI 设置：同目录下的 `settings.json`
- 启停和更新进度：侧边栏的「最近事件」，或者直接看上面那份日志
- QQ 掉线、扫码、签名失败：这些不是插件状态能修好的，去 DeepSuki WebUI 和 QSign 日志里找原因

## License

[MIT](./LICENSE)。拿去改、拿去嵌进自己的 DSH 配置都行，别说是官方出品就好。
