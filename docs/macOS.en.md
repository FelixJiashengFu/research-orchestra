# Research Orchestra 0.6.0 for macOS

[中文](macOS.md) · [English home](../README.en.md) · [Download DMG](https://github.com/FelixJiashengFu/research-orchestra/releases/download/v0.6.0/Research-Orchestra-0.6.0-macOS-arm64.dmg) · [ZIP alternative](https://github.com/FelixJiashengFu/research-orchestra/releases/download/v0.6.0/Research-Orchestra-0.6.0-macOS-arm64.zip) · [SHA-256](https://github.com/FelixJiashengFu/research-orchestra/releases/download/v0.6.0/SHA256SUMS.txt)

> This page covers the published 0.6.0 app. Statistical inference, publication figures and reference checks in 0.7.0 currently require [running from source](../README.en.md#start-locally).

Requires Apple Silicon and macOS 13.5 or later. The app is signed locally with an ad hoc signature. It has no Developer ID signature or Apple notarization. macOS may block downloaded copies. Verify the source and digest first and keep system protections enabled.

## Install or upgrade

1. If you have an earlier draft open, export the study ZIP first. Quit the earlier version after saving your work.
2. Open the DMG and drag Research Orchestra to Applications. For the ZIP, extract and move the entire app.
3. Launch the workbench and choose **EN** in the sidebar. This preference applies to both windows and the native menus after restart. System dialogs follow macOS settings.
4. Press **⌘O** to reopen an earlier study ZIP. Enter the original manifest SHA-256 if you kept it separately. The new copy has a fresh audit of the imported data.

The installer digest in `SHA256SUMS.txt` and the manifest hash of a study are different. Use the following command in the folder with the downloaded DMG and the checksum list.

```sh
grep '\.dmg$' SHA256SUMS.txt | shasum -a 256 -c -
```

## Autosave and recovery

Use **File → Autosave & Recovery** to preview a local copy before restoring it. Autosave is on by default for quick questions, designs, tables, manuscripts and new math problems. It stores plain text including attachments under `~/.research-orchestra/recovery/` by default. Up to 30 copies of 8 MiB each are separate from manual drafts. Turn autosave off before entering sensitive material. Existing copies remain until deleted.

When quitting normally, the app attempts to finish pending writes. If it cannot confirm a save, cancel quitting and keep a manual copy. A crash can lose edits after the last successful write.

## Pick up where you left off

Select **Try a walkthrough** to practice finding an exception in a simulated dataset. Choose QC-05, check the two readings and open the sample draft. The workbench asks before replacing edited text.

In Study design, Data analysis or Paper studio, choose **File → Save Local Draft…** and check what the copy will contain. Each save creates a separate plain-text copy. Save again after editing. Reopen the latest copy from Overview or use **Local Drafts** to search, download manuscript text or permanently delete a copy.

The default folder is `~/.research-orchestra/drafts/`. Keep up to 30 copies of up to 8 MiB each. Design drafts include full attachments. Papers may include imported data. Retain the original run if your paper depends on one. Reopening checks the inputs again without starting a model. To reverify an original ZIP, reopen that file separately.

## Shortcuts

| Keys | Action |
| --- | --- |
| ⌥⌘R | Autosave & Recovery |
| ⌘F / ⌘G / ⇧⌘G | Find and replace in a manuscript / next / previous match |
| ? | Show shortcuts outside text fields |
| ⌘1–6 | Overview, Study design, Data analysis, Mathematics, Runs & drafts and Paper studio |
| ⌘7 | Open the worker panel |
| ⌘K | Find a page or command |
| ⌥⌘S / ⇧⌘O | Save a local draft / open Local Drafts |
| F8 / ⇧F8 | Next / previous finding. Some keyboards also require Fn. |
| ⌘O | Open a study ZIP |
| ⌘S / ⇧⌘S | Save Markdown / export a checked study archive |
| ⌘Enter | Recompute data or check the draft in the active editor |

Close the window to keep the session alive. Select the Dock icon to reopen it. Quitting stops the local service and the work it started. Save your draft before quitting.

## Sign-in and data

Offline previews, data analysis and archive checks require no model account. The app bundles the Codex CLI, Deno, Node.js and Python. Creating Git-backed experiments or independent review projects also needs local Git 2.38+.

Choose **Research Orchestra → Sign in with ChatGPT…** if needed. The app shares sign-in with your local Codex CLI. Continuing can replace an existing account or API sign-in. Login status cannot show your remaining allowance. The integrated app has no API fallback. Never share the private workbench URL.

Codex writing sends the topic, draft, template requirements, source titles and summaries to OpenAI after confirmation. Any measurements pasted into the draft are included. The local editor exports Markdown and generic XeLaTeX. The full writing pipeline runs separately from source and requires additional dependencies.

## Build from source

Check out the release tag on an Apple Silicon Mac with Apple Command Line Tools, Python 3.11+ and Git. The [builder](../desktop/scripts/build_macos.py) checks the pinned runtime downloads and copies only tracked files on its allowlist. Use a fresh staging and output directory for each build.

```sh
python3 desktop/scripts/build_macos.py --smoke-test
cd artifacts/dist
shasum -a 256 -c SHA256SUMS.txt
```

The smoke test starts a private temporary workspace without calling a model. It checks the menus, language synchronization, evidence view, exported ZIP, verified reimport and worker panel. WebKit can log `sandbox_extension_issue_file failed` during an in-memory ZIP download. Look for the final `PASS` and check the installer hashes.
