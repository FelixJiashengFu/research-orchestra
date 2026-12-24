# Research Orchestra 0.6.0 · macOS

[下载 DMG](https://github.com/FelixJiashengFu/research-orchestra/releases/download/v0.6.0/Research-Orchestra-0.6.0-macOS-arm64.dmg) · [备用 ZIP](https://github.com/FelixJiashengFu/research-orchestra/releases/download/v0.6.0/Research-Orchestra-0.6.0-macOS-arm64.zip) · [SHA-256 清单](https://github.com/FelixJiashengFu/research-orchestra/releases/download/v0.6.0/SHA256SUMS.txt)

> 本页说明已发布的 0.6.0 独立版。0.7.0 的统计推断、论文图和引用核实目前需从源码运行，见[首页](../README.md#快速体验)。

支持 Apple Silicon 和 macOS 13.5 或更高版本。首次打开前，请核对来源与校验值。应用采用本地临时签名，未使用 Apple Developer ID，也未公证。macOS 可能拦截从网络下载的副本。请勿关闭系统安全保护。

[English guide](macOS.en.md) · [返回首页](../README.md)

## 安装与试用

1. 打开 DMG，把 Research Orchestra 拖到「应用程序」。使用 ZIP 时，解压后移动完整的 App。
2. 启动 App。窗口与工人面板都使用内置 WebKit，无需另开浏览器或终端。配对分析、模板预览、核稿和 ZIP 导出可离线使用。
3. 看侧栏底部的「ChatGPT 订阅」。已登录时直接使用。如果需要登录，选择菜单「Research Orchestra → 使用 ChatGPT 登录…」，确认后在浏览器完成官方登录。该步骤可能替换本机 Codex 现有的登录方式。不要把凭据发给他人。
4. 用「论文工作室 → 载入示例 → Codex 写作」试用模型。确认后，当前正文、主题、模板要求、来源标题和数据汇总将发送给 OpenAI。写作建议与原稿分开显示，可另存或检查后采用。原稿内自行粘贴的数据也会随正文发送。

## 自动保存与恢复

在「文件 → 自动保存与恢复」查看并管理恢复副本，也可以点击页面标题旁的保存状态。默认自动保存快速开题、研究设计、配对分析表、论文和未创建的数学课题。恢复时先点标题预览，再决定是否打开。编辑恢复内容会另建副本。

默认目录为 `~/.research-orchestra/recovery/`。自动副本与手动副本分别最多 30 份，每份最多 8 MiB。两者都是本机明文文件，可能包括附件和实验数据。在处理敏感材料前可关掉自动保存。关闭开关不删除已有副本。

正常退出时会先尝试写入待保存内容。遇到超时或失败，可取消退出，另存或复制内容。强制退出只能恢复上次成功写入的版本。长期保留请另存手动草稿或研究 ZIP。

## 保存到本机，稍后继续

在概览选择「跟着示例做一遍」可离线练习。点击误差升高的样本 QC-05，核对两个读数，再生成示例稿。工作台只在你点「打开示例稿」后切到编辑器。替换有改动的稿件前会请你确认。

在研究设计、数据分析或论文工作室，选择「文件 → 存为本机草稿…」。确认名称和保存范围后，工作台在本机新建一个明文副本。后续改动需要再次保存。下次打开时点概览的最近草稿，或按 ⇧⌘O 搜索。可从列表直接下载稿件 Markdown。删除只影响选中的副本，无法撤销。

默认目录为 `~/.research-orchestra/drafts/`，最多 30 份，每份上限 8 MiB。设计稿包括所附文本文件。稿件可以包含导入的完整实验数据，来自本机运行的稿件需保留原运行记录。再次打开草稿时不会启动模型，也不会继承旧的核稿结论。如需核对原 ZIP，请重新选择原包。历史摘要只记录保存草稿时的来源信息。

## 中英文与快捷键

在侧栏底部选择 **EN** 或 **中文**，也可从应用菜单切换。工作台、原生菜单和工人面板共享同一选择，重新启动后仍然生效。深浅外观也会在重开后保留。语言设置不会改写表格、引用、模型输出或已打开的稿件。系统文件选择器等控件采用 macOS 的系统语言。

| 快捷键 | 操作 |
| --- | --- |
| ⌥⌘R | 自动保存与恢复 |
| ⌘F / ⌘G / ⇧⌘G | 在稿件中查找替换 / 下一处 / 上一处 |
| ? | 在输入框外查看快捷键 |
| ⌘1–6 | 切换概览、研究设计、数据分析、数学研究、运行与稿件、论文工作室 |
| ⌘7 / ⌘K | 打开工人面板 / 搜索命令 |
| ⌥⌘S / ⇧⌘O | 存为本机草稿 / 打开本机草稿列表 |
| F8 / ⇧F8 | 下一条 / 上一条检查意见。部分键盘需同时按 Fn |
| ⌘O | 打开研究包，可填写原包清单 SHA-256 |
| ⌘S / ⇧⌘S | 保存 Markdown / 导出已检查的研究包 |
| ⌘Enter | 在表格中复算，在正文中重新核稿 |

**从旧版本升级。** 先在旧版导出需要保留的研究包，再退出旧版。打开新版后按 ⌘O，选择原 ZIP。验证后，工作台会恢复主题、正文、模板和逐例记录。导入件只保留证据，独立复核需要重新进行。保存到项目库时请确认原有 Studio 资料的版本。

关掉主窗口后会话保持运行，点击程序坞图标可恢复。⌘Q 退出时会结束该进程启动的任务，请先保存稿件。

## 账号、数据与依赖

- App 内置 Codex CLI、Deno、Python 标准库和 Node.js，不要求先安装 Codex 桌面应用或独立的 PaperOrchestra Studio。使用 Git 工作树的研究项目、实验和独立复核需要可用的本机 Git 2.38+。可在终端运行 `git --version` 检查。
- 使用本机 Codex 的 ChatGPT 登录。用户不需要粘贴 API 密钥。登录或用量不足时，当前请求会报错，不会自动改用其他模型服务。登录检查只验证认证方式，未查询套餐余额。订阅用量、额外额度和组织限制由账号设置决定。
- 工作台启动私有的本机回环服务。研究目录默认为 `~/.research-orchestra`。本地配置、个人资料和登录信息不包含在发行包中。保存到 Studio 需确认，沿用本机 Studio 数据库。联网文献检索会向所选学术来源发送关键词。
- 应用内提供 Markdown 写作建议和 XeLaTeX 初稿导出。独立的[完整投稿写作流水线](writing.md)从源码启动，另需 Python 科研依赖与 TeX。订阅写作使用文字输入，不做图片视觉审查。
- 本版只约束 Research Orchestra 的入口。原有独立插件、旧应用和用户自行运行的脚本仍保留各自的配置。

## 从源码构建

在 Apple Silicon 上安装 Apple Command Line Tools、Python 3.11+ 与 Git。检出发行标签后，从仓库根目录执行以下命令。首次构建需要联网获取经过 SHA-256 固定的发行文件。每次使用新的构建目录。

```sh
python3 desktop/scripts/build_macos.py --smoke-test
cd artifacts/dist
shasum -a 256 -c SHA256SUMS.txt
```

[构建脚本](../desktop/scripts/build_macos.py)核对运行时摘要和动态链接路径，按清单复制受 Git 跟踪的工程资源，编译原生外壳并创建 DMG、ZIP 和校验文件。测试模式使用临时目录，无需登录或模型调用。WebKit 在导出内存 ZIP 时可能打印 `sandbox_extension_issue_file failed` 诊断信息，测试会核对实际下载的文件签名和稿件条目，再把同一 ZIP 导回工作台。还会检查新手练习、草稿保存与恢复、语言切换、原生菜单、逐例索引和工人面板。

内置运行时来自 [OpenAI Codex CLI 0.176.0](https://github.com/openai/codex/releases/tag/rust-v0.176.0)、[Deno 2.9.9](https://github.com/denoland/deno/releases/tag/v2.9.9)、[Node.js 24.24.0](https://nodejs.org/dist/v24.24.0/) 和 [Astral Python Build Standalone 3.12.16](https://github.com/astral-sh/python-build-standalone/releases/tag/20261026)。对应许可及声明收录在包内 `Contents/Resources/runtime/`。集成项目的许可见 [NOTICE](../NOTICE)。
