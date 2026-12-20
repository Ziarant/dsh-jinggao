# Clean copy · dsh-jinggao

**Keep the process in the workspace; ship only the finished document.**

DeepSeek Harness plugin · v0.1.0 · DSH `^0.3.0-rc.2` · Node ≥ 20 · MIT · No runtime dependencies, network calls, or extra model calls.
GitHub: [Ziarant/dsh-jinggao](https://github.com/Ziarant/dsh-jinggao)

Clean copy puts a switch at the left of the composer tool row. When on, Markdown, Word, Excel, PowerPoint, HTML, and PDF outputs are treated as **external-ready final copy**: process talk, instructions for editing this file, AI disclaimers, draft labels, and generator metadata are removed automatically. Unfinished placeholders, comments, tracked changes, speaker notes, hidden worksheets, and residue in PDFs block `present` with an actionable report.

This is not an AI-detector evader and does not guarantee approval by any organization. It prevents a process draft from being delivered as a finished document.

## What makes it different

Public search on 2026-12-20 found `dsh-finalize` as the closest plugin (Office tool fingerprints, metadata, comments/revisions, punctuation; read-only PDF inspection). It does not clean visible Markdown/HTML prose, conversational hand-off talk, or file-operation instructions, and it mainly reports rather than blocking delivery. Clean copy adds a six-format switch, prompt-level prevention, automatic post-write cleanup, and a hard `present` gate for unfinished content. It also blocks instead of silently deleting placeholders, comments, notes, and hidden sheets.

## Formats

| Format | Automatic cleanup | Blocking / review |
| --- | --- | --- |
| Markdown `.md/.markdown` | Process sentences, file-operation notes, AI disclaimers, draft labels, YAML generator fields, internal comments, hollow process sections | Placeholders / TODOs / fill-in prompts |
| HTML `.html/.htm` | Visible prose, whole residue blocks, hollow headings, internal comments, generator meta | Placeholders; runtime/script output is out of scope |
| Word `.docx` | Cross-run sentence removal with formatting kept; author/app/custom metadata; template thumbnail | Placeholders, comments, tracked changes (blockers); hidden text (warning) |
| PowerPoint `.pptx` | Slide and chart text; metadata | Placeholders, speaker notes, comments (blockers); hidden slides (warning) |
| Excel `.xlsx` | sharedStrings and inline strings; metadata | Placeholders, comments, hidden worksheets (blockers); external-link cache (warning) |
| PDF `.pdf` | Read-only text-layer + Info metadata audit | Residue or AI metadata blocks; scanned/encrypted/unreadable PDFs are reported as **unverified**, never as passed |

Legacy `.doc/.xls/.ppt`, ODF, RTF, encrypted/ZIP64 OOXML are not supported. Real facts, data sources, risk/compliance warnings, and product instructions (when the product—not this file—is the subject) are preserved.

## Install

Local directory (current workspace):

```powershell
dsh plugin --profile desktop add "D:\Harness\music\plugins\dsh-jinggao"
```

Or use the DSH plugin manager with the absolute directory path. After installation, open a new session or refresh the GUI. From npm (once published): `dsh plugin --profile desktop add dsh-jinggao`.

Click **Clean copy / 净稿** in the composer tool row to turn it on (off by default, persisted across sessions). Use the adjacent `▾` button to toggle the strict gate, restore the last cleanup, and inspect removed/blocked items. The scan button follows the master switch: when on, **Scan and clean recent documents** cleans and rewrites up to 30 recent documents in the current working directory (backing up first); when off, the same button becomes **Read-only check of recent documents** and changes nothing.

## Agent tools

- `jinggao_finalize({ paths, mode?: "fix" | "check" })` — clean files/directories or inspect read-only; returns per-file status, blockers and removals.
- `jinggao_status()` — switch state, strict gate, recent summaries.
- `jinggao_restore({ path? })` — restore a file from Clean copy's own backup. With no path, restores the current session's latest cleanup (or the global latest without a session). A "Restored · needs recheck" report is added so the old result is not shown as current.

Files change status as `pass`, `cleaned`, `needs_review`, `needs_clean`, `unverified`, or `skipped`; `needs_review` blocks `present`.

## Data and rollback

Everything is local. State lives in `$DSH_HOME/dsh-jinggao/state.json`; pre-rewrite originals live in `$DSH_HOME/dsh-jinggao/backups/` (not in the workspace). The panel's **Restore last cleanup: filename** button names the file, shows the path and backup time in its tooltip, requires two clicks, and only restores a backup from the current session; `jinggao_restore` does the same. After restoring, the report changes to **Restored from backup / Restored · needs recheck**. Turning the switch off stops all three layers; existing cleaned files stay as they are until restored. The review panel is keyboard-trapped, focuses its close button when opened, returns focus to the trigger after Escape/close, announces updates through `aria-live`, and respects reduced-motion preferences.

## Test

```powershell
npm run check
npm test
```

Ten engine tests cover Markdown, HTML, DOCX, PPTX, XLSX (inline and shared strings), PDF, metadata, backups, batches, placeholder classification, and directory collection. One host-wiring integration test covers the switch, prompt section, post-write cleanup, `present` gate, check tool, audit route, restore, and off state (eleven tests total). See [docs/VERIFICATION.md](docs/VERIFICATION.md) for the live verification log and known gaps.

## Limitations

- Rule-based cleanup is conservative; unusual paraphrases may slip through. It does not humanize prose, invent facts, or replace factual, legal, compliance, or professional review.
- Placeholders and review artifacts are blockers, not silently deleted, so a gap never gets hidden.
- PDFs are never rewritten. Text extraction is best-effort; scanned/encrypted PDFs or fonts without `ToUnicode` are marked unverified.
- Comments/tracked changes/notes are not auto-removed; nested Word text boxes are only cleaned on the innermost paragraph; masters/layouts and formula/chart caches are out of scope.
- Automatic hooks cover local workspace tools. Remote execution hosts and third-party private upload channels may bypass post-write cleanup, though `present` still rechecks local paths.
- Not an authorship detector or anti-detection tool. No guarantee of passing any external review.

## Publish

The npm name `dsh-jinggao` was available on 2026-12-20, but this machine has no npm login and nothing has been published publicly. See [docs/PUBLISHING.md](docs/PUBLISHING.md) for npm, dsh.so, and other community indexes.

## License

[MIT](LICENSE).
