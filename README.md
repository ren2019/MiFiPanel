# MiFiPanel

**随身热点的电量、信号和网速，打开手机就能看。**

网速突然掉下来？把速率曲线和掉线恢复、小区切换的时间对在一起看。热点里的 SIM 卡收到验证码，也可以在手机上查看并复制。

面向已部署 OpenUI 的中兴 U60 Pro（MU5250）。MiFiPanel 是一款可安装的 Web 应用，也提供无需设备的本地演示。

MiFiPanel is a mobile-friendly status and diagnostics PWA for hotspots running OpenUI.

[下载 MiFiPanel](https://github.com/ren2019/MiFiPanel/releases/latest) · [安装指南](docs/INSTALL.md) · [本地体验（无需设备）](#无设备体验)

| 状态首页 · 演示数据 | 实时诊断 · 演示数据 |
| --- | --- |
| <img src="docs/images/status-demo.png" width="310" alt="MiFiPanel 状态首页，显示电量、充电状态、上下行速率和 5G 信号"> | <img src="docs/images/diagnostics-demo.png" width="310" alt="MiFiPanel 实时诊断，显示下行速率曲线、掉线和小区变化事件以及 CSV 导出入口"> |

## 产品亮点

- **出门前，先看看热点的电量和流量。** 在手机上查看电量、充电状态、温度和已用流量。
- **网速掉下来时，回看当时发生了什么。** 切换 5、15、30、60 分钟窗口，对照上下行速率与连接事件，也可导出当前窗口的 CSV。
- **热点收到的验证码，手机上直接复制。** 登录设备后查看、搜索 SIM 短信，复制识别出的验证码。

  <img src="docs/images/sms-demo.png" width="240" alt="MiFiPanel 的 SIM 短信详情，显示识别出的演示验证码和复制按钮">

  设备 SIM 短信 · 演示数据

- **手头没有设备，也能试完整流程。** 用内置演示打开状态页、回看诊断和试用短信界面。

## 安装

在 U60 Pro 上安装与设备固件匹配的 OpenUI 后，从 [GitHub Releases](https://github.com/ren2019/MiFiPanel/releases/latest) 下载 MiFiPanel ZIP。电脑解压后用 Node.js 启动网页，再用浏览器安装 PWA。手机安装需要可访问的 HTTPS 地址。 [设备端、电脑端与手机端安装指南](docs/INSTALL.md)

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

## 兼容性与设备接入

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

发布和本机构建的编号见[版本规则](docs/VERSIONING.md)。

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
