<div align="center">

<a href="docs/brand.md"><img src="worker/server/studio/assets/mark.png" width="116" height="116" alt="The Research Orchestra paper crane"></a>

# Research Orchestra

[简体中文](README.md)　·　**English**

**Trace a reported result back to the individual observations.**

Design a study, compare paired data and check a manuscript in one local workspace.

[![Offline and browser checks](https://github.com/FelixJiashengFu/research-orchestra/actions/workflows/integration.yml/badge.svg)](https://github.com/FelixJiashengFu/research-orchestra/actions/workflows/integration.yml)
[![Plugin 0.7.0](https://img.shields.io/badge/plugin-0.7.0-0069da)](.codex-plugin/plugin.json)
[![License](https://img.shields.io/badge/license-Apache--2.0%20%2B%20MIT-00837b)](NOTICE)

**[Run on Windows from source](docs/windows.md#english)** · **[Download v0.6.0 for Apple Silicon](https://github.com/FelixJiashengFu/research-orchestra/releases/download/v0.6.0/Research-Orchestra-0.6.0-macOS-arm64.dmg)** · [ZIP and checksums](https://github.com/FelixJiashengFu/research-orchestra/releases/tag/v0.6.0) · [Mac guide](docs/macOS.en.md)

[Start locally](#start-locally) · [Statistics](docs/statistics.md#english) · [Inspect a sample](#inspect-a-sample) · [Reopen a study](#reopen-a-study) · [Agent plugins](#agent-plugins) · [Release notes](CHANGELOG.md)

<img src="docs/images/home-en.png" width="1080" alt="Research Orchestra in English, showing paired task times, study planning, analysis, mathematics and writing tools.">

</div>

## New in v0.7.0: ready for reviewers

A mean error that falls by 0.1 mg/L invites follow-up questions. How wide is the interval? How many methods were compared? Does the result survive without one sample? Do the cited papers exist? This release answers them locally before a reviewer asks.

Open **QC error → Analyze**. Each fit has p < 0.05 when tested alone. They share one baseline, so the Holm-adjusted p value is 0.0598 for both and the workbench reports an inconclusive result.

<p align="center"><img width="760" src="docs/images/inference-en.webp" alt="95% confidence intervals and Holm-adjusted p values for two fits, with a note that removing QC-03 changes the conclusion"></p>

- **Is the difference reliable?** Paired t intervals, p values and dz, with Holm adjustment across methods. Exact Wilcoxon and sign tests are shown for comparison. [Methods and validation](docs/statistics.md#english)
- **Does one sample carry the result?** The whole analysis is repeated without each sample. Here, removing QC-03 gives an adjusted p of 0.00359 and changes the conclusion. Jump to the original row to check it.
- **Are there enough samples?** Enter the smallest improvement that matters to see how many pairs give 80% or 90% power.
- **Are the numbers in the text right?** Paper studio recomputes t, p and 95% CI values in ordinary sentences and [points to the wrong line](docs/images/stats-check.webp). It also warns when the text says "significant" but the adjusted test is inconclusive.
- **Is the figure ready to submit?** **Figure** exports an [85 or 178 mm wide plot](docs/images/figure.webp) as SVG or 600 dpi PNG with a caption. The exported LaTeX draft contains the same vector figure.
- **Are the references real?** **Check references** asks Crossref, DataCite and doi.org whether each DOI exists, whether its title matches and whether it was [retracted or corrected](docs/images/citations.webp). Export `.bib` or copy GB/T 7714 entries. Only DOIs are sent. From the command line, use `deno task paper cite --input manuscript.md --allow-network`.

### Also available since v0.6.0

Try **QC error → Analyze → Compare & CSV → Mixed results**. For QC-03 the linear fit increases error by 0.05 mg/L, while the weighted fit reduces it by 0.02 mg/L. Select the ID to jump to the original input. CSV exports include every page of the selected set, one row per sample and method. Filtering leaves the full analysis intact.

- In **Study design**, paste one DOI or HTTPS URL per line with an optional second title column. Check duplicates and formatting locally. Use **Check references** to look them up. **Check & export** previews a Markdown plan without attachment bodies or source notes. Review questions and URLs before sharing.
- In **Paper studio**, press ⌘F or Ctrl+F. Use Enter and Shift+Enter to move between matches. Preview one replacement or all, then undo or recheck. **Outline** searches Markdown headings.
- In **Runs & drafts**, filter stages by status, find review notes and identify expired inputs. The downloaded troubleshooting summary is limited to stage numbers, states, attempts and review verdicts.
- Press `?` outside text fields for shortcuts. Mac remembers your light, dark or system appearance.

[Reference import](docs/images/bulk.png) · [Study checks](docs/images/plan.png) · [Method comparison](docs/images/comparison.png) · [Writing tools](docs/images/write-tools.png) · [Simulated run](docs/images/run-guide.png)

## Autosave and recovery

1. Edit a quick question, study design, table, paper or a new math problem. Saves start after 600 ms of inactivity or about every 3.5 seconds during continuous typing. The timestamp appears after the local write succeeds.
2. After an interruption, choose **Review and restore** on Overview or **Autosave & recovery** in the sidebar. Search by name or type and select a title to preview it. Restoring inputs does not start workers or reuse review results.
3. If a write fails, keep the window open. Check the message, free space if needed and select **Retry saving**. You can download a paper's Markdown from the preview even if the original run is unavailable.

<p align="center"><img width="540" src="docs/images/recovery-en.png" alt="Local recovery with search, timestamps and separate restore and delete actions"></p>

Autosave is on by default. Plain-text copies under `~/.research-orchestra/recovery/` can include full attachments, tables and paper evidence. If set, `DS_WORKERS_HOME` replaces the parent directory. Each window updates its own copy. Editing a restored document starts a new copy. Up to 30 recovery copies of 8 MiB each are separate from manual drafts. At capacity, existing copies can still be updated.

Turn autosave off in the recovery panel. Existing copies remain until you delete them. A crash can lose edits after the most recent successful save. Keep important versions as manual drafts or exported study archives.

## Walkthrough and manual drafts

Choose **Try a walkthrough** on the overview. Mean error fell, but which sample got worse? Select it and check its original readings in a short sample draft. The exercise uses simulated data and requires no account or model.

<p align="center">
  <img width="46%" src="docs/images/walk-en.png" alt="Find the one pair with higher error">
  <img width="49%" src="docs/images/drafts-en.png" alt="Search local copies of designs, tables and manuscripts">
</p>

- **Pause and resume.** Select **Save draft** in Study design, Data analysis or Paper studio. Open the latest copy from Overview or search **Local drafts** by name or type. Manuscript text is also available as a separate Markdown download.
- **Fix a table.** Click a preview cell to select the original value. Check the proposed header before applying it. Undo is available for the last header change.
- **Review a long draft.** Use F8 and Shift F8 to move through findings. Inspect a correction before applying it. Check the evidence before exporting.

Each manual save creates a separate plain-text copy under `~/.research-orchestra/drafts/` by default. The limit is 30 copies and 8 MiB per copy. Save again to keep another named version. Design drafts include full attachments. Papers from reviewed runs need the original run for rechecking. Copies never restore permission to start a model. Export a study ZIP for long-term use.

**Switch languages in place.** Click **EN** at the bottom of the sidebar or in the mobile header. Select **中文** to switch back. The Mac menus and worker panel follow your choice. The language setting leaves existing questions, measurements, manuscripts and source records untouched.

## Start locally

On an Apple Silicon Mac running macOS 13.5 or later, [install the app](docs/macOS.en.md). It bundles Codex CLI, Deno, Python and Node.js. The app is ad hoc signed and has not been notarized by Apple. Git 2.38+ is required for local study repositories and independent review.

To run from source, install Git, Deno 2 and Python 3.11+. On Windows, double-click `Research-Orchestra.cmd` after cloning. See the [Windows guide](docs/windows.md#english). Mathematics and the desktop MCP bridge also use Node.js 24.

```sh
git clone https://github.com/FelixJiashengFu/research-orchestra.git
cd research-orchestra
deno task studio --open
```

Keep the private workbench URL to yourself. You can analyze tables, check drafts and export archives offline without a model account or TeX.

| Goal | Where to start | Result |
| --- | --- | --- |
| Plan a study | Study design → select a stage | Inspect its dependencies, task instructions, file scope and sandbox before creating a local project. |
| Check measurements | Data analysis → import CSV or TSV | Compare up to three methods across 1,000 pairs. Search and sort by sample ID or filter by outcome. |
| Follow a study | Runs & drafts → filter by status | Inspect stages, retries, review notes and the recorded Git revision. |
| Check a proof | Mathematics → new project | Choose a research mode. A new session has no model turns until you grant a budget. |
| Prepare a paper | Paper studio → preview | Inspect a round, insert a sample, audit a claim and export the draft with its evidence. |
| Request revisions | Codex writing or Prepare review | Review suggested text before accepting it. Dispatching a review requires separate confirmation. |

## Inspect a sample

Select **QC error → Analyze** on the overview. The [six simulated observations](examples/assay.csv) compare linear and weighted fits. With the weighted fit, five samples improve. Select **Worse** to find the exception, **QC-05**. The absolute error rises from 0.58 to 0.62 mg/L. Since lower is better, this pair has a gain of −0.04 mg/L.

[View the analysis](docs/images/analysis-en.webp) · [View the mobile layout](docs/images/mobile-en.png)

1. Choose **Send to paper studio → Preview**. Select `[R2]` to open the original pairs.
2. Select **QC-05 → Insert sample**. The editor inserts a standalone record.
3. Change `0.62` to `0.26`, then press `⌘ Enter` or `Ctrl Enter`. Select **Compare & fix** to inspect the difference. Applying the fix replaces that line and checks the draft again. You can undo the last replacement.

```text
[R2] case="QC-05" baseline=0.58 candidate=0.62 mg/L
```

![Inspecting QC-05 in the weighted-fit round](docs/images/case-details-en.png)

The filters affect the view only. Statistics and exports include all pairs. The report uses sample standard deviation of paired differences. Confidence intervals and tests describe the supplied pairs. They do not replace an independent replication.

![An English draft with its two measurement rounds, review plan and evidence index](docs/images/paper-en.webp)

Checks cover source and round markers, the original seven-column summary rows, standalone sample records, lines such as `[R1] improvement=3000 ms`, and t, p and 95% CI values in ordinary sentences. Free-form scientific claims, citation relevance and experimental reproducibility still require independent review.

## Reopen a study

Choose **Open study ZIP** in Paper studio or Runs & drafts. The workbench verifies the nine-file archive, recomputes raw observations and checks them against the saved ledger. A separately retained manifest SHA-256 can identify the intended version. The editor accepts workbench archives from v0.3.0 through v0.7.0 up to 8 MiB.

Imported evidence gets a fresh audit. It does not inherit local review approval. An invalid file leaves your open draft intact. A valid checksum confirms integrity only. Verify the authorship and evidence independently.

```sh
deno task paper demo --language en --output first.zip
deno task paper reopen --input first.zip --json
deno task paper reopen --input first.zip --venue journal-rsc-pccp --output revision.zip
deno task verify --input revision.zip
deno task write --input revision.zip --output artifacts/revision
```

The last command prepares a new writing directory and runs Studio input checks without calling a model. `--source-manifest` checks the original archive. `--manifest` pins the new preview. A change of provenance, venue or manuscript can change the digest. Existing output files and directories are preserved.

For your own table, start with `caseId,baseline` and one to three distinct method names. Specify the unit and direction. Use `minimize` for lower-is-better metrics and `maximize` for higher-is-better metrics. `--language en` applies to generated text. User-supplied text and original column names keep their language.

## Agent plugins

```sh
codex plugin marketplace add FelixJiashengFu/research-orchestra
codex plugin add research-orchestra@research-orchestra
```

In a new conversation, ask “Use Research Orchestra to preview the simulated paper in English. Show the checks and review plan without starting workers.” The minimal `orchestra` → `paper` request is `{"action":"preview","source":"demo","language":"en"}`. Expect six pairs, five improvements, one loss and a mean gain of 3,000 ms.

Claude Code clients with marketplace installation support can use the [plugin manifest](.claude-plugin/marketplace.json).

```text
/plugin install research-orchestra --marketplace FelixJiashengFu/research-orchestra
```

Model work uses Codex signed in with ChatGPT. The integrated entry points stop on sign-in or quota failures without switching to an API key. Sending material to OpenAI uses your account allowance. Public source searches send the selected keywords. Reference checks send only DOIs. Both start only when you press the button. Confirm you have permission to share the material before starting. A token budget limits new tasks. Calls already in progress can exceed it.

Local study data defaults to `~/.research-orchestra`. Set `DS_WORKERS_HOME` for a separate workspace. Saving to Studio needs confirmation and can use `PAPER_ORCHESTRA_DB` to share a local database. An unchanged project is reused. New edits create a separate project.

## Development

```sh
deno task check
deno task test
deno task test:worker
deno task test:studio
```

The [browser suite](tests/ui-smoke.mjs) runs against an isolated local server with model dispatch blocked. Install Playwright and Chromium to run `deno task test:ui`. With axe-core available, set `RO_A11Y=1` to include automated accessibility checks. The [crash test](tests/recovery-crash.mjs) terminates the isolated renderer and local service, then restores the latest saved version in a new browser on a different port. The [CI workflow](.github/workflows/integration.yml) records exact tool versions.

[Worker Orchestrator](worker/) handles scheduling and recomputation. [PaperOrchestra Studio](studio/) supplies manuscript tools, templates and evidence checks. See [NOTICE](NOTICE) for upstream projects and licensing.
