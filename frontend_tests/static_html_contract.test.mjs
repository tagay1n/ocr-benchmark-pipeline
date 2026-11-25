import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";

function readHtml(path) {
  return readFileSync(path, "utf8");
}

function readModule(path) {
  return readFileSync(path, "utf8");
}

test("dashboard HTML exposes required pipeline controls and backend routes", () => {
  const html = readHtml("app/static/index.html");
  const pageModule = readModule("app/static/js/dashboard_page.mjs");
  const requiredIds = [
    'id="scan-btn"',
    'id="review-layouts-btn"',
    'id="review-ocr-btn"',
    'id="review-qa-btn"',
    'id="export-final-btn"',
    'id="verify-ocr-btn"',
    'id="batch-ocr-btn"',
    'id="layout-benchmark-btn"',
    'id="wipe-btn"',
    'id="pages-body"',
    'id="pages-size-select"',
    'id="pages-prev-btn"',
    'id="pages-next-btn"',
    'id="pages-meta"',
    'data-pages-sort-key="id"',
    'data-pages-sort-key="rel_path"',
    'data-pages-sort-key="status"',
    'data-pages-sort-key="created_at"',
  ];
  for (const marker of requiredIds) {
    assert.equal(html.includes(marker), true, `missing marker: ${marker}`);
  }
  assert.equal(html.includes('src="/static/js/dashboard_page.mjs"'), true);
  assert.equal(pageModule.includes('"/api/pipeline/activity/stream?limit=30"'), true);
  assert.equal(pageModule.includes('"/api/final/export"'), true);
  assert.equal(pageModule.includes('"/api/ocr-batch/status"'), true);
  assert.equal(pageModule.includes('"/api/ocr-batch/run"'), true);
  assert.equal(pageModule.includes('"/api/ocr-batch/stop"'), true);
  assert.equal(pageModule.includes('"/static/layout_benchmark.html"'), true);
  assert.equal(pageModule.includes('"/static/qa_review.html?page_id="'), true);
  assert.equal(html.includes('href="/static/ocr_verification.html"'), true);
  const utilityActions = html.slice(
    html.indexOf('<div class="header-top-actions">'),
    html.indexOf('</section>', html.indexOf('<div class="header-top-actions">')),
  );
  assert.equal(utilityActions.includes('id="verify-ocr-btn"'), true);
  assert.ok(
    utilityActions.indexOf('id="verify-ocr-btn"') < utilityActions.indexOf('id="batch-ocr-btn"'),
    "Verify OCR should be grouped with the upper-right utility actions",
  );
  for (const id of ["verify-ocr-btn", "batch-ocr-btn", "layout-benchmark-btn", "wipe-btn"]) {
    assert.match(
      utilityActions,
      new RegExp(`id="${id}"[^>]*class="[^"]*utility-action[^"]*"|class="[^"]*utility-action[^"]*"[^>]*id="${id}"`),
      `${id} should use the shared utility-action sizing and typography`,
    );
  }
  assert.equal(html.includes(".utility-action {"), true);
  assert.equal(pageModule.includes('"/api/pages/summary"'), true);
  assert.equal(pageModule.includes('"./dashboard_sorting_utils.mjs"'), true);
  assert.equal(pageModule.includes('"./pipeline_event_constants.mjs"'), true);
  assert.equal(pageModule.includes('"./api_client.mjs"'), true);
  assert.equal(pageModule.includes('"./state_event_utils.mjs"'), true);
});

test("OCR verification page exposes run, comparison, and resolution hooks", () => {
  const html = readHtml("app/static/ocr_verification.html");
  const pageModule = readModule("app/static/js/ocr_verification_page.mjs");
  for (const marker of [
    'class="nav-strip"',
    'class="back-nav"',
    'class="header"',
    'class="header-actions"',
    'class="content-scroll"',
    'class="panel verification-toolbar"',
    'id="run-btn"',
    'id="recalculate-btn"',
    'id="filter"',
    'id="progress"',
    'id="run-progress"',
    'id="progress-activity"',
    'id="show-waiting-btn"',
    'id="counters"',
    'id="findings"',
    'id="page-prev"',
    'id="page-next"',
    'id="page-label"',
  ]) {
    assert.equal(html.includes(marker), true, `missing marker: ${marker}`);
  }
  assert.equal(html.includes('src="/static/js/ocr_verification_page.mjs"'), true);
  assert.equal(html.includes('id="back-btn"'), false);
  assert.equal(pageModule.includes('"/api/ocr-verification/status"'), true);
  assert.equal(pageModule.includes('"/api/ocr-verification/run"'), true);
  assert.equal(pageModule.includes('`/api/ocr-verification/${endpoint}`'), true);
  assert.equal(pageModule.includes('category=${encodeURIComponent(filterSelect.value)}'), true);
  assert.equal(pageModule.includes("limit=25"), true);
  assert.equal(pageModule.includes('/api/ocr-verification/findings/${layoutId}'), true);
  assert.equal(pageModule.includes('/api/ocr-verification/layouts/${finding.layout_id}/crop'), true);
  assert.equal(pageModule.includes('image.loading = "lazy"'), true);
  assert.doesNotMatch(pageModule, /setInterval\(\(\) => \{\s*refreshAll\(/);
  assert.equal(pageModule.includes('/resolve`'), true);
  assert.equal(pageModule.includes('/recheck`'), true);
  assert.equal(pageModule.includes('pendingActions.has("start")'), true);
  assert.equal(pageModule.includes('pendingActions.has("stop")'), true);
});

test("OCR review gets model names from backend configuration", () => {
  const pageModule = readModule("app/static/js/ocr_review_page.mjs");

  assert.doesNotMatch(pageModule, /gemini-\d/i);
  assert.equal(pageModule.includes("DEFAULT_OCR_MODEL"), false);
});

test("qa review HTML keeps dedicated phase and in-place review hooks", () => {
  const html = readHtml("app/static/qa_review.html");
  const pageModule = readModule("app/static/js/qa_review_page.mjs");
  const apiModule = readModule("app/static/js/qa_review_api.mjs");
  const requiredIds = [
    'id="phase-bbox-btn"',
    'id="phase-class-btn"',
    'id="phase-order-btn"',
    'id="phase-ocr-btn"',
    'id="qa-mark-reviewed-btn"',
    'id="qa-mark-pending-btn"',
    'id="qa-prev-page-btn"',
    'id="qa-next-page-btn"',
    'id="qa-next-pending-btn"',
    'id="qa-open-source-btn"',
    'id="qa-review-frame"',
    'id="qa-progress"',
    'id="qa-page-meta"',
    'id="qa-phase-status-list"',
  ];
  for (const marker of requiredIds) {
    assert.equal(html.includes(marker), true, `missing marker: ${marker}`);
  }
  assert.equal(html.includes('src="/static/js/qa_review_page.mjs"'), true);
  assert.equal(pageModule.includes('"/static/layouts.html?page_id="'), true);
  assert.equal(pageModule.includes('"/static/ocr_review.html?page_id="'), true);
  assert.equal(apiModule.includes('"/api/pages?sort=id&direction=asc&limit=200"'), true);
  assert.equal(apiModule.includes("`/api/pages/${pageId}/qa-status`"), true);
  assert.equal(apiModule.includes("`/api/qa/${phase}/next`"), true);
});

test("layout benchmark page keeps run/stop/grid integration hooks", () => {
  const html = readHtml("app/static/layout_benchmark.html");
  const pageModule = readModule("app/static/js/layout_benchmark_page.mjs");
  const requiredIds = [
    'id="benchmark-toggle-btn"',
    'id="benchmark-rescore-btn"',
    'id="benchmark-force-rerun-toggle"',
    'id="benchmark-run-status"',
    'id="benchmark-processed-tasks"',
    'id="benchmark-skipped-tasks"',
    'id="benchmark-current-config"',
    'id="benchmark-best-config"',
    'id="benchmark-view-leaderboard-btn"',
    'id="benchmark-view-explorer-btn"',
    'id="benchmark-leaderboard-panel"',
    'id="benchmark-explorer-panel"',
    'id="benchmark-grid-body"',
    'id="benchmark-explorer-caption"',
    'id="benchmark-heatmap-head"',
    'id="benchmark-heatmap-body"',
  ];
  for (const marker of requiredIds) {
    assert.equal(html.includes(marker), true, `missing marker: ${marker}`);
  }
  assert.equal(html.includes('src="/static/js/layout_benchmark_page.mjs"'), true);
  assert.equal(pageModule.includes('"/api/layout-benchmark/status"'), true);
  assert.equal(pageModule.includes('"/api/layout-benchmark/grid"'), true);
  assert.equal(pageModule.includes('"/api/layout-benchmark/run"'), true);
  assert.equal(pageModule.includes('"/api/layout-benchmark/stop"'), true);
  assert.equal(pageModule.includes('"/api/layout-benchmark/rescore"'), true);
  assert.equal(pageModule.includes('"/api/pipeline/activity/stream?limit=60"'), true);
});

test("layout review HTML keeps detection+zoom integration hooks", () => {
  const html = readHtml("app/static/layouts.html");
  const pageModule = readModule("app/static/js/layout_review_page.mjs");
  const apiModule = readModule("app/static/js/layout_review_api.mjs");
  assert.equal(html.includes('id="zoom-percent-input"'), true);
  assert.equal(html.includes('id="zoom-trigger"'), true);
  assert.equal(html.includes('id="zoom-menu"'), true);
  assert.equal(html.includes("layout-bbox-editor"), true);
  assert.equal(html.includes('id="magnifier-toggle-btn"'), true);
  assert.equal(html.includes('id="layout-order-mode"'), true);
  assert.equal(html.includes('id="status-line"'), false);
  assert.equal(html.includes('id="detect-modal-model"'), true);
  assert.equal(html.includes('id="detect-modal-top-config"'), true);
  assert.equal(html.includes('src="/static/js/layout_review_page.mjs"'), true);
  assert.equal(pageModule.includes('bindingLinesLayer.id = "bind-lines-layer"'), true);
  assert.equal(pageModule.includes("box-bind-btn"), true);
  assert.equal(pageModule.includes("caption-bind-chip-remove"), true);
  assert.equal(pageModule.includes("layout-show-bbox-btn"), true);
  assert.equal(pageModule.includes('event.key === "Insert"'), true);
  assert.equal(pageModule.includes('event.key === "Delete"'), true);
  assert.equal(pageModule.includes('"/static/js/magnifier.mjs"'), true);
  assert.equal(pageModule.includes('"/static/js/layout_class_catalog.mjs"'), true);
  assert.equal(pageModule.includes('"/static/js/layout_review_api.mjs"'), true);
  assert.equal(pageModule.includes('"/static/js/state_event_utils.mjs"'), true);
  assert.equal(pageModule.includes('"/static/js/zoom_controller.mjs"'), true);
  assert.equal(pageModule.includes('"/static/js/review_shell_utils.mjs"'), true);
  assert.equal(pageModule.includes('"/static/js/review_history_controller.mjs"'), true);
  assert.equal(pageModule.includes('"/static/js/modal_controller.mjs"'), true);
  assert.equal(pageModule.includes('shouldUpdateImageSource(pageImage.getAttribute("src"), payload.image_url)'), true);
  assert.equal(pageModule.includes("async function loadPage({ refreshImage = true } = {})"), true);
  assert.ok(
    pageModule.match(/await loadPage\(\{ refreshImage: false \}\);/g)?.length >= 3,
    "layout mutations should refresh metadata without reloading the source image",
  );
  assert.equal(pageModule.includes("selectLayout(createdLayoutId);"), true);
  assert.equal(pageModule.includes("fetchLayoutDetectionDefaults"), true);
  assert.equal(apiModule.includes("`/api/pages/${pageId}/layouts/detect`"), true);
  assert.equal(apiModule.includes('"/api/layout-detection/defaults"'), true);
  assert.equal(apiModule.includes('"/api/layout-benchmark/grid"'), true);
  assert.equal(apiModule.includes("`/api/layouts/${layoutId}`"), true);
});

test("layout class catalog module exports stable class policy", async () => {
  const moduleUrl = pathToFileURL(`${process.cwd()}/app/static/js/layout_class_catalog.mjs`).href;
  const catalog = await import(moduleUrl);
  const classNames = Array.from(catalog.KNOWN_LAYOUT_CLASSES || []);
  assert.equal(classNames.includes("title"), false);
  assert.equal(classNames.includes("list_item"), true);
  assert.deepEqual(
    classNames,
    [
      "section_header",
      "text",
      "list_item",
      "table",
      "picture",
      "picture_text",
      "caption",
      "footnote",
      "formula",
      "page_header",
      "page_footer",
    ],
  );
  assert.equal(catalog.CAPTION_LAYOUT_CLASS, "caption");
  assert.deepEqual(Array.from(catalog.CAPTION_TARGET_CLASSES || []), ["table", "picture", "formula"]);
  assert.equal(typeof catalog.colorForClass, "function");
  assert.equal(catalog.colorForClass("section_header"), "#355fa8");
  assert.equal(catalog.normalizeClassName(" List Item "), "list_item");
  assert.equal(catalog.formatClassLabel("section_header"), "Section header");
});

test("ocr review HTML keeps extraction/editor integration hooks", () => {
  const html = readHtml("app/static/ocr_review.html");
  const pageModule = readModule("app/static/js/ocr_review_page.mjs");
  const apiModule = readModule("app/static/js/ocr_review_api.mjs");
  const requiredIds = [
    'id="zoom-percent-input"',
    'id="zoom-trigger"',
    'id="zoom-menu"',
    'id="reextract-btn"',
    'id="line-review-panel"',
    'id="line-review-approve-btn"',
    'id="line-review-prev-btn"',
    'id="line-review-next-btn"',
    'id="line-review-reel"',
    'id="line-review-approve-bbox-btn"',
    'id="line-review-reset-bbox-btn"',
    'id="reextract-modal"',
    'id="reextract-modal-layouts"',
    'id="reextract-modal-select-all"',
    'id="reextract-modal-model"',
    'id="reextract-modal-run-btn"',
    'id="reextract-modal-cancel-btn"',
    'id="source-strip-overlay"',
    'id="reconstructed-strip-overlay"',
    'id="editor-action-bold"',
    'id="editor-action-italic"',
    'id="editor-action-stress-mark"',
    'id="editor-action-inline-formula"',
    'id="editor-action-list-item"',
    'id="editor-action-ordered-list-item"',
    'id="magnifier-toggle-btn"',
    'id="source-bind-lines-layer"',
    'id="view-two-panels-btn"',
    'id="view-line-by-line-btn"',
  ];
  for (const marker of requiredIds) {
    assert.equal(html.includes(marker), true, `missing marker: ${marker}`);
  }
  assert.equal(html.includes('src="/static/js/ocr_review_page.mjs"'), true);
  assert.equal(pageModule.includes("renderSourceCaptionBindingLines"), true);
  assert.equal(pageModule.includes('"./magnifier.mjs"'), true);
  assert.equal(pageModule.includes('"./layout_class_catalog.mjs"'), true);
  assert.equal(pageModule.includes('"./ocr_review_api.mjs"'), true);
  assert.equal(pageModule.includes('"./state_event_utils.mjs"'), true);
  assert.equal(pageModule.includes('"./zoom_controller.mjs"'), true);
  assert.equal(pageModule.includes('"./review_shell_utils.mjs"'), true);
  assert.equal(pageModule.includes('"./review_history_controller.mjs"'), true);
  assert.equal(pageModule.includes('"./modal_controller.mjs"'), true);
  assert.equal(apiModule.includes("`/api/pages/${pageId}/ocr/reextract`"), true);
  assert.equal(apiModule.includes("`/api/ocr-outputs/${layoutId}`"), true);
});

test("ocr review HTML no longer hardcodes class color map", () => {
  const moduleCode = readModule("app/static/js/ocr_review_page.mjs");
  assert.equal(moduleCode.includes("const CLASS_COLORS = {"), false);
});

test("ocr review toolbar preserves selection before markdown actions", () => {
  const moduleCode = readModule("app/static/js/ocr_review_page.mjs");
  assert.match(
    moduleCode,
    /editorActionStressMarkBtn\.addEventListener\("pointerdown",\s*\(event\)\s*=>\s*{\s*event\.preventDefault\(\);\s*}\);/m,
  );
});

test("ocr review uses shared font stack for diacritics in reconstruction and editor", () => {
  const html = readHtml("app/static/ocr_review.html");
  assert.match(html, /--ocr-diacritic-font-family:/m);
  assert.match(
    html,
    /\.recon-item-content\.preserve-lines \.recon-preserve-line-text\s*{[\s\S]*font-family:\s*var\(--ocr-diacritic-font-family\);/m,
  );
  assert.match(
    html,
    /\.editor-textarea\s*{[\s\S]*font-family:\s*var\(--ocr-diacritic-font-family\);/m,
  );
  assert.match(
    html,
    /\.editor-cm \.cm-scroller\s*{[\s\S]*font-family:\s*var\(--ocr-diacritic-font-family\);/m,
  );
});

test("ocr review init picks first unapproved line for first pending bbox", () => {
  const moduleCode = readModule("app/static/js/ocr_review_page.mjs");
  assert.match(
    moduleCode,
    /setLineReviewCursor\(\s*pendingLineReviewOutput\.layout_id,\s*firstUnapprovedLineIndex\(pendingLineReviewOutput\.layout_id\)/m,
  );
  assert.doesNotMatch(
    moduleCode,
    /setLineReviewCursor\(\s*pendingLineReviewOutput\.layout_id,\s*0\s*,/m,
  );
});

test("state/event utils expose storage helpers", async () => {
  const moduleUrl = pathToFileURL(`${process.cwd()}/app/static/js/state_event_utils.mjs`).href;
  const utils = await import(moduleUrl);
  assert.equal(typeof utils.readStorage, "function");
  assert.equal(typeof utils.writeStorage, "function");
  assert.equal(typeof utils.removeStorage, "function");
  assert.equal(typeof utils.readStorageBool, "function");
});

test("pipeline event constants module exposes stable stage/event keys", async () => {
  const moduleUrl = pathToFileURL(`${process.cwd()}/app/static/js/pipeline_event_constants.mjs`).href;
  const constants = await import(moduleUrl);
  assert.equal(constants.PIPELINE_STAGE.DISCOVERY, "discovery");
  assert.equal(constants.PIPELINE_STAGE.OCR_EXTRACT, "ocr_extract");
  assert.equal(constants.PIPELINE_EVENT.JOB_STARTED, "job_started");
  assert.equal(constants.PIPELINE_EVENT.MANUAL_REVIEW_COMPLETED, "manual_review_completed");
  assert.equal(typeof constants.stageDisplayName, "function");
  assert.equal(typeof constants.inferPageStatusFromPipelineEvent, "function");
  assert.equal(
    constants.inferPageStatusFromPipelineEvent({
      stage: "ocr_extract",
      event_type: "job_completed",
      data: { result: { skipped: false } },
    }),
    "ocr_done",
  );
});
