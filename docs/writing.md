# 从研究包进入 PaperOrchestra 写作

## 先在本机检查材料

在仓库根目录使用 Deno 2 和 Python 3.11+。以下命令用六组模拟观测生成研究包，调用 Studio 校验 ZIP，再运行写作入口的 `--check-inputs`。这一步无需模型、TeX 或第三方 Python 包。

```bash
deno task paper demo --output study.zip
deno task write --input study.zip --output artifacts/demo
```

看到 `Input checks passed.` 表示材料、模板和输出路径通过检查。打开 `artifacts/demo/` 核对以下内容。

| 文件 | 用途 |
| --- | --- |
| `raw_materials/idea_sparse.md` | 写作实际读取的研究问题、目标期刊、来源与草稿 |
| `raw_materials/experimental_log.md` | 写作实际读取的方案、逐轮结果和环境记录 |
| `manuscript.md`、`manuscript.tex` | 导出时的可编辑稿件快照 |
| `review.json`、`ledger.json`、`evidence.json` | 检查问题、定位来源和实验轮次、复核样本数据 |
| `receipt.json` | 本次导入的模板名、清单摘要和文件校验值 |

**校验范围。** 文件完整性不能证明研究结论或来源可靠。示例数据仅用于演示。导入器只读取约定的 UTF-8 文件，每个文件最多 8 MiB。它不会运行实验记录中的命令或编译包内的 TeX，也不会导入任意附件。

- `--manifest` 接受预览时记下的 64 位十六进制 `manifestSha256`。提供后，清单不符会在写入前中止。
- `--output` 必须是新目录，重复运行时请换名。
- `--venue` 可为缺少期刊信息的旧包指定[内置模板](../studio/paper-orchestra/templates)，缺省为 `cvpr2025`。新包的写作要求已包含模板信息。更换期刊时请在工作台重新导出。
- 包含 `error` 的检查报告仍可导入查看，写作命令会暂停。请在工作台修正并重新检查，再导出新包。

## 需要调用模型时

只要一版写作建议，可以直接使用「论文工作室 → Codex 写作」。如需完整多阶段流水线，请准备 [TeX 环境](../studio/docs/INSTALL.md) 并使用本机 Codex CLI 通过 ChatGPT 登录。以下示例适用于 macOS 和 Linux，使用仓库内的 Python 后端。

```bash
python3 -m venv studio/paper-orchestra/.venv
source studio/paper-orchestra/.venv/bin/activate
python -m pip install --prefer-binary -r studio/paper-orchestra/requirements.txt
```

用 `codex login status` 检查登录，必要时用 `codex login` 选择 ChatGPT。Research Orchestra 会忽略其他提供商、API 密钥和旧项目内的模型绑定。确认可以向 OpenAI 和检索服务提供材料并使用账号额度后，再运行下面的命令。将 `my-study.zip` 换成自己的研究包。

```bash
deno task write --input my-study.zip --output artifacts/paper-01 --run
```

`--run` 重新从 ZIP 导入并检查，调用[写作流水线](../studio/paper-orchestra/paper_writing_cli.py)，关闭自动绘图。写作仅发送文本，会使用 ChatGPT 账号额度。生成的 LaTeX 会交给本机 TeX 工具编译。结果、阶段记录和用量报告位于 `artifacts/paper-01/run/`。

若想先修改已导入的材料，请先激活上述环境，省略 `--run` 执行导入，编辑 `raw_materials/` 中的两个文件，再使用终端打印的 Studio 命令。原始校验值只对应导入时的版本。修改后需重新核对数据与引用。
