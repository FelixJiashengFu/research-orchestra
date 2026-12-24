# Research Orchestra

[中文使用指南](README.md) · [English guide](README.en.md)

## 0.7.0 · 2026-12-23

### 经得起审稿人追问

- 数据分析给出配对 t 检验的 95% 置信区间、p 值与 dz。多个方案作 Holm 校正，附精确 Wilcoxon 和符号检验、逐例剔除的影响分析，以及样本量估算。
- 核稿时重算正文里的 t、自由度、p 和 95% 置信区间，指出不符的行并可对照修正。结论尚无定论却写「显著」时给出提醒。
- 导出投稿用配对图，单栏 85 mm 或双栏 178 mm，支持 SVG、600 dpi PNG 和灰度。研究包的 LaTeX 稿加入同一张矢量图。
- 核实引用。向 Crossref、DataCite 和 doi.org 查询 DOI 是否存在、题名是否一致、有无撤稿或更正，可导出 .bib 或复制 GB/T 7714。命令行增加 `deno task paper cite`，MCP 的 `sources` 增加 `verify`。
- Windows 可双击 `Research-Orchestra.cmd` 在独立窗口使用，关闭窗口即退出。`deno task shortcut` 添加开始菜单图标。CI 增加 Windows 任务。
- 修复 Windows 上的插件启动、Microsoft Store 的 Python 占位程序、缺少 `PATHEXT` 时找不到 Node.js 与 Git、中文 LaTeX 稿缺字体无法编译等问题。
- 研究包仍为 9 个文件。旧版研究包照常打开，统计结果在打开时重新计算。

### Ready for reviewers

- Paired t intervals, p values and dz, Holm adjustment across methods, exact Wilcoxon and sign tests, leave-one-out influence and sample-size estimates.
- Recompute t, df, p and 95% CI values written in ordinary sentences. Warn when the text claims significance but the adjusted test is inconclusive.
- Export an 85 or 178 mm paired figure as SVG or 600 dpi PNG, in color or grayscale. The LaTeX draft contains the same vector figure.
- Check references against Crossref, DataCite and doi.org for missing DOIs, different titles, retractions and corrections. Export BibTeX or GB/T 7714. Also available as `deno task paper cite` and `verify` in the MCP `sources` tool.
- Run on Windows in a separate app window with `Research-Orchestra.cmd`. Add a Start menu entry with `deno task shortcut`. CI now covers Windows.
- Fix plugin startup on Windows, the Microsoft Store Python placeholder, hosts that omit `PATHEXT`, and Chinese LaTeX drafts that failed without the Fandol fonts.

The macOS download remains at v0.6.0. Mac users can run this version from source.

## 0.6.0 · 2026-12-21

- 研究设计支持本机批量检查 DOI 和 HTTPS 链接、去重、预览附件、撤销移除和导出 Markdown 计划。
- 按样本对照多种方案，定位退步最大的观测，导出全部或筛选结果的逐例 CSV。
- 论文工作室支持查找、逐处或全部替换、预览与撤销，以及 Markdown 标题大纲。
- 运行页增加阶段环图、问题定位、复核意见和排障摘要。Mac 版记住外观，增加 ⌥⌘R 恢复快捷键。
- Check reference lists and export study plans, compare methods per sample, download CSVs, search and replace manuscript text, navigate headings and inspect outstanding stages.

- 自动保存快速开题、研究设计、表格、论文和未创建的数学课题。异常退出后可按名称预览并恢复，手动草稿保持独立。
- 恢复面板可关闭自动保存、删除单份副本或重试失败写入。Mac 确认退出后尝试写入待保存内容，失败或超时时可以取消退出。
- 各窗口使用独立副本。保存采用临时文件、同步写入和原子替换。加入连续输入、写入失败、并发、停用、浏览器崩溃和服务重启测试。
- Autosave edits in five forms. Search, preview, restore or remove local copies independently of manual drafts. Mac users can cancel quitting if a final save cannot be confirmed.
- Exercise concurrent edits, write failures and crash recovery in an isolated browser and local service.

## 0.5.0 · 2026-12-21

### 新手练习、本机草稿与逐条核稿

- 用六组模拟质控读数练习找反例，生成带有样本记录的短稿，并在本机核对。
- 研究设计、表格和论文可分别手动保存、查找、重开和删除。保留未完成输入，打开时重新生成预览，不恢复模型授权。
- 导入或粘贴表格后可预览原值、定位错误单元格、补充或更正表头并撤销。调整示例的单位或方向时保留模拟数据提示。
- 在编辑器旁查看核稿意见，按 F8 或 Shift F8 定位长文中的问题，预览改动或导出检查后的稿件。
- Mac 文件菜单增加 ⌥⌘S 存草稿、⇧⌘O 查找草稿。导入 ZIP 的草稿保留原清单摘要，并明确标为历史记录。

### Guided exercise, local drafts and finding navigation

- Practice with six paired samples and check the exception in a short manuscript.
- Save independent local input copies and reopen them with fresh checks. No model permissions are restored.
- Preview spreadsheet cells, locate errors and undo a header change. Keep sample labels when measurement settings change.
- Navigate findings with F8 and Shift F8. Use ⌥⌘S and ⇧⌘O on Mac to save and find local drafts.

[macOS downloads and checksums](https://github.com/FelixJiashengFu/research-orchestra/releases/tag/v0.5.0)

## 0.4.0 · 2026-12-20

### 双语工作台与研究包续写

- 在工作台、工人面板和原生 Mac 菜单之间同步中文或英文。语言偏好不包含任何研究资料。
- 从论文预览点开实验轮次，按编号、改善方向和排序查找样本。每轮最多 1,000 对，统计和导出始终保留全量数据。
- 支持核对带样本编号、基线值、方案值和单位的单行记录。检查结果可定位原文、比对差异、逐行修正和撤销。
- 打开 v0.3.0 或 v0.4.0 的研究 ZIP，校验 9 个文件，再用原始观测复算并核对旧索引。导入件保留正文和模板，重新检查证据。
- 支持按模板名或编号搜索，点击研究路线查看任务原文，按运行状态筛选进度。派工页面显示一次性确认的有效期。
- 修复表格尾部的空字段、非零数值下溢、未登录时的派工状态、工人面板缩放溢出及后台任务的数据库连接释放问题。

### Bilingual workbench and study archives

- Switch the workbench, worker panel and Mac menus between Chinese and English without changing the open draft or data.
- Inspect each sample behind a round, compare a suggested correction with the original line and undo the replacement. View filters leave the evidence intact.
- Reopen verified v0.3.0 and v0.4.0 study ZIPs in the app or with `deno task paper reopen`. Imported drafts receive a fresh audit, with no inherited approval.
- Search templates and runs, inspect task dependencies and see the dispatch deadline before starting work.
- Reject empty trailing TSV cells, numeric underflow and ambiguous integer inputs. Release SQLite handles when local jobs finish, including stale attempts.

### Compatibility

[Apple Silicon DMG](https://github.com/FelixJiashengFu/research-orchestra/releases/download/v0.4.0/Research-Orchestra-0.4.0-macOS-arm64.dmg) · [Release files](https://github.com/FelixJiashengFu/research-orchestra/releases/tag/v0.4.0)

The Mac app requires macOS 13.5 or later. It is ad hoc signed and has not been notarized by Apple. Offline work remains independent of model login. Model tasks continue to use Codex with ChatGPT authentication.

## 0.3.0 · 2026-12-20

[首个独立 Mac 版与 ChatGPT 登录支持 · First standalone Mac app and ChatGPT sign-in](https://github.com/FelixJiashengFu/research-orchestra/releases/tag/v0.3.0)
