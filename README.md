# OCR Benchmark Pipeline

FastAPI + SQLite application for building an OCR benchmark dataset from document page images.

## Goal

Prepare high-quality, reviewer-validated OCR data with this workflow:

1. Discover images in `input/` and index them.
2. Detect document layouts (DocLayNet YOLO model).
3. Review and fix layouts manually.
4. Extract OCR content from reviewed layouts (Gemini).
5. Review and fix extracted OCR content manually.

Optionally run non-blocking OCR verification after review. It compares each reviewed Markdown region with outputs from other configured Gemini models, without changing page status or blocking export.

## Current Product Surface

- Dashboard (`/`):
  - Pipeline actions with live counters: `Scan(total) -> Review layouts(done/total) -> Review OCR(done/total) -> QA checks -> Export`.
  - `Verify OCR` in the upper-right utility actions opens the optional verification workspace; verification remains outside pipeline progression.
  - `Batch OCR` action to queue/stop global OCR extraction for all eligible pages (`layout_reviewed`/`ocr_failed`) that still have missing layout outputs.
  - `Benchmark` action opens dedicated benchmark page.
  - Live backend activity panel (SSE stream).
  - Duplicate-file warnings.
  - Sortable + paginated indexed-images table (default: `Added time` newest first).
  - Pagination controls with page size `25/50/100`.
  - Per-row actions: open Layout/OCR/QA review and remove an image (with confirmation).
- Layout benchmark (`/static/layout_benchmark.html`):
  - Start/stop benchmark run.
  - `Recalculate score` action to recompute scores from stored benchmark predictions without rerunning detection.
  - Leaderboard + explorer matrix views with current running params highlight and best-so-far config.
  - Hard-case subset reporting per config (`hard_case_score`, page count).
- Layout review (`/static/layouts.html?page_id=<id>`):
  - Editable class, reading order, bbox.
  - Drag-and-drop reading order.
  - Per-page reading-order mode selector: `Auto`, `Single`, `Multi-column`, `Two-page`.
  - `Reorder` action recomputes reading order from the selected mode.
  - Bbox editing from table and by canvas handles.
  - The image viewport stays in place while regions are created or review data is refreshed.
  - Overlapping bbox borders are highlighted with striped warning segments.
  - Quick source magnifier (`M`, hold `Alt`, or toolbar button) with layout overlays.
  - Caption binding mode from caption bbox (`Bind`), with visible arrows to table/picture/formula targets and explicit unbind controls.
  - `Detect` modal with model params, top-3 benchmark suggestions for `model+imgsz`, and in-flight busy state.
- OCR review (`/static/ocr_review.html?page_id=<id>`):
  - Source + reconstructed preview panels with synchronized scrolling.
  - Review modes: `Two panels` and `Line by line` (slot-style line approval rail).
  - In line-by-line review, press `Space` to approve the current line and advance, or `Shift+Space` to unapprove; these shortcuts are inactive while typing in an editor.
  - Draft editing and per-layout restore.
  - Quick source magnifier (`M`, hold `Alt`, or toolbar button) with OCR bbox overlays.
  - `Detect` modal with layout selection, model picker, and generation params.
  - OCR extraction is retried per bbox and then marked failed if still unsuccessful; failed bboxes stay editable and can be re-detected per-layout.
  - Manually entered text immediately resolves a failed bbox in the local draft and appears in the reconstructed preview; it is persisted when OCR review is confirmed.
  - Marking OCR reviewed requires resolving failed/missing required bboxes (re-detect or manual text entry).
  - All pipeline steps are manual by reviewer action.
- QA review (`/static/qa_review.html?page_id=<id>&phase=<bbox|class|order|ocr>`):
  - Dedicated 4-phase verification flow: bbox boundaries, class labels, reading order, OCR text.
  - In-place editing through embedded existing review pages (layout/OCR editors).
  - Per-phase QA status is stored independently per page (`pending`/`reviewed`).
  - QA statuses are non-invasive: editing bbox/class/order/OCR does not auto-reset other QA phases.
  - Quick navigation: previous/next page and next pending page for active phase.
- OCR verification (`/static/ocr_verification.html`):
  - Start, stop, and manually resume a dedicated background verification run.
  - Verifies OCR-reviewed Markdown regions only; tables, formulas, and pictures are skipped.
  - Uses the reviewed text as baseline and selects other models while always excluding the region's original `model_name`.
  - Groups identical variants by supporting model, shows inline differences and the original crop, and distinguishes full, reduced, and source-only evidence.
  - Lets the reviewer explicitly keep current text or apply/edit a model variant; verification never changes pipeline or QA status.
  - Reuses completed model outputs for recalculation; bbox, class, orientation, or prompt-version changes require fresh verification extraction.
  - Uses server-filtered pages of 25 compact findings; comparison variants and editor controls load only when a finding is opened.
  - Refreshes progress and the current findings page about every 2.5 seconds during a run. The progress bar counts successful and unavailable model checks as finished, and the toolbar shows preparation, the current model and region, or a wait for availability.
  - Keeps existing disagreements in `Needs attention` while more models check the same crop. Open comparisons receive new evidence and preserve draft edits. Keep and Apply become available when the crop's pending checks finish or the run is stopped.
  - Serves bounded region thumbnails with fingerprinted disk/HTTP caching instead of loading full source pages into every finding.
  - Prepares verification tasks in bulk on a background thread; manual finding recalculation is also non-blocking.

## Configuration

Defaults are loaded from `config.yaml` (or `APP_CONFIG_PATH`).

```yaml
source_dir: input
db_path: data/ocr_dataset.db
result_dir: result
allowed_image_extensions:
  - .jpg
  - .jpeg
  - .png
  - .tif
  - .tiff
  - .webp
enable_background_jobs: true
supported_ocr_models:
  - gemini-3.7-flash
  - gemini-3.6-flash
  - gemini-3.5-flash
  - gemini-3-flash-preview
ocr_verification:
  models:
    - gemini-4-hydrogen
    - gemini-3.6-flash
    - gemini-3.8-flash
    - gemini-3-flash-preview
  fallback_models: []
  total_models_per_region: 4
  attempts_per_model: 2
  prompt_version: 1
gemini_keys: []
```

The ordered `supported_ocr_models` list in `config.yaml` is the source of truth for OCR models. Its first entry is used as the default for batch and manual OCR; `SUPPORTED_OCR_MODELS` can override the complete list.

The ordered `ocr_verification.models` pool is independent from the default OCR model order. Verification initially selects up to `total_models_per_region - 1` distinct models from this primary pool and excludes the model stored on the canonical OCR output. The default total of four includes the original OCR model and three validators, with Gemini 4 Hydrogen first in the primary pool, followed by Gemini 3.6 Flash, Gemini 3.8 Flash, and Gemini 3 Flash Preview. Gemini 3.5 Flash is excluded from new verification requests; its stored outputs remain in the database but no longer count toward current evidence. `ocr_verification.fallback_models` is an optional ordered secondary pool and defaults to empty. The default verification candidates are limited to Gemini 3 Flash Preview, 3.6 Flash, 3.8 Flash, and 4 Hydrogen; Gemini 3.7 Flash is excluded. Duplicate entries across both pools and the source model are excluded. A replacement is added only when a validator slot becomes unavailable and the configured number of distinct successful validators has not been reached. Full evidence requires `total_models_per_region - 1` successful eligible validators, including replacements; fewer results are reduced evidence. Increment `prompt_version` when verification prompt behavior changes; stored outputs with an older prompt version are not reused.

Starting or resuming verification checks all eligible unresolved crops, including crops that already have two validator results. Existing completed results are reused and only missing model checks are added. Queued tasks for models removed from both configured pools become `unavailable` during preparation or before the worker selects its next task, without a Gemini request or an additional attempt. Completed outputs remain stored; removed-model outputs no longer count toward current evidence. This prevents retired models from holding up the queue. Crops explicitly resolved by keeping, applying, or editing text are excluded from new checks and replacements. Changing the model pool or validator count preserves these human decisions while the crop evidence and reviewed text are unchanged. Changing crop evidence or reviewed text invalidates the decision; an explicit per-crop recheck also clears it. Verification remains manually started.

Gemini 4 requests omit the unsupported custom temperature parameter and retain the model's default thinking level (Hydrogen: high). Older models retain the configured temperature. The same structured JSON response schema is used for both generations.

Each verification model gets `attempts_per_model` counted attempts. Invalid/empty responses and ordinary failures consume an attempt; the final counted attempt makes that model unavailable and releases its slot to the next fallback candidate. Fatal request errors do the same immediately. Quota responses rotate keys without consuming an attempt. Temporarily rate-limited keys are skipped for that model until their cooldown expires. Cooldowns honor Gemini's `retryDelay` and HTTP `Retry-After` (seconds or date), with a minimum 60-second delay. If every usable key is temporarily blocked, that model's active tasks share a persisted cooldown honoring the longest observed delay, while other eligible models continue sequentially. When all keys are daily-exhausted for a model, its tasks wait for a manual reset of the exhaustion file, with no midnight-based release. If every model with unfinished work is daily-blocked (or no keys are configured), the worker gracefully ends the run with status `quota_exhausted` while leaving pending/waiting task states, errors, and counters unchanged. After resetting exhaustion, Resume creates a new run and continues those stored tasks. The scheduler rereads exhaustion state, so removing the JSON file makes daily-blocked checks eligible again subject to untouched-first scheduling and any separate temporary cooldowns. Shared temporary cooldowns never increment sibling checks' attempt counters or shorten an existing deadline. HTTP `503`, overloaded service, retryable `5xx`, and transient transport failures retain their cooldown for the first two occurrences; the third makes that model unavailable and immediately schedules a replacement. Temporary and daily quota handling never contributes to this three-failure threshold. Resume also converts persisted tasks already at the transient threshold, and replaces existing unavailable tasks when a finding still lacks the configured number of successful validators. When all candidates are exhausted, the reduced/manual finding remains and the run completes. Successful variants are persisted immediately, so partial evidence remains usable and resumable.

Individual temporary key cooldowns are held in memory and reset on process restart; shared task deadlines and daily exhaustion survive restarts. The app has no key-to-Google-project mapping, so it does not assume independent quotas or infer that two keys share a project. It reacts to quota responses rather than enforcing guessed RPM/token limits.

Verification extraction reuses identical full-resolution PNG crops across validators and retries through an in-memory least-recently-used cache, bounded to 128 entries and 64 MiB of encoded PNG data. Oversized crops are used without caching. Source path/file metadata, bbox coordinates, and effective rotation determine cache identity. Changing any of them regenerates the crop; restarting clears the cache. Review thumbnails remain separate, and extraction resolution and model thinking settings are unchanged.

Gemini key selection skips keys recorded as daily-quota exhausted for the selected model, shuffles the remaining available keys, then uses the first shuffled key. Daily exhaustion is merged and atomically persisted to `_artifacts/gemini_usage.json` immediately after each response, grouped by model. It does not expire with the date: the legacy `quota_day` field is informational only. Remove this JSON file (or the configured `GEMINI_USAGE_PATH`) to reset exhaustion manually. Prefer stopping extraction first so an in-flight quota response does not immediately record exhaustion again, then resume. This clears local bookkeeping, not Gemini's server-side limits. The file stores SHA-256 key fingerprints rather than API-key values and automatically migrates legacy raw-key entries when read. Per-minute rate limits are not recorded as daily exhaustion.

Verification scheduling processes untouched model checks before any retries, including after a restart/resume. A check is untouched while both its counted failures and transient deferrals are zero; shared quota cooldowns do not make sibling checks retries. If all remaining untouched checks are quota-blocked, verification waits rather than retrying older failures. After the first pass, eligible retries run in order of fewest failures/deferrals, then oldest update time and task ID. Resume preserves cooldown deadlines and retry counters; terminal unavailable checks are not automatically retried.

Environment overrides:

- `SOURCE_DIR`
- `DB_PATH`
- `RESULT_DIR`
- `ALLOWED_IMAGE_EXTENSIONS` (comma-separated)
- `APP_CONFIG_PATH`
- `ENABLE_BACKGROUND_JOBS`
- `SUPPORTED_OCR_MODELS` (comma-separated)
- `GEMINI_KEYS` (comma-separated)
- `GEMINI_USAGE_PATH`
- `OCR_VERIFICATION_MODELS` (comma-separated)
- `OCR_VERIFICATION_FALLBACK_MODELS` (comma-separated)
- `OCR_VERIFICATION_TOTAL_MODELS`
- `OCR_VERIFICATION_ATTEMPTS_PER_MODEL`
- `OCR_VERIFICATION_PROMPT_VERSION`

## Run

```bash
python3 -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt
uvicorn app.main:app --reload
```

Open `http://127.0.0.1:8000`.

## Tests

Backend:

```bash
.venv/bin/python -m unittest discover -s tests -p "test_*.py"
```

Frontend:

```bash
node --test frontend_tests/*.test.mjs
```

## API Quick Reference

- `POST /api/discovery/scan`
- `POST /api/state/wipe`
- `GET /api/pages` (supports `limit`, `cursor`, `sort`, `dir`)
- `GET /api/pages/summary`
- `DELETE /api/pages/{page_id}`
- `GET /api/pages/{page_id}/layouts`
- `PATCH /api/pages/{page_id}/layout-order-mode`
- `POST /api/pages/{page_id}/layouts/reorder`
- `POST /api/pages/{page_id}/layouts/detect`
- `POST /api/pages/{page_id}/layouts/review-complete`
- `GET /api/pages/{page_id}/ocr-outputs`
- `POST /api/pages/{page_id}/ocr/reextract`
- `POST /api/pages/{page_id}/ocr/review-complete`
- `GET /api/qa/{phase}/next`
- `GET /api/pages/{page_id}/qa-next?phase=<bbox|class|order|ocr>`
- `PATCH /api/pages/{page_id}/qa-status` (`{"phase":"...","status":"pending|reviewed"}`)
- `GET /api/pipeline/activity`
- `GET /api/pipeline/activity/stream`
- `GET /api/layout-benchmark/status`
- `GET /api/layout-benchmark/grid`
- `POST /api/layout-benchmark/run`
- `POST /api/layout-benchmark/stop`
- `GET /api/ocr-batch/status`
- `POST /api/ocr-batch/run`
- `POST /api/ocr-batch/stop`
- `GET /api/ocr-verification/status`
- `POST /api/ocr-verification/run`
- `POST /api/ocr-verification/stop`
- `POST /api/ocr-verification/recalculate` (starts non-blocking recalculation)
- `GET /api/ocr-verification/findings` (`category`, `limit`, `offset`; compact summaries)
- `GET /api/ocr-verification/findings/{layout_id}`
- `GET /api/ocr-verification/layouts/{layout_id}/crop`
- `POST /api/ocr-verification/layouts/{layout_id}/resolve`
- `POST /api/ocr-verification/layouts/{layout_id}/recheck`

## OCR Prompt Debug Artifacts

Prompt source-of-truth (editable):

- `app/ocr_prompts.py`
- `tests/fixtures/ocr_prompt_snapshots.json` (golden prompt snapshots used by tests)

Generate prompt reference markdown deterministically:

- `.venv/bin/python scripts/generate_prompt_reference.py`
- Output: `OCR_PROMPTS_REFERENCE.md`

Gemini OCR response contract:

- Gemini must return JSON with exactly one key: `{"content":"..."}`
- Every normal extraction and verification request sends `responseMimeType: application/json` and Gemini's supported schema `{"type":"object","properties":{"content":{"type":"string"}},"required":["content"]}`. Gemini does not accept `additionalProperties` in this API schema; the backend exact-key check enforces that restriction after parsing.
- Backend validates JSON shape and retries per existing retry policy on invalid responses.

Each OCR extraction run writes resolved text prompts (without image clip bytes) to:

- `_artifacts/ocr_prompts/<timestamp>_page_<page_id>.jsonl`

Each JSONL row includes page/layout identifiers, class, output format, and the exact prompt sent to Gemini.

## OCR Verification Request Diagnostics

Verification writes one JSON record per completed Gemini call to `_artifacts/ocr_verification_attempts/run_<run_id>.jsonl`, including each call during API-key rotation. Processing remains sequential.

Records contain run/task/page/layout IDs, model name, UTC start/end timestamps, monotonic elapsed `duration_ms`, an HTTP error status when available, and an `outcome`: `success`, `timeout`, `rate_limit`, `daily_quota`, `server_error`, `invalid_response`, `request_error`, or `other_error`. They omit API keys, prompts, images, response content, and raw error messages. Logging failures produce a warning without changing extraction or retry behavior.

Timing covers the Gemini client call, including serialization, network time, and response parsing; it excludes crop preparation, scheduler cooldowns, and subsequent normalization/database work. `success` means the client returned parsed content, not that the region is fully verified. No record is written when quota prevents a call or a process exits before the call finishes. Existing runs have no retrospective timings.

For diagnosis, group a run's records by model and outcome, then compare counts and total/median durations. This separates time spent in successful calls, timeouts, and quota responses; compare those totals with the run's wall-clock duration to identify time outside requests. Files append across process restarts and are not automatically deleted.

## OCR Formatting Decisions Log

This section is a living log of OCR normalization decisions for dataset consistency. Add new items as rules are agreed.

- Multiline emphasis in source text:
  - If text is visually italic, bold, or bold+italic across multiple lines, apply Markdown markers per line (not once for the full block).
  - Use `*line*` for italic, `**line**` for bold, and `***line***` for bold+italic.
  - Start and end every affected line with its corresponding marker.

- Diacritics policy (strict):
  - Preserve diacritics exactly as visible in source text; do not simplify.
  - Ground-truth text keeps stressed/diacritic forms (not stripped variants).
  - Treat script lookalikes as different characters (Cyrillic vs Latin are not interchangeable).
  - Store text in NFC form for consistency, but keep diacritic meaning unchanged.

- Diacritics examples:
  - Keep `А́` (`U+0410` + `U+0301`, Cyrillic `А` + combining stress), not plain `А` (`U+0410`).
  - Keep `ё` (`U+0451`), not `е` (`U+0435`).
  - Keep `ә` (`U+04D9`), not Latin `a` (`U+0061`).
  - Do not replace Cyrillic `А́` (`U+0410` + `U+0301`) with Latin `Á` (`U+00C1`) or Latin `Á` (`U+0041` + `U+0301`).

- Header hierarchy policy:
  - Default all extracted headers to level 4 (`#### `).
  - If page structure clearly shows hierarchy, adjust header levels.
  - Use fewer `#` for higher-level headers: `###` for higher, `##` for top-level on the page.
  - Keep `####` for lower/subordinate headers when they are visually less prominent.
  - Keep header levels consistent within the same page/document section.

- Header hierarchy example:
  - Top header: `## Chapter title`
  - Subheader: `### Section title`
  - Lower subheader: `#### Subsection title`

- Multiline headers policy:
  - Do not split one semantic header across multiple Markdown lines with only the first line marked as `#`.
  - Do not encode continuation lines as bold paragraphs to imitate header continuation.
  - Keep one semantic header as one Markdown header line by joining wrapped source lines into a single heading text.
  - If visual line break must be preserved inside a heading, use an explicit HTML break inside the same header (for example: `## First line<br>Second line`).

- Error preservation policy:
  - Dataset policy is to keep source text as printed, including typos, spelling mistakes, and grammar irregularities.
  - OCR/review normalization does not correct linguistic errors automatically.
  - When intended wording seems obvious, the original printed form is still retained.
  - Punctuation or casing anomalies are retained when they are part of the source.
  - Corrections are limited to clear OCR character misreads, without changing wording/style.

- Latin lookalikes in model OCR responses:
  - Newly extracted Markdown text, including validator responses, replaces recognized ASCII Latin lookalikes inside words containing Cyrillic letters (`сeр` → `сер`, `шәhәр` → `шәһәр`).
  - Whole Latin words, standalone Latin letters, accented Latin letters, code, links, HTML attributes, and math are left as written. Cyrillic spelling, punctuation, and printed hyphens are not corrected.
  - This correction runs only on model responses. Reviewer drafts and confirmed edits preserve the chosen Latin spelling; lookalike warnings remain advisory. Existing stored outputs are not rewritten on load.

- Quote mark fidelity policy:
  - Preserve quotation marks, apostrophes, primes, modifier letters, accents, and guillemets exactly as printed.
  - Examples: `‘text’`, `ʼtextʼ`, `′text′`, `“text”`, `„text“`, `‹text›`, and `«text»` remain unchanged.
  - Store OCR and reviewer content in Unicode NFC form, but do not fold distinct punctuation into ASCII quotes.
  - Any quote-tolerant comparison belongs in an explicitly documented benchmark scoring profile applied equally to references and predictions; it must not alter stored content.

## Documentation Policy

This repository keeps active project documentation in only two files:

- `README.md` (product + usage)
- `AGENTS.md` (engineering collaboration rules)
