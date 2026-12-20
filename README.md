# Research Orchestra

[![Offline checks](https://github.com/FelixJiashengFu/research-orchestra/actions/workflows/integration.yml/badge.svg)](https://github.com/FelixJiashengFu/research-orchestra/actions/workflows/integration.yml)
[![Deno 2](https://img.shields.io/badge/Deno-2-182940)](deno.json)
[![Python](https://img.shields.io/badge/Python-3.11%2B-3356cb)](bridge)
[![License](https://img.shields.io/badge/license-Apache--2.0%20%2B%20MIT-087970)](NOTICE)

**从一份实验记录开始，写稿、核对数字，再把具体问题交给独立复核者。** Research Orchestra 把 [Worker Orchestrator](worker/) 的任务调度和 Git 工作树接到 [PaperOrchestra Studio](studio/) 的科学写作流程。表格、稿件和复核计划使用同一份证据。

[快速体验](#快速体验) · [从表格到论文](#从表格到论文) · [写作与排版](docs/writing.md) · [智能体插件](#智能体插件) · [开发与验证](#开发与验证)

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/paper-dark.png">
  <img src="docs/images/paper.png" alt="论文工作室实拍。左侧编辑模拟质控结果，右侧查看两轮证据和并行复核任务，下面选择 ACS 稿件模板。">
</picture>

*同一份模拟质控数据，左侧编辑结论，右侧按 [R1]、[R2] 查回两组实验，点击 [S1] 定位原文中的来源。*

## 快速体验

准备 Git 2.38+、Deno 2 和 Python 3.11+（命令为 `python3`）。数学研究和桌面 MCP 另外使用 Node.js 24。离线预览无需模型账号、第三方 Python 包或 TeX。

```sh
git clone https://github.com/FelixJiashengFu/research-orchestra.git
cd research-orchestra
deno task studio --open
```

打开 **论文工作室**，载入模拟示例。在正文的结果表里把 `3000` 改成 `300`，按 ⌘ Enter 或 Ctrl Enter。系统将标出有误的行，并把「复算数据与单位」排在汇总前。改回原值再检查，即可下载研究包或保存到 Studio 项目库。启动命令显示的私有链接可以控制派工，请勿分享。

| 想做的事 | 工作台入口 | 拿到的结果 |
|---|---|---|
| 从研究问题开始 | 研究设计 → 预览 → 确认派工 | 开题报告，或含方案、1–3 轮实验和独立复核的记录 |
| 直接使用实验表格 | 数据分析 → 计算配对差值 → 送到论文工作室 | 按样本编号复算的均值、改善值、差值标准差和胜负数 |
| 使用已复核研究 | 运行与稿件 → 选择稿件 → 送到论文工作室 | 绑定运行编号与 Git 提交的正文、来源和轮次 |
| 核稿与返工 | 论文工作室 → 重新检查 → 准备复核 | 按数值、引用、措辞分工的独立 Git 项目。启动复核需要再次确认 |
| 继续编辑 | 论文工作室 → 保存到 Studio | 经确认后把问题、来源、正文、实验记录和模板写入本机项目库，返回项目编号 |
| 进入正式写作 | 导出研究包 → [导入 Studio](docs/writing.md) | Markdown、通用 XeLaTeX 稿、证据和审查记录，以及选定模板的写作输入 |

## 从表格到论文

以下[模拟质控记录](examples/assay.csv)比较两种拟合方法的误差，单位为 mg/L。6 个样本中两种方法各有 1 个样本变差。线性拟合在 QC-03 上变差，加权拟合在 QC-05 上变差。

<details>
<summary>查看同一组模拟数据在分析页的配对图</summary>

![六组模拟质控记录与基线对照。QC-03 是线性拟合误差上升的样本。](docs/images/analysis.png)

</details>

```sh
deno task paper table --input examples/assay.csv --metric 绝对误差 --unit mg/L --direction minimize --venue journal-acs-jctc-jpc-jcim --output study.zip
deno task verify --input study.zip
deno task write --input study.zip --output artifacts/assay
```

检查 `artifacts/assay/manuscript.md`、`ledger.json` 和 `raw_materials/`。最后一步会运行 Studio 原生输入预检。需要模型写作时请先阅读[环境、费用和数据流说明](docs/writing.md)。同名 ZIP 和已有输出目录不会被覆盖。

- **纸面数字可复算。** 采用首列 `caseId`、第二列 `baseline`、其后 1–3 个方案的 CSV 或 TSV。方向选 `minimize` 或 `maximize`，正改善值表示候选更好。配对分析只描述输入样本。
- **复核有边界。** `[S1]` 指向去重后的来源，`[R1]` 指向实验轮次。自动检查覆盖编号、原始七列汇总表、单独成行的 `[R1] improvement=3000 ms` 以及部分中英文措辞。自由文本的科学结论、引文是否支持论点仍需核实。
- **版本变了就重查。** 从运行进入时重读 Git 记录，检查上游尝试与复核结论。修改稿件、数据或模板会改变清单。导出和准备复核前需与预览时的清单一致。外部导入不会继承运行的复核状态。
- **研究包保留证据。** 9 个文件包含逐例观测、来源、实验轮次、模板信息和稿件。Studio 使用 BagIt 校验完整性。包内不收集原始附件、任意本机路径或实验脚本，完整复现实验另用「运行与稿件」中的原始项目归档。

**直接保存项目。** 在论文工作室确认「保存到 Studio」后，通过 Studio 项目列表或 `po_projects` 的 `get` 操作继续编辑。没有安装桌面端时，默认使用 Studio 插件项目库。可通过 `PAPER_ORCHESTRA_DB` 指向同一个本机数据库。系统会复用相同版本，稿件内容有变动时创建新项目，保留已有编辑。命令行可在原预览命令后加 `--save-project --manifest <预览摘要>`，与 `--output` 分开使用。

还可以使用 `deno task paper demo`、`deno task paper venues`、`deno task paper evidence --input evidence.json --draft manuscript.md` 或 `deno task paper run --run-id ID --head SHA`。加 `--json` 获取完整检查结果，加 `--manifest` 固定清单摘要。

## 智能体插件

在 Codex 中使用同一个插件安装调度服务、Studio Python 工具和桌面桥。桌面桥需要另行安装 PaperOrchestra Studio 才能控制桌面应用。独立网页和离线稿件检查可直接从源码运行。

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

默认研究目录为 `~/.research-orchestra`，可用 `DS_WORKERS_HOME` 指定独立目录。Studio 的文献库与提供商配置沿用现有 Studio 设置。可用 `ORCHESTRA_PYTHON` 选择离线适配器的 Python 解释器。写作命令使用当前环境的 `python3`。

预览、核稿、打包与复核项目准备都可离线完成。准备复核时，稿件、证据和检查数据合计上限为 1 MB。工作台复核默认用 Codex 和 50,000 Token 预算，在途调用可能超过预算。只在确认资料可以交给模型服务商后派工。公共检索会发送检索词。分享研究包前请检查个人信息和授权。

## 开发与验证

```sh
deno task check
deno task test
deno task test:worker
deno task test:studio
```

[集成测试](tests/paper_test.ts)用本机测试工人执行两轮 Git 实验，验证重试后旧稿失效，并实际运行 Studio 输入预检。[插件测试](bridge/test_hosts.py)启动两套宿主清单中的服务，在调度端创建研究包并保存项目，在 Studio 端校验并读回。

| 代码 | 职责 |
|---|---|
| [worker/server/paper.ts](worker/server/paper.ts) | 统一入口，复用 Rust/Wasm 复算与 Git 复核机制，按问题安排任务 |
| [bridge/paper.py](bridge/paper.py) | 生成证据索引和写作材料，调用 Studio 模板、措辞检查和 BagIt 工具 |
| [bridge/launch.py](bridge/launch.py) | 逐文件校验，准备 Studio 工作目录，按需启动写作 |
| [worker/](worker/) · [studio/](studio/) | 保留上游调度、数学研究、桌面编辑器、写作流水线和宿主适配器 |

两个组件的独立安装说明和发布链接指向各自上游。新项目请从本页的根目录命令开始。源版本和许可见 [NOTICE](NOTICE)。整合层采用 [Apache-2.0](LICENSE)，原有组件保留 [Worker MIT](worker/LICENSE)、[Studio Apache-2.0](studio/LICENSE) 和[第三方声明](studio/THIRD_PARTY_NOTICES.md)。
