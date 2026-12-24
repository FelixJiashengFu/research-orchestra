# Windows 使用指南

[返回首页](../README.md) · [English](#english)

已在 Windows 11 上测试。目前从源码运行，没有安装包。

## 准备

在 PowerShell 中安装一次即可。已经装过的可以跳过。

```powershell
winget install Git.Git
winget install DenoLand.Deno
winget install Python.Python.3.12
```

离线分析、核稿和导出只需要以上三项。数学研究另需 [Node.js 24](https://nodejs.org/)，模型写作和派工另需已用 ChatGPT 登录的 Codex CLI。

## 启动

```powershell
git clone https://github.com/FelixJiashengFu/research-orchestra.git
```

打开 `research-orchestra` 文件夹，双击 **`Research-Orchestra.cmd`**。工作台会借用本机的 Edge 或 Chrome 打开独立窗口，使用单独的浏览器配置，不影响你平时的标签页和登录状态。

关闭工作台窗口即可退出，后台服务会一起停止。如果还有任务在运行，会等任务结束再退出。想立即停止，在命令行窗口按 Ctrl+C。

**放进开始菜单**　在仓库目录运行以下命令。移除时加 `--remove`。移动文件夹后请重新运行一次。

```powershell
deno task shortcut
```

## 常见问题

| 现象 | 处理 |
| --- | --- |
| 提示缺少 Deno | 安装后重新打开。刚装完时，可能需要注销再登录才能识别。 |
| 提示需要 Python 3.11 | 系统自带的 `python3` 只会打开 Microsoft Store。安装上面的 Python，或用环境变量 `ORCHESTRA_PYTHON` 指定 `python.exe`。 |
| 没有打开独立窗口 | 没找到 Edge 或 Chrome 时，命令行窗口会显示地址，请复制到浏览器打开。也可用 `ORCHESTRA_BROWSER` 指定基于 Chromium 的浏览器。 |
| 联网核实引用时证书报错 | 部分杀毒软件会检查 HTTPS 流量。启动脚本已让 Deno 信任系统证书，请用上面的方式启动。 |
| 中文 LaTeX 稿编译失败 | 使用 XeLaTeX。稿件会依次尝试 Fandol、宋体等字体。 |

研究数据默认保存在 `%USERPROFILE%\.research-orchestra`，可用 `DS_WORKERS_HOME` 更改。窗口的浏览器配置在其中的 `window` 文件夹。

---

## English

[Home](../README.en.md)

Tested on Windows 11. It runs from source and has no installer yet.

1. Install Git, Deno and Python with the three `winget` commands above. Mathematics also needs [Node.js 24](https://nodejs.org/). Model writing and dispatch need Codex CLI signed in with ChatGPT.
2. Clone the repository and double-click **`Research-Orchestra.cmd`**. The workbench opens in its own Edge or Chrome window with a separate profile. Your tabs and sign-ins are not used.
3. Close the window to quit. The local service stops too, after any running tasks finish. Press Ctrl+C in the console window to stop them at once.

`deno task shortcut` adds a Start menu entry. Add `--remove` to delete it. Run it again if you move the folder.

- **Python 3.11 is required.** The `python3` command that ships with Windows only opens the Microsoft Store. Install Python as shown above or set `ORCHESTRA_PYTHON` to the full path of `python.exe`.
- **No separate window.** If neither Edge nor Chrome is found, the console shows an address to open. Set `ORCHESTRA_BROWSER` to use another Chromium browser.
- **Certificate errors during reference checks.** Some antivirus tools inspect HTTPS traffic. The launcher makes Deno trust the system certificates, so start the workbench with it.

Study data is stored in `%USERPROFILE%\.research-orchestra` by default. Set `DS_WORKERS_HOME` to change it.
