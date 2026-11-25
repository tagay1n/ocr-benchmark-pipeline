import { fetchJson } from "./api_client.mjs";
import {
  compactDiff,
  evidenceLabel,
  verificationControlState,
  verificationProgress,
} from "./ocr_verification_utils.mjs";

const runBtn = document.getElementById("run-btn");
const recalculateBtn = document.getElementById("recalculate-btn");
const filterSelect = document.getElementById("filter");
const progressLabel = document.getElementById("progress-label");
const progressBar = document.getElementById("run-progress");
const progressActivity = document.getElementById("progress-activity");
const counters = document.getElementById("counters");
const findingsRoot = document.getElementById("findings");
const empty = document.getElementById("empty");
const emptyMessage = document.getElementById("empty-message");
const showWaitingBtn = document.getElementById("show-waiting-btn");
const pagePrev = document.getElementById("page-prev");
const pageNext = document.getElementById("page-next");
const pageLabel = document.getElementById("page-label");

let statusPayload = { is_running: false, run: null, counters: {} };
const findingCards = new Map();
const drafts = new Map();
const pendingActions = new Set();
const pendingFindingActions = new Set();
let recalculateInFlight = false;
let statusPollInFlight = false;
let statusRequestVersion = 0;
let findingsRequestVersion = 0;
const pageSize = 25;
let pageOffset = 0;
let pageTotal = 0;

function setBusy(button, busy) {
  button.disabled = busy;
  const oldDot = button.querySelector(".busy-dot");
  if (oldDot) oldDot.remove();
  if (busy) {
    const dot = document.createElement("span");
    dot.className = "busy-dot";
    dot.setAttribute("aria-hidden", "true");
    button.prepend(dot);
  }
}

function renderStatus() {
  const run = statusPayload.run;
  const actionInFlight = pendingActions.has("stop")
    ? "stop"
    : pendingActions.has("start") ? "start" : "";
  const controls = verificationControlState({
    isRunning: statusPayload.is_running,
    stopRequested: run?.stop_requested,
    runStatus: String(run?.status || ""),
    actionInFlight,
    recalculateBusy: recalculateInFlight || Boolean(statusPayload.recalculation_running),
  });
  runBtn.textContent = controls.actionLabel;
  runBtn.classList.toggle("danger", controls.actionDanger);
  runBtn.classList.toggle(
    "is-busy",
    actionInFlight === "stop" || (actionInFlight === "start" && !statusPayload.is_running),
  );
  runBtn.disabled = controls.actionDisabled;
  runBtn.title = controls.actionTitle;
  recalculateBtn.classList.toggle(
    "is-busy",
    recalculateInFlight || Boolean(statusPayload.recalculation_running),
  );
  recalculateBtn.disabled = controls.recalculateDisabled;
  recalculateBtn.title = controls.recalculateTitle;
  const { label, value, max, activity } = verificationProgress(run, {
    recalculating: statusPayload.recalculation_running,
  });
  if (progressLabel.textContent !== label) progressLabel.textContent = label;
  if (progressActivity.textContent !== activity) progressActivity.textContent = activity;
  progressActivity.hidden = !activity;
  progressBar.hidden = !max && run?.status !== "preparing";
  if (value === null) {
    progressBar.removeAttribute("value");
  } else {
    if (progressBar.max !== max) progressBar.max = max;
    if (progressBar.value !== value || !progressBar.hasAttribute("value")) progressBar.value = value;
  }
  counters.replaceChildren();
  for (const [name, count] of Object.entries(statusPayload.counters || {})) {
    const span = document.createElement("span");
    span.className = "counter";
    span.textContent = `${name.replaceAll("_", " ")}: ${count}`;
    counters.appendChild(span);
  }
  for (const card of findingCards.values()) card.updateActions?.();
  renderEmptyState();
}

function renderEmptyState() {
  const awaitingFindings = statusPayload.is_running && filterSelect.value === "attention";
  emptyMessage.textContent = awaitingFindings
    ? "Findings that need attention will appear as model checks finish."
    : "No verification findings in this view.";
  showWaitingBtn.hidden = !awaitingFindings || !statusPayload.counters?.waiting;
}

function badge(text, className = "") {
  const span = document.createElement("span");
  span.className = `badge ${className}`.trim();
  span.textContent = text;
  return span;
}

function appendFindingBadges(head, finding) {
  const state = finding.evidence_state || finding.state;
  const stateClass = state.startsWith("agreed") ? "agreed"
    : state.startsWith("disagreement") ? "disagreement"
    : state === "manual_check" ? "manual" : "reduced";
  head.append(badge(evidenceLabel(finding), stateClass));
  if (finding.state === "waiting" && state !== "waiting") head.append(badge("Waiting for models"));
  if (finding.resolved) head.append(badge("Resolved", "agreed"));
}

function appendDiff(pre, baseline, content) {
  const diff = compactDiff(baseline, content);
  pre.append(document.createTextNode(diff.prefix));
  if (diff.removed) {
    const removed = document.createElement("del");
    removed.textContent = diff.removed;
    pre.append(removed);
  }
  if (diff.changed) {
    const mark = document.createElement("mark");
    mark.textContent = diff.changed;
    pre.append(mark);
  }
  pre.append(document.createTextNode(diff.suffix));
}

function renderFinding(finding, card) {
  const article = document.createElement("article");
  article.className = "finding";
  const head = document.createElement("div");
  head.className = "finding-head";
  const title = document.createElement("strong");
  title.textContent = `${finding.rel_path} · region ${finding.reading_order} · ${finding.class_name}`;
  head.append(title);
  appendFindingBadges(head, finding);
  article.append(head);

  const grid = document.createElement("div");
  grid.className = "finding-grid";
  const sourcePanel = document.createElement("div");
  sourcePanel.className = "source-panel";
  const image = new Image();
  image.loading = "lazy";
  image.alt = "Source region crop";
  image.src = `/api/ocr-verification/layouts/${finding.layout_id}/crop?v=${encodeURIComponent(finding.crop_version || finding.updated_at || "")}`;
  sourcePanel.append(image);
  const sourceLink = document.createElement("a");
  sourceLink.href = `/api/pages/${encodeURIComponent(finding.page_id)}/image`;
  sourceLink.target = "_blank";
  sourceLink.rel = "noopener";
  sourceLink.textContent = "Open full source image";
  sourcePanel.append(sourceLink);
  grid.append(sourcePanel);

  const editorPanel = document.createElement("div");
  const variants = document.createElement("div");
  variants.className = "variants";
  const draft = document.createElement("textarea");
  draft.className = "draft";
  const savedDraft = drafts.get(finding.layout_id);
  draft.value = savedDraft?.content ?? finding.baseline_content ?? "";
  let selectedTaskId = savedDraft?.sourceTaskId ?? null;
  let selectedContent = savedDraft?.selectedContent ?? null;
  function saveDraft() {
    drafts.set(finding.layout_id, { content: draft.value, sourceTaskId: selectedTaskId, selectedContent });
  }
  draft.addEventListener("input", saveDraft);
  for (const group of finding.groups || []) {
    const variant = document.createElement("button");
    variant.type = "button";
    variant.className = "variant";
    variant.classList.toggle("selected", selectedContent === group.content);
    const labels = document.createElement("span");
    labels.className = "variant-label";
    for (const source of group.sources || []) {
      if (source.kind === "baseline") {
        labels.append(badge(`Reviewed · source ${source.source_model}`, ""));
      } else {
        labels.append(badge(source.name, ""));
      }
    }
    const pre = document.createElement("pre");
    appendDiff(pre, finding.baseline_content || "", group.content || "");
    variant.append(labels, pre);
    variant.addEventListener("click", () => {
      variants.querySelectorAll(".variant").forEach((node) => node.classList.remove("selected"));
      variant.classList.add("selected");
      draft.value = group.content || "";
      selectedContent = group.content;
      const modelSource = (group.sources || []).find((source) => source.kind === "model");
      selectedTaskId = modelSource?.task_id || null;
      saveDraft();
    });
    variants.append(variant);
  }
  editorPanel.append(variants);

  const tasks = finding.tasks || [];
  const errors = tasks.filter((task) => task.error_message);
  const unassigned = Math.max(0, Number(finding.required_count || 0) - tasks.length);
  if (errors.length || unassigned) {
    const errorList = document.createElement("div");
    errorList.className = "task-errors";
    const messages = errors.map((task) => `${task.model_name}: ${task.status} — ${task.error_message}`);
    if (unassigned) messages.push(`${unassigned} validator slot(s) without a model check.`);
    errorList.textContent = messages.join(" · ");
    editorPanel.append(errorList);
  }
  editorPanel.append(draft);
  const actions = document.createElement("div");
  actions.className = "actions";
  const keepBtn = document.createElement("button");
  keepBtn.type = "button";
  keepBtn.textContent = "Keep reviewed";
  const applyBtn = document.createElement("button");
  applyBtn.type = "button";
  applyBtn.className = "primary";
  applyBtn.textContent = "Apply draft";
  const recheckBtn = document.createElement("button");
  recheckBtn.type = "button";
  recheckBtn.textContent = "Recheck";
  const waiting = finding.state === "waiting";
  card.updateActions = () => {
    const submitting = pendingFindingActions.has(finding.layout_id);
    keepBtn.disabled = waiting || submitting;
    applyBtn.disabled = waiting || submitting;
    recheckBtn.disabled = statusPayload.is_running || submitting;
  };
  card.updateActions();
  async function submit(button, request) {
    if (button.disabled || pendingFindingActions.has(finding.layout_id)) return;
    pendingFindingActions.add(finding.layout_id);
    setBusy(button, true);
    card.updateActions();
    try {
      await request();
      drafts.delete(finding.layout_id);
    } catch (error) {
      window.alert(error.message);
      return;
    } finally {
      pendingFindingActions.delete(finding.layout_id);
      setBusy(button, false);
      card.updateActions();
    }
    await refreshAll().catch((error) => window.alert(error.message));
  }
  function resolve(action) {
    return submit(action === "keep" ? keepBtn : applyBtn, () => (
      fetchJson(`/api/ocr-verification/layouts/${finding.layout_id}/resolve`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action,
          content: action === "apply" ? draft.value : null,
          source_task_id: action === "apply" ? selectedTaskId : null,
        }),
      })
    ));
  }
  keepBtn.addEventListener("click", () => resolve("keep"));
  applyBtn.addEventListener("click", () => resolve("apply"));
  recheckBtn.addEventListener("click", () => submit(recheckBtn, async () => {
    await fetchJson(`/api/ocr-verification/layouts/${finding.layout_id}/recheck`, { method: "POST" });
    await fetchJson("/api/ocr-verification/run", { method: "POST" });
  }));
  actions.append(keepBtn, applyBtn, recheckBtn);
  editorPanel.append(actions);
  grid.append(editorPanel);
  article.append(grid);
  return article;
}

async function loadComparison(card) {
  const layoutId = card.summary.layout_id;
  if (card.loading || pendingFindingActions.has(layoutId)) return;
  card.loading = true;
  try {
    const detail = await fetchJson(`/api/ocr-verification/findings/${layoutId}`);
    if (findingCards.get(layoutId) !== card || pendingFindingActions.has(layoutId)) return;
    detail.crop_version = card.summary.crop_version;
    const activeDraft = card.article.querySelector(".draft");
    const restoreFocus = activeDraft && activeDraft === document.activeElement;
    const nextArticle = renderFinding(detail, card);
    card.article.replaceWith(nextArticle);
    card.article = nextArticle;
    card.detailVersion = detail.updated_at;
    if (restoreFocus) {
      const nextDraft = nextArticle.querySelector(".draft");
      nextDraft.focus({ preventScroll: true });
      nextDraft.setSelectionRange(activeDraft.selectionStart, activeDraft.selectionEnd, activeDraft.selectionDirection);
      nextDraft.scrollTop = activeDraft.scrollTop;
    }
  } finally {
    card.loading = false;
  }
}

function renderFindingSummary(finding, card) {
  card.summaryVersion = finding.updated_at;
  const article = document.createElement("article");
  article.className = "finding finding-summary";
  const head = document.createElement("div");
  head.className = "finding-head";
  const title = document.createElement("strong");
  title.textContent = `${finding.rel_path} · region ${finding.reading_order} · ${finding.class_name}`;
  head.append(title);
  appendFindingBadges(head, finding);
  const openButton = document.createElement("button");
  openButton.type = "button";
  openButton.className = "secondary";
  openButton.textContent = "Open comparison";
  openButton.addEventListener("click", async () => {
    setBusy(openButton, true);
    try {
      await loadComparison(card);
    } catch (error) {
      window.alert(error.message);
    } finally {
      setBusy(openButton, false);
    }
  });
  head.append(openButton);
  article.append(head);
  return article;
}

function renderFindings(findings) {
  const visibleIds = new Set(findings.map((finding) => finding.layout_id));
  for (const [id, card] of findingCards) {
    if (visibleIds.has(id)) continue;
    card.article.remove();
    findingCards.delete(id);
  }
  let nextNode = findingsRoot.firstChild;
  for (const finding of findings) {
    let card = findingCards.get(finding.layout_id);
    if (!card) {
      card = { summary: finding };
      card.article = renderFindingSummary(finding, card);
      findingCards.set(finding.layout_id, card);
    } else {
      card.summary = finding;
      if (card.detailVersion !== undefined) {
        if (card.detailVersion !== finding.updated_at) {
          loadComparison(card).catch((error) => console.error(`Comparison refresh failed: ${error.message}`));
        }
      } else if (card.summaryVersion !== finding.updated_at && !card.loading) {
        const nextArticle = renderFindingSummary(finding, card);
        if (nextNode === card.article) nextNode = nextArticle;
        card.article.replaceWith(nextArticle);
        card.article = nextArticle;
      }
    }
    if (card.article !== nextNode) findingsRoot.insertBefore(card.article, nextNode);
    nextNode = card.article.nextSibling;
  }
  empty.hidden = findings.length > 0;
  renderEmptyState();
  const pageNumber = pageTotal ? Math.floor(pageOffset / pageSize) + 1 : 0;
  const pageCount = pageTotal ? Math.ceil(pageTotal / pageSize) : 0;
  pageLabel.textContent = `${pageNumber} / ${pageCount} · ${pageTotal} findings`;
  pagePrev.disabled = pageOffset <= 0;
  pageNext.disabled = pageOffset + pageSize >= pageTotal;
}

async function refreshStatus() {
  const version = ++statusRequestVersion;
  const payload = await fetchJson("/api/ocr-verification/status");
  if (version !== statusRequestVersion) return;
  statusPayload = payload;
  renderStatus();
}

async function refreshFindings() {
  const version = ++findingsRequestVersion;
  const nextFindings = await fetchJson(
    `/api/ocr-verification/findings?category=${encodeURIComponent(filterSelect.value)}&limit=25&offset=${pageOffset}`,
  );
  if (version !== findingsRequestVersion) return;
  const findings = Array.isArray(nextFindings.findings) ? nextFindings.findings : [];
  pageTotal = Number(nextFindings.total || 0);
  if (pageOffset >= pageTotal && pageOffset > 0) {
    pageOffset = Math.max(0, Math.floor(Math.max(0, pageTotal - 1) / pageSize) * pageSize);
    return refreshFindings();
  }
  renderFindings(findings);
}

async function refreshAll() {
  await Promise.all([
    refreshStatus(),
    refreshFindings(),
  ]);
}

async function pollStatus() {
  if (statusPollInFlight) return;
  statusPollInFlight = true;
  const wasRunning = Boolean(statusPayload.is_running);
  const previousRunId = statusPayload.run?.id;
  const wasRecalculating = Boolean(statusPayload.recalculation_running);
  try {
    await refreshStatus();
    if (
      statusPayload.is_running || wasRunning || previousRunId !== statusPayload.run?.id
      || (wasRecalculating && !statusPayload.recalculation_running)
    ) await refreshFindings();
  } finally {
    statusPollInFlight = false;
  }
}

runBtn.addEventListener("click", async () => {
  const endpoint = statusPayload.is_running ? "stop" : "run";
  const action = endpoint === "run" ? "start" : "stop";
  if (recalculateInFlight || pendingActions.has("stop")) return;
  if (endpoint === "run" && pendingActions.has("start")) return;
  pendingActions.add(action);
  renderStatus();
  try {
    await fetchJson(`/api/ocr-verification/${endpoint}`, { method: "POST" });
    await refreshAll();
  } catch (error) {
    window.alert(error.message);
  } finally {
    pendingActions.delete(action);
    renderStatus();
  }
});

recalculateBtn.addEventListener("click", async () => {
  if (
    pendingActions.size
    || recalculateInFlight
    || statusPayload.recalculation_running
    || statusPayload.is_running
  ) return;
  recalculateInFlight = true;
  renderStatus();
  try {
    await fetchJson("/api/ocr-verification/recalculate", { method: "POST" });
    await refreshStatus();
    if (!statusPayload.recalculation_running) await refreshFindings();
  } catch (error) {
    window.alert(error.message);
  } finally {
    recalculateInFlight = false;
    renderStatus();
  }
});

filterSelect.addEventListener("change", () => {
  pageOffset = 0;
  refreshFindings().catch((error) => window.alert(error.message));
});
showWaitingBtn.addEventListener("click", () => {
  filterSelect.value = "waiting";
  pageOffset = 0;
  refreshFindings().catch((error) => window.alert(error.message));
});
pagePrev.addEventListener("click", () => {
  pageOffset = Math.max(0, pageOffset - pageSize);
  refreshFindings().catch((error) => window.alert(error.message));
});
pageNext.addEventListener("click", () => {
  if (pageOffset + pageSize >= pageTotal) return;
  pageOffset += pageSize;
  refreshFindings().catch((error) => window.alert(error.message));
});

refreshAll().catch((error) => {
  progressLabel.textContent = `Unable to load verification: ${error.message}`;
});
setInterval(() => {
  pollStatus().catch((error) => console.error(`Verification status refresh failed: ${error.message}`));
}, 2500);
