<div align="center">

<a href="docs/brand.md"><img width="116" height="116" src="worker/server/studio/assets/mark.png" alt="Research Orchestra 手绘纸鹤标志"></a>

# Research Orchestra · 研究工作台

**简体中文**　·　[English](README.en.md)

**让稿件里的每一个实验数字，都能查回样本，也经得起审稿人追问。**

从研究设计、并行实验到论文核稿，使用同一份可复算的证据。

[![Offline checks](https://github.com/FelixJiashengFu/research-orchestra/actions/workflows/integration.yml/badge.svg)](https://github.com/FelixJiashengFu/research-orchestra/actions/workflows/integration.yml)
[![Plugin 0.7.0](https://img.shields.io/badge/plugin-0.7.0-0069da)](.codex-plugin/plugin.json)
[![Deno 2](https://img.shields.io/badge/Deno-2-102c47)](deno.json)
[![Python](https://img.shields.io/badge/Python-3.11%2B-0069da)](bridge)
[![License](https://img.shields.io/badge/license-Apache--2.0%20%2B%20MIT-00837b)](NOTICE)

**[Windows 源码版双击启动](docs/windows.md)** · **[下载 macOS 独立版 v0.6.0 · Apple Silicon](https://github.com/FelixJiashengFu/research-orchestra/releases/download/v0.6.0/Research-Orchestra-0.6.0-macOS-arm64.dmg)** · [全部安装包与校验值](https://github.com/FelixJiashengFu/research-orchestra/releases/tag/v0.6.0) · [安装说明](docs/macOS.md)

[快速体验](#快速体验) · [统计方法](docs/statistics.md) · [核对一个样本](#核对一个样本) · [打开研究包续写](#打开研究包续写) · [从表格到论文](#从表格到论文) · [写作与排版](docs/writing.md) · [智能体插件](#智能体插件) · [开发与验证](#开发与验证) · [纸鹤原图](docs/brand.md)

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/home-dark.png">
  <img width="1080" src="docs/images/home.png" alt="Research Orchestra 概览。玻璃纸鹤下方可输入研究问题，对比模拟实验，进入数据分析、数学研究或论文工作室。">
</picture>

</div>

## v0.7.0　经得起审稿人追问

「平均误差降了 0.1 mg/L」之后，审稿人会接着问：置信区间多宽？比较了几个方案？去掉一个样本还成立吗？引用的文章还在不在？这一版在本机把这些问题先答一遍。

概览切到 **质控误差 → 查看分析**。两种拟合单独检验都是 p < 0.05，看上去都有效。但它们共用一个基线，按 Holm 校正后都是 p = 0.0598，工作台给出的结论是「尚无定论」。

<p align="center"><img width="760" src="docs/images/inference.webp" alt="两种拟合方法的 95% 置信区间、Holm 校正 p 值，以及去掉 QC-03 后结论改变的提示"></p>

| 审稿人会问 | 工作台给出什么 |
| --- | --- |
| 差异可靠吗 | 数据分析 → 差异是否可靠。配对 t 检验的 95% 置信区间、p 值和效应量 dz。多个方案自动作 Holm 校正，精确 Wilcoxon 与符号检验用来对照。[方法与验证](docs/statistics.md) |
| 是不是靠一个样本撑着 | 逐个去掉样本，重做整套分析。上例去掉 QC-03 后校正 p 变为 0.00359，结论会翻转，点一下就能定位到原始行。 |
| 样本量够吗 | 填写你在意的最小改善，估算 80% 和 90% 把握各需多少对样本。 |
| 正文数字抄对了吗 | 论文工作室会重算正文里的 `t(5) = 3.006，p = 0.0299，95% CI …`。[写错时指出行号和正确值](docs/images/stats-check.webp)，结论尚无定论却写「显著」时也会提醒。 |
| 图能直接投稿吗 | 数据分析 → [论文图](docs/images/figure.webp)。单栏 85 mm 或双栏 178 mm，导出 SVG 或 600 dpi PNG，附图注。研究包的 LaTeX 稿自带同一张矢量图。 |
| 引用是真的吗 | 研究设计或论文工作室 → [核实引用](docs/images/citations.webp)。向 Crossref、DataCite 和 doi.org 查 DOI 是否存在、题名是否一致、有无撤稿。可导出 `.bib` 或复制 GB/T 7714 格式。 |

统计和核稿都在本机完成。引用只在你点击「联网核实」后查询，发出的只有 DOI。统计结论针对你提供的这批样本，实验设计和因果解释仍需自己判断。

<details>
<summary>v0.6.0 的功能：追查反例、批量导入、查找替换、运行排障</summary>

在概览切到 **质控误差 → 查看分析 → 跨方案对照与 CSV**，选择「有升有降」。同一份模拟数据里，QC-03 在线性拟合下误差增加 0.05 mg/L，在加权拟合下却减少 0.02 mg/L。点样本编号，直接回到输入表的原始行。

<p align="center"><img width="850" src="docs/images/comparison.png" alt="按退步程度排列的质控数据，逐行对照两种方法与同一基线的差值"></p>

| 我想做什么 | 入口与结果 |
| --- | --- |
| 追查反例 | 数据分析 → 跨方案对照。可按样本搜索、筛选和排序，导出全部或所有匹配分页的 CSV。每个样本每种方法占一行，原始统计不随筛选变化。 |
| 一次加入多条引用 | 研究设计 → [批量导入](docs/images/bulk.png)。每行一个 DOI 或 HTTPS 链接，可粘贴第二列标题。先在本机检查格式和重复项，再添加。需要时另点「核实引用」联网核对。 |
| 和同事讨论计划 | 研究设计 → [检查与导出](docs/images/plan.png)。可预览、复制或下载 Markdown，包含问题、假设、来源名称和链接、各批任务，省略附件正文和引用笔记。分享前请自行核对。 |
| 统一全文用词 | 论文工作室 → [查找替换](docs/images/write-tools.png)。⌘F 或 Ctrl+F 查找，Enter 和 Shift+Enter 切换。先预览，再替换一处或全部。修改后可撤销和重新核稿。点击「大纲」按 Markdown 标题跳转。 |
| 确认运行卡在哪 | 运行与稿件 → [查看下一步](docs/images/run-guide.png)。按状态筛选，定位需修订或输入已过期的阶段，查看复核意见。排障摘要只列阶段序号、状态、尝试次数和复核结论。截图为模拟运行。 |

</details>

按 `?` 查看常用快捷键，按 ⌘K 或 Ctrl+K 搜索命令。Mac 版会记住深色、浅色或跟随系统的选择。

## 自动保存与意外退出恢复

1. 编辑快速开题、研究设计、数据分析、论文或尚未创建的数学课题。停笔约 0.6 秒后开始保存，连续输入时约每 3.5 秒发起一次。看到「已自动保存」和时间，表示本机已写入那一版。
2. 如果应用意外退出，重开后点概览的「查看并恢复」。也可以打开侧栏「自动保存与恢复」，搜索名称，点名称预览，再点「恢复」。有未保存的编辑时，先确认替换。恢复不会启动模型、重新派工或复用旧核稿结论。
3. 遇到写入失败时，先保留窗口。打开「自动保存与恢复」检查提示，腾出空间或删除不再需要的恢复副本，再点「重试保存」。原运行不可用时，可在论文副本的预览里另存 Markdown。

<p align="center"><img width="540" src="docs/images/recovery.png" alt="恢复面板可搜索研究设计、表格和论文，展开查看正文，单独下载 Markdown"></p>

**保存范围**　默认开启。副本以明文保存至 `~/.research-orchestra/recovery/`，含输入的附件全文、表格或论文证据。使用 `DS_WORKERS_HOME` 时保存在该目录下的 `recovery/`。每个窗口分开保存，同一份内容的后续编辑更新当前副本。恢复后再编辑会创建新副本。每份最大 8 MiB，最多 30 份，存满后现有副本仍可更新。手动草稿单独计数，不会被覆盖。

可从恢复面板关闭自动保存，已有副本会保留到主动删除。意外退出时，只能找回最后一次成功写入的内容。重要版本请另外手动存稿或导出研究包。

## 新手练习与手动草稿

点概览里的 **跟着示例做一遍**。加权拟合降低了平均误差，哪一组样本的误差却升高了？选中它，工作台就会把原始读数写进示例稿。全程使用模拟数据，无需登录，也不会启动模型。

<p align="center">
  <img width="46%" src="docs/images/walk.png" alt="比较六组质控样本的原始读数，找出误差升高的一组">
  <img width="49%" src="docs/images/drafts.png" alt="搜索本机保存的研究设计、表格和稿件">
</p>

- **暂时写不完**　在研究设计、数据分析或论文工作室点「存为草稿」。下次启动时，概览可打开最近一份。侧栏「本机草稿」可按名称或类型查找，也能单独取回稿件的 Markdown。
- **表格算不出来**　[点击预览单元格](docs/images/cell.png)回到原文。表头缺失或列名不标准时，先看建议，再决定是否修改。可撤销上次表头修改。
- **长稿找不到错行**　按 F8 或 Shift F8 [逐条查看检查意见](docs/images/finding.png)。点「预览修正」对照差异。重要数据仍需人工复核。

「存为草稿」每次新增一份手动副本。默认以明文存放在 `~/.research-orchestra/drafts/`，可用 `DS_WORKERS_HOME` 改变工作区。最多 30 份，每份上限 8 MiB。设计草稿包含附件全文。来自运行记录的稿件需要原运行才能复核。草稿不保存模型授权，重新打开时会按当前输入重新检查。长期归档请另外[导出研究包](#打开研究包续写)。

### 逐例核对与研究包续写

- **换语言，接着写。** 在侧栏底部或手机顶栏选择 `EN` / `中文`。Mac 菜单和工人面板同步切换。已有正文、原始表格、研究问题和证据保持原文。
- **核对一条记录。** 从稿件点开 `[R2]`，按编号查样本，或只看变差的记录。修正前会标出差异，确认后只改对应行，还能撤销。
- **从 ZIP 继续。** 工作台可直接打开 v0.3.0 至 v0.7.0 的研究包。先校验清单、复算原始观测，再恢复主题、模板和可编辑稿件。

[查看英文界面](docs/images/home-en.png) · [逐例核对](docs/images/case-details.png) · [核稿差异](docs/images/repair.png) · [任务详情](docs/images/stage.png) · [版本记录](CHANGELOG.md)

**研究概览**　输入研究问题即可预览任务分工。点击配对图上的「质控误差」切换模拟数据，再选「查看分析」定位加权拟合的逐例结果。按 `⌘ K` 或 `Ctrl K` 搜索页面与命令，侧栏底部可以切换深浅色。

<details>
<summary>查看手机布局和工人面板</summary>

<p align="center">
  <img width="235" src="docs/images/mobile.png" alt="手机概览，提供可收起的导航和模拟质控分析">
  <img width="640" src="docs/images/panel.png" alt="本机工人面板在首次派工前展示的状态与任务计数">
</p>

工人面板在新标签页打开，保留研究工作台里的编辑内容。派工后可按项目、任务或模型搜索，并按工人状态筛选。

</details>

## 快速体验

**Mac 独立版**　[下载并安装](docs/macOS.md)后即可打开。内置 Codex CLI、Deno、Python 和 Node.js。支持 Apple Silicon、macOS 13.5+，采用临时签名，未经过 Apple 公证。研究派工与复核需要本机 Git。

**源码版**　准备 Git 2.38+、Deno 2 和 Python 3.11+。Windows 用户克隆后双击 `Research-Orchestra.cmd`，详见 [Windows 指南](docs/windows.md)。数学研究和桌面 MCP 另外使用 Node.js 24。离线预览无需模型账号、第三方 Python 包或 TeX。

```sh
git clone https://github.com/FelixJiashengFu/research-orchestra.git
cd research-orchestra
deno task studio --open
```

从概览打开 **论文工作室**，选择「载入示例」。在正文的结果表里把 `3000` 改成 `300`，按 ⌘ Enter 或 Ctrl Enter。系统将标出有误的行，并把「复算数据与单位」排在汇总前。改回原值再检查，即可下载研究包或保存到 Studio 项目库。启动命令显示的私有链接可以控制派工，请勿分享。

| 想做的事 | 工作台入口 | 拿到的结果 |
|---|---|---|
| 从研究问题开始 | 研究设计 → 点开阶段 → 创建本机研究 → 确认派工 | 开题报告，或含方案、1–3 轮实验和独立复核的记录 |
| 直接使用实验表格 | 数据分析 → 计算配对差值 → 送到论文工作室 | 按样本编号复算的均值、改善值、差值标准差和胜负数 |
| 使用已复核研究 | 运行与稿件 → 选择稿件 → 送到论文工作室 | 绑定运行编号与 Git 提交的正文、来源和轮次 |
| 生成写作建议 | 论文工作室 → Codex 写作 → 确认 | 基于当前正文和数据汇总生成建议。可以保留原稿、另存建议或采用后重新核稿 |
| 核稿与返工 | 论文工作室 → 重新检查 → 准备复核 | 按数值、引用、措辞分工的独立 Git 项目。启动复核需要再次确认 |
| 继续编辑 | 论文工作室 → 保存到 Studio | 经确认后把问题、来源、正文、实验记录和模板写入本机项目库，返回项目编号 |
| 续写已有稿件 | 论文工作室 → 打开研究包 ZIP | 原包完整性校验、可编辑正文、复算后的轮次与全新核稿结果 |
| 进入正式写作 | 导出研究包 → [导入 Studio](docs/writing.md) | Markdown、通用 XeLaTeX 稿、证据和审查记录，以及选定模板的写作输入 |

## 核对一个样本

选概览里的「质控误差 → 查看分析」，打开加权拟合结果。6 对模拟样本中，5 对误差减小。点「变差」能找到唯一的反例 **QC-05**。该样本从 0.58 增至 0.62 mg/L。指标越低越好，所以改善值为 **−0.04 mg/L**。

![逐例核对加权拟合的原始观测，选中 QC-05 后显示基线、方案、改善值和插入按钮](docs/images/case-details.png)

1. 点「送到论文工作室 → 阅读预览」，再点 `[R2]` 打开这一轮观测。
2. 选中 QC-05，点击「插入样本记录」。工作台生成以下独立行。

```text
[R2] case="QC-05" baseline=0.58 candidate=0.62 mg/L
```

3. 把 `0.62` 改成 `0.26`，按 `⌘ Enter` 或 `Ctrl Enter`。点检查意见定位原行，选择「对照并修正」查看差异。确认后重新检查，点击「撤销上次替换」可恢复修正前的内容。

<details>
<summary>查看核稿差异和实际修改范围</summary>

![仅候选值有差异。原稿 0.26 与复算结果 0.62 的差异被高亮显示](docs/images/repair.png)

结构化样本行要求双引号包围样本编号，并使用登记的单位。无法确认编号时，工作台提示检查原表，由作者选择正确的样本。

</details>

## 打开研究包续写

在「论文工作室」或「运行与稿件」选择 **打开研究包 ZIP**，Mac 也可按 `⌘O`。可选填原包清单的 64 位 SHA-256。如果你要核对的是某一个特定版本，请使用另行保存的可信摘要。

工作台先在本机验证 9 个文件，再按样本重新计算，核对归档的来源和统计。旧包的脚本不会运行。导入副本按外部证据处理，旧版运行的独立复核状态不会沿用。文件损坏或摘要不符时，编辑中的稿件保持原样。图形界面接受最大 8 MiB 的研究 ZIP。

```sh
deno task paper demo --language en --output first.zip
deno task paper reopen --input first.zip --json
deno task paper reopen --input first.zip --venue journal-rsc-pccp --output revision.zip
deno task verify --input revision.zip
```

在 `reopen` 命令中，`--source-manifest` 对应原包，`--manifest` 对应新预览。两者可能不同。预览 JSON 同时给出 `originalManifestSha256` 与 `manifestSha256`。完整性只能确认文件与清单相符，作者身份、原始数据来源及结论仍需独立核实。

## 从表格到论文

[Worker Orchestrator](worker/) 负责调度与复算，[PaperOrchestra Studio](studio/) 负责写作和检查。编辑稿件时点击右侧的轮次或来源编号，便能在正文定位对应标记。

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/paper-dark.webp">
  <img src="docs/images/paper.webp" alt="在论文工作室编辑模拟质控结果，右侧是复核计划、两轮实验和来源索引。">
</picture>

以下[模拟质控记录](examples/assay.csv)比较两种拟合方法的误差，单位为 mg/L。6 个样本中两种方法各有 1 个样本变差。线性拟合在 QC-03 上变差，加权拟合在 QC-05 上变差。

<details>
<summary>查看同一组模拟数据在分析页的配对图</summary>

![六组模拟质控记录与基线对照，上方给出置信区间、Holm 校正 p 值和影响最大的样本。QC-03 是线性拟合误差上升的样本。](docs/images/analysis.webp)

</details>

```sh
deno task paper table --input examples/assay.csv --metric 绝对误差 --unit mg/L --direction minimize --venue journal-acs-jctc-jpc-jcim --output study.zip
deno task verify --input study.zip
deno task write --input study.zip --output artifacts/assay
```

检查 `artifacts/assay/manuscript.md`、`ledger.json` 和 `raw_materials/`。最后一步会运行 Studio 原生输入预检。需要模型写作时请先阅读[环境、费用和数据流说明](docs/writing.md)。同名 ZIP 和已有输出目录不会被覆盖。

- **纸面数字可复算。** 采用首列 `caseId`、第二列 `baseline`、其后 1–3 个方案的 CSV 或 TSV。方向选 `minimize` 或 `maximize`，正改善值表示候选更好。最多 1,000 对样本。搜索、排序和每页 12 对的筛选只影响显示，汇总与导出保留全量观测。
- **复核有边界。** `[S1]` 指向去重后的来源，`[R1]` 指向实验轮次。自动检查覆盖编号、原始七列汇总表、单独成行的 `[R1] improvement=3000 ms`、带样本编号的基线和方案记录，正文中的 t、p、95% 置信区间，以及部分中英文措辞。自由文本的科学结论、引文是否支持论点仍需核实。
- **版本变了就重查。** 从运行进入时重读 Git 记录，检查上游尝试与复核结论。修改稿件、数据或模板会改变清单。导出和准备复核前需与预览时的清单一致。外部导入不会继承运行的复核状态。
- **研究包保留证据。** 9 个文件包含逐例观测、来源、实验轮次、模板信息和稿件。Studio 使用 BagIt 校验完整性。包内不收集原始附件、任意本机路径或实验脚本，完整复现实验另用「运行与稿件」中的原始项目归档。

**直接保存项目。** 在论文工作室确认「保存到 Studio」后，通过 Studio 项目列表或 `po_projects` 的 `get` 操作继续编辑。没有安装桌面端时，默认使用 Studio 插件项目库。可通过 `PAPER_ORCHESTRA_DB` 指向同一个本机数据库。系统会复用相同版本，稿件内容有变动时创建新项目，保留已有编辑。命令行可在原预览命令后加 `--save-project --manifest <预览摘要>`，与 `--output` 分开使用。

**命令行查引用。** `deno task paper cite --input manuscript.md --allow-network --bib references.bib` 逐个核对文稿里的 DOI 和 arXiv 链接，只发送 DOI。发现已撤稿或不存在的文献时，以状态码 1 退出，可放进投稿前的检查脚本。

还可以使用 `deno task paper demo`、`deno task paper venues`、`deno task paper evidence --input evidence.json --draft manuscript.md` 或 `deno task paper run --run-id ID --head SHA`。加 `--json` 获取完整检查结果，加 `--manifest` 固定清单摘要。

## 智能体插件

Codex 插件包含调度服务、Studio Python 工具和用于既有 PaperOrchestra Studio 的辅助桥。辅助桥保留本地项目、文献与编辑功能，禁用向旧应用转交模型任务。新 Mac App 可独立运行。插件使用本机 Codex CLI，先确认 `codex login status` 显示通过 ChatGPT 登录。

```sh
codex plugin marketplace add FelixJiashengFu/research-orchestra
codex plugin add research-orchestra@research-orchestra
```

在新会话里说「用 Research Orchestra 的模拟数据检查论文，展示每轮变化和复核计划，不要派工」。最小检查是让 `orchestra` 的 `paper` 工具执行 `{"action":"preview","source":"demo"}`。应返回 6 对模拟数据、5 组改善、1 组变差、平均改善 3000 ms 和清单摘要。

Claude Code 可在支持一步安装的版本中输入以下命令。

```text
/plugin install research-orchestra --marketplace FelixJiashengFu/research-orchestra
```

[Claude Code 清单](.claude-plugin/marketplace.json) · [工作流技能](skills/research-orchestra/SKILL.md)。其他客户端可直接运行 `deno task mcp` 使用调度及论文接口，或按[配置](.codex-plugin/mcp.json)分别连接 3 个服务。

## 本机数据与模型

研究、数学成员、论文写作和独立复核使用通过 ChatGPT 登录的 Codex。没有登录仍能离线分析和核稿。模型任务遇到登录或额度问题会停止，不会自动改用付费 API 密钥。使用方式和限额以[账号与工作区设置](https://developers.openai.com/codex/auth/)为准。

默认研究目录为 `~/.research-orchestra`，可用 `DS_WORKERS_HOME` 指定独立目录。Studio 的文献库可以沿用本机数据，模型路由固定为 Codex 的 ChatGPT 登录。可用 `ORCHESTRA_PYTHON` 选择离线适配器的 Python 解释器。未指定时自动寻找 3.11 或更高版本。

预览、核稿、打包与复核项目准备都可离线完成。准备复核时，稿件、证据和检查数据合计上限为 1 MB。工作台复核默认用 Codex 和 50,000 Token 预算，在途调用可能超过预算。只在确认资料可以交给 OpenAI 后派工。登录状态不代表剩余额度。公共检索会发送检索词，核实引用只发送 DOI，两者都需要你主动点击。分享研究包前请检查个人信息和授权。

## 开发与验证

```sh
deno task check
deno task test
deno task test:worker
deno task test:studio
```

[浏览器测试](tests/ui-smoke.mjs)另需 Playwright 和 Chromium。若 Playwright 已全局安装，在 macOS 或 Linux 可运行 `NODE_PATH="$(npm root -g)" deno task test:ui`。测试在临时工作区检查新手练习、草稿恢复、表头修正、长稿定位、手机与桌面布局、快捷键、两种语言、模板切换、逐例纠错、损坏包拒绝、研究包回读和跨窗口工人面板。`node tests/ui-smoke.mjs exerciseInference` 可只跑其中一项。额外安装 axe-core 并设置 `RO_A11Y=1` 即可复现 CI 的自动无障碍检查。测试不会调用模型。

[崩溃恢复测试](tests/recovery-crash.mjs)随 `deno task test:ui` 运行。测试让隔离的 Chromium 页面崩溃，强制终止测试服务，再用新浏览器和不同端口恢复最后写入的版本。

[集成测试](tests/paper_test.ts)用本机测试工人执行两轮 Git 实验，验证重试后旧稿失效，并实际运行 Studio 输入预检。[插件测试](bridge/test_hosts.py)启动两套宿主清单中的服务，在调度端创建研究包并保存项目，在 Studio 端校验并读回。

| 代码 | 职责 |
|---|---|
| [worker/server/paper.ts](worker/server/paper.ts) | 统一入口，复用 Rust/Wasm 复算与 Git 复核机制，按问题安排任务 |
| [bridge/paper.py](bridge/paper.py) | 生成证据索引和写作材料，调用 Studio 模板、措辞检查和 BagIt 工具 |
| [bridge/research_zip.py](bridge/research_zip.py) | 从校验后的研究包读取指定文本文件，为重新核稿和写作提供同一份材料 |
| [bridge/launch.py](bridge/launch.py) | 逐文件校验，准备 Studio 工作目录，按需启动写作 |
| [worker/](worker/) · [studio/](studio/) | 保留上游调度、数学研究、桌面编辑器、写作流水线和宿主适配器 |

两个组件的独立安装说明和发布链接指向各自上游。新项目请从本页的根目录命令开始。源版本和许可见 [NOTICE](NOTICE)。整合层采用 [Apache-2.0](LICENSE)，原有组件保留 [Worker MIT](worker/LICENSE)、[Studio Apache-2.0](studio/LICENSE) 和[第三方声明](studio/THIRD_PARTY_NOTICES.md)。
