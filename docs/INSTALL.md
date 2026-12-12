# 安装 MiFiPanel

MiFiPanel 是管理界面。随身 Wi‑Fi 上运行 OpenUI，电脑上运行 MiFiPanel，手机和电脑的浏览器都可以把 MiFiPanel 安装为应用。

## 1. 给 U60 Pro 安装 OpenUI

1. 在设备标签及原厂管理页核对型号 **U60 Pro（MU5250）** 和完整固件版本。若设备已经运行兼容的 OpenUI agent，可直接进入第 2 步。
2. 从 [OpenUI Releases](https://github.com/dklasens/MU5250-OpenUI/releases/latest) 下载适合 Windows 或 macOS 的 Open U60 Pro Installer。连接设备后，按[上游安装器说明](https://github.com/dklasens/MU5250-OpenUI/blob/main/installer/README.md)选择 **Check device**，先核对安装器识别的型号和固件，再按提示安装。不同地区和运营商的固件需要分别核对。
3. 安装完成后，用安装器打开 OpenUI 网页，确认能登录并看到设备状态。默认网页端口是 **8080**，MiFiPanel 要访问的是 OpenUI agent 的 **9090** 端口。记下 agent 地址和 OpenUI 密码。

机器使用 TopFlow（MU5252）时，可使用已有的 [zwrt-datad LAN 鉴权服务](https://github.com/33333s/zwrt-datad/blob/main/docs/API.md)。在 MiFiPanel 中选 TopFlow 实验性只读后端。固件与功能的实机范围见[兼容性表](https://github.com/ren2019/MiFiPanel#兼容性与设备接入)。

## 2. 下载并启动 MiFiPanel

1. 在电脑上安装 [Node.js](https://nodejs.org/en/download/)，选择 22.12 或更新的 LTS 版本。
2. 从 [MiFiPanel Releases](https://github.com/ren2019/MiFiPanel/releases/latest) 下载 `MiFiPanel-v<版本号>.zip`，解压并在 `MiFiPanel` 目录打开终端。ZIP 已包含构建好的网页和本地服务，可直接启动。
3. 电脑连上随身 Wi‑Fi，或者确认电脑能访问 OpenUI agent。默认 agent 地址为 `http://192.168.0.1:9090`。运行以下命令：

   ```sh
   node scripts/serve.mjs
   ```

   如果 agent 地址不同，先按实际地址设置 `OPENUI_TARGET`。例如：

   **macOS / Linux**

   ```sh
   OPENUI_TARGET=http://192.168.1.1:9090 node scripts/serve.mjs
   ```

   **Windows PowerShell**

   ```powershell
   $env:OPENUI_TARGET = "http://192.168.1.1:9090"
   node scripts/serve.mjs
   ```

4. 打开 [127.0.0.1:4173](http://127.0.0.1:4173/)，进入「设置 → 我的设备」。找到 API 地址为 `/api` 的条目，用右侧菜单编辑；如果列表中没有该条目，添加一个。上游 OpenUI 请选择「**OpenUI（登录后只读）**」。保存后选择该设备，输入第 1 步所用的 OpenUI 密码。提供公开首页的 OpenUI 分支可选择「OpenUI（免登录首页）」。
5. 没有设备时，也可以打开「设置 → 查看演示数据」。启动终端需保持运行；按 Ctrl+C 可以停止服务。

TopFlow 的启动方式相同，将 `DATAD_TARGET` 指向设备的 datad LAN 鉴权地址（通常为端口 9461），把设备配置里的 API 地址设为 `/datad`，然后用设备的原厂管理凭据登录。

## 3. 安装为 PWA

### 在电脑上

用 Chrome 或 Edge 打开 MiFiPanel，在地址栏或浏览器菜单中选择安装。Edge 的菜单路径是「设置及更多 → 更多工具 → 应用 → 安装此站点作为应用」。之后可以从系统应用列表打开。MiFiPanel 本地服务仍由第 2 步的终端提供。 [Edge 安装网页应用](https://support.microsoft.com/en-us/edge/install-manage-or-uninstall-apps-in-microsoft-edge) · [Chrome 安装网页应用](https://support.google.com/chrome/answer/9658361?co=GENIE.Platform%3DDesktop)

### 在手机上

手机需要一个能访问同一套 MiFiPanel 网页及 API 的 **HTTPS 地址**。第 2 步的 `127.0.0.1` 只在启动服务的电脑上可用。可在电脑上用 HTTPS 同源反代托管 MiFiPanel，或者让手机与电脑加入同一个私有 tailnet，再使用 Tailscale Serve。

以 Tailscale Serve 为例，在已启动 MiFiPanel 的电脑上运行：

```sh
tailscale serve --bg http://127.0.0.1:4173
```

按 Tailscale 提示启用 HTTPS。在手机浏览器打开命令显示的 HTTPS 地址。网页和设备 API 一起经过该地址，MiFiPanel 里的设备地址保留为 `/api` 或 `/datad`。使用前可在电脑上运行 `tailscale serve status` 查看现有配置和访问范围。 [Tailscale Serve 文档](https://tailscale.com/docs/reference/tailscale-cli/serve)

- **iPhone**：用 Safari 打开 HTTPS 地址，点「分享 → 添加到主屏幕」，如果出现「打开为 Web App」，启用后再点「添加」。 [Apple 安装网页应用说明](https://support.apple.com/en-az/guide/iphone/iphea86e5236/26/ios/26)
- **Android**：用 Chrome 打开 HTTPS 地址，打开浏览器菜单，选择「添加到主屏幕 → 安装」。 [Chrome Android 安装网页应用](https://support.google.com/chrome/answer/9658361?co=GENIE.Platform%3DAndroid)

## 校验下载

从同一个 Release 下载 ZIP 和同名的 `.zip.sha256` 文件。在这两个文件所在的目录运行下列命令，按实际文件名替换示例里的 `v0.1.0`。

- macOS：`shasum -a 256 -c MiFiPanel-v0.1.0.zip.sha256`
- Linux：`sha256sum -c MiFiPanel-v0.1.0.zip.sha256`
- Windows PowerShell：`Get-FileHash .\MiFiPanel-v0.1.0.zip -Algorithm SHA256`。将输出与校验文件中的值比较。

解压后可在 `VERSION` 文件查看版本号。记录 Release tag 和 ZIP 的 SHA-256，之后可以确认部署用的是哪一份安装包。
