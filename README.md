# MiFiPanel

随身热点的状态与诊断面板。一款可安装的 Web 应用，用来查看已运行 OpenUI 的中兴 U60 Pro（MU5250）的电量、流量、蜂窝信号和温度，对照实时曲线并导出诊断 CSV。

MiFiPanel is a mobile-friendly status and diagnostics PWA for hotspots running OpenUI. It includes a local demo you can use without hardware.

## 无设备体验

需要 Node.js 22.12 或更新版本及 npm。在仓库根目录开始。第一个终端启动模拟设备：

```sh
cd pwa
npm ci
npm run build
npm run mock
```

第二个终端启动预览：

```sh
cd pwa
OPENUI_TARGET=http://127.0.0.1:9091 npm run preview -- --host 127.0.0.1 --port 4173 --strictPort
```

打开 [localhost:4173](http://localhost:4173/)。状态页会自动读取模拟设备。进入「短信」查看登录流程，演示密码为 `demo`。在「诊断」页可查看曲线和导出 CSV。

## 连接设备

MiFiPanel 是客户端。设备需要已有兼容的 OpenUI agent 或 zwrt-datad 服务，并能从托管 PWA 的主机访问。请先查阅对应设备端项目的安装和固件说明。

| 后端 | 可用功能 | 验证范围 |
| --- | --- | --- |
| OpenUI（免登录首页） | 公开状态、诊断、CSV。登录后还提供短信读取与部分设备管理。 | U60 Pro 飞猫 B25 有基础读数与登录的真机记录。设置写入和恢复按具体固件验证。 |
| OpenUI（登录后只读） | 登录后查看状态、健康、信号、客户端、流量和诊断。 | 已通过本地模拟验收。原版国行 B31 与港版 HK B04 待真机验收。 |
| TopFlow（MU5252，实验性） | 通过 zwrt-datad 读取健康数据与内置 5G 基带的信号、速率和会话用量。诊断 CSV 记录链路范围。 | 已通过模拟验收。TopFlow 真机、外挂基带和聚合流量待验证。 |

OpenUI 连接示例。把示例地址替换为你的 agent 地址，然后在「设置 → 我的设备」添加设备，API 地址填 `/api`：

```sh
cd pwa
OPENUI_TARGET=http://192.168.0.1:9090 npm run dev -- --host 127.0.0.1
```

TopFlow 使用 [zwrt-datad 的 LAN 鉴权端口](https://github.com/33333s/zwrt-datad/blob/main/docs/API.md)。把 `DATAD_TARGET` 指向设备的 LAN 鉴权地址（通常为 9461 端口），在设备配置选择「TopFlow · zwrt-datad（只读）」，API 地址填 `/datad`，使用设备已有的原厂管理凭据登录。

PWA 生产部署使用可信 HTTPS，并同源转发设备 API。OpenUI 使用 `/api/*`，TopFlow 只需转发 `POST /datad/auth/login` 和 `GET /datad/state`。登录默认在当前标签页有效。只有选择记住登录时，浏览器才会持久保存该连接的会话。诊断 CSV 是当前页面采样窗口的导出。

## 开发与验证

```sh
cd pwa
npm ci
npm run typecheck
npm test
npm run build
```

浏览器验收需要 Bash、curl、lsof 和 Playwright Chromium。它从复制的源码构建并启动独立的本地模拟服务。

```sh
mifipanel_playwright_dir="$(mktemp -d)"
npm install --prefix "$mifipanel_playwright_dir" --no-save --no-package-lock playwright@1.61.1
"$mifipanel_playwright_dir/node_modules/.bin/playwright" install --only-shell chromium
export PLAYWRIGHT_PATH="$mifipanel_playwright_dir/node_modules/playwright"
bash scripts/verify-browser.sh session
bash scripts/verify-browser.sh diagnostics
bash scripts/verify-browser.sh backend-compatibility
```

反馈建议附上设备型号、完整固件版本、后端版本及复现步骤。分享日志和截图前，请移除登录凭据、短信内容和设备标识。

## 许可证与致谢

MiFiPanel 使用 [MIT 许可证](LICENSE)。设备端项目 [MU5250-OpenUI](https://github.com/dklasens/MU5250-OpenUI) 与 [zwrt-datad](https://github.com/33333s/zwrt-datad) 分别维护。UI 依赖的来源和授权见 [第三方声明](THIRD_PARTY_NOTICES.md)。
