const browserApi = (typeof browser !== 'undefined') ? browser : chrome;

let lastData = null;
let lastScoreResult = null;
let currentPlatform = 'facebook';
let savedSnapshotId = null;

const el = (id) => document.getElementById(id);

// ---- Analysis progress bar ----
// "Realistic" = it trickles toward the cap of the current phase and only
// jumps when a phase actually completes, so it never sits full while the
// slow network checks are still running.
const progress = { value: 0, cap: 0, timer: null, run: 0 };

function progressStart() {
  progress.run++;
  const wrap = el('progressWrap');
  const fill = el('progressFill');
  wrap.classList.remove('hidden');
  fill.style.opacity = '1';
  progress.value = 4;
  progress.cap = 35; // phase 1: injecting + running the in-page analyzer
  fill.style.width = '4%';
  clearInterval(progress.timer);
  progress.timer = setInterval(() => {
    progress.value += (progress.cap - progress.value) * 0.08;
    fill.style.width = progress.value.toFixed(1) + '%';
    // The pending Technical bar on the overview tracks the same trickle.
    const techFill = document.getElementById('techPendingFill');
    if (techFill) techFill.style.width = progress.value.toFixed(1) + '%';
  }, 150);
}

function progressPhase(cap) {
  progress.value = Math.max(progress.value, progress.cap);
  progress.cap = cap;
}

function progressDone() {
  if (!progress.timer) return; // nothing running (e.g. a result restored from the tab cache)
  clearInterval(progress.timer);
  progress.timer = null;
  const run = progress.run;
  const fill = el('progressFill');
  fill.style.width = '100%';
  setTimeout(() => { if (run === progress.run) fill.style.opacity = '0'; }, 350);
  setTimeout(() => {
    if (run !== progress.run) return; // a newer analysis owns the bar now
    el('progressWrap').classList.add('hidden');
    fill.style.width = '0';
  }, 2000);
}

// ---- Pending score ticker ----
// While the network checks run, the score deliberately starts below the
// provisional value and climbs 1 at a time: it reads as "still being earned"
// instead of flashing a number that is about to change. Colors (number, ring,
// header chip) track whatever band the displayed value is in.
const scoreTicker = { timer: null };

// Milliseconds per +1 tick. (Not related to progressDone's timeout, which
// only controls how long the finished progress bar lingers on screen.)
const SCORE_TICK_MS = 2000;

function paintTickingScore(shown) {
  el('scoreNumber').textContent = shown;
  el('scoreNumber').style.color = scoreColor(shown);
  el('scoreArc').style.stroke = scoreColor(shown);
  el('scoreChip').textContent = shown;
  el('scoreChip').style.background = scoreColor(shown);
}

function startScoreTicker(target) {
  stopScoreTicker();
  let shown = Math.max(1, target - 10);
  paintTickingScore(shown);
  scoreTicker.timer = setInterval(() => {
    if (shown >= target) return; // hold just under lock-in until data lands
    shown++;
    paintTickingScore(shown);
  }, SCORE_TICK_MS);
}

function stopScoreTicker() {
  clearInterval(scoreTicker.timer);
  scoreTicker.timer = null;
}

// Final flourish: one quick full revolution of the ring while the arc fills
// to the real score underneath it.
function lockInScore() {
  stopScoreTicker();
  const svg = document.querySelector('#tab-overview .score-circle');
  svg.classList.add('score-fast-spin');
  setTimeout(() => svg.classList.remove('score-fast-spin'), 650);
}

// ---- Page screenshot (overview hero) ----
// tabs.captureVisibleTab is a local browser API: the pixels go straight from
// the browser into this popup. The image lives in memory for this popup
// session only — it is never put on lastData, so it never reaches saved
// snapshots or exports (and their storage quota).
let heroGen = 0;
// A sharper copy of the same capture for the full-report banner, which is
// ~1200px wide rather than 500. Only written to storage when the user
// actually opens the report.
let reportShot = null;
// The banner currently shown, and the page (tab + URL) it was captured from.
let heroSrc = null;
let heroKey = null;

function setHeroState(state, src) {
  const hero = el('hero');
  const img = el('heroImg');
  if (state === 'ready') {
    // Flip to ready only once the image has decoded, so the shimmer hands
    // straight over to the fade-in instead of flashing an empty box.
    img.onload = () => { hero.dataset.state = 'ready'; };
    img.onerror = () => { hero.dataset.state = 'none'; };
    img.src = src;
  } else {
    hero.dataset.state = state;
  }
}

// A retina viewport can be ~3000px wide; the banner is 500px. Keep 2x for
// sharpness and drop the rest so the popup isn't holding a huge bitmap.
function downscaleImage(dataUrl, maxWidth) {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      if (img.naturalWidth <= maxWidth) { resolve(dataUrl); return; }
      const canvas = document.createElement('canvas');
      canvas.width = maxWidth;
      canvas.height = Math.round(img.naturalHeight * (maxWidth / img.naturalWidth));
      const ctx = canvas.getContext('2d');
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      resolve(canvas.toDataURL('image/jpeg', 0.85));
    };
    img.onerror = () => resolve(dataUrl);
    img.src = dataUrl;
  });
}

async function captureHero(tab) {
  const gen = ++heroGen;
  // Only a re-audit of the same page keeps the previous shot as a fallback
  // (Chrome rate-limits captures); another page always starts empty.
  const key = tab.id + ' ' + tab.url;
  if (heroKey !== key) { heroKey = key; heroSrc = null; reportShot = null; setHeroState('loading'); }
  const hadImage = el('hero').dataset.state === 'ready';
  if (!hadImage) setHeroState('loading');
  try {
    const raw = await browserApi.tabs.captureVisibleTab(tab.windowId, { format: 'jpeg', quality: 85 });
    const [src, big] = await Promise.all([downscaleImage(raw, 1000), downscaleImage(raw, 2000)]);
    if (gen !== heroGen) return; // a newer analysis started meanwhile
    reportShot = big;
    heroSrc = src;
    setHeroState('ready', src);
  } catch (err) {
    if (gen !== heroGen) return;
    if (!hadImage) reportShot = null;
    // Chrome rate-limits captures (~2/s), so a fast re-analyze can fail —
    // keep the previous shot of the same tab rather than dropping it.
    if (!hadImage) setHeroState('none');
  }
}

// ---- Sidebar: audited page vs. the page in front of you ----
// Scorly lives in the browser's side panel (Chrome) / sidebar (Firefox), so
// unlike a popup it stays open while the user switches tabs and navigates.
// The audit on screen stays put: nothing re-runs on its own. When the active
// tab shows a different page, a "Page changed" bar offers to audit it, and
// the topbar's Re-audit button always audits whatever tab is in front.
let panelWindowId = null;
let analyzeGen = 0;
let auditing = false;
let audited = null; // { tabId, url } of the result on screen
let autoAuditTabId = null; // first open on a still-loading tab: audit it once loaded

function activeTabQuery() {
  return panelWindowId != null
    ? { active: true, windowId: panelWindowId }
    : { active: true, currentWindow: true };
}

async function getActiveTab() {
  try { const [tab] = await browserApi.tabs.query(activeTabQuery()); return tab || null; } catch (e) { return null; }
}

// Hash-only changes (#section) are the same page as far as an audit goes.
function samePage(a, b) {
  return !!a && !!b && a.split('#')[0] === b.split('#')[0];
}

function shortUrl(url) {
  try { const u = new URL(url); return u.host + (u.pathname === '/' ? '' : u.pathname) + u.search; } catch (e) { return url; }
}

async function updatePageBar() {
  const bar = el('pageChangedBar');
  const tab = await getActiveTab();
  const hide = () => bar.classList.add('hidden');
  if (auditing || !tab || !tab.url) return hide();
  if (audited && audited.tabId === tab.id && samePage(audited.url, tab.url)) return hide();
  const restricted = scorlyIsRestrictedUrl(tab.url);
  // With nothing audited the error pane already explains a restricted page.
  if (restricted && !lastData) return hide();
  const btn = el('pageChangedBtn');
  bar.classList.remove('hidden');
  bar.dataset.kind = restricted ? 'restricted' : 'changed';
  el('pageChangedLabel').textContent = restricted ? "Can't audit this page" : (lastData ? 'Page changed' : 'Ready');
  el('pageChangedUrl').textContent = restricted ? '' : shortUrl(tab.url);
  el('pageChangedUrl').title = restricted ? '' : tab.url;
  btn.classList.toggle('hidden', restricted);
  btn.disabled = tab.status === 'loading';
  btn.textContent = tab.status === 'loading' ? 'Loading…' : 'Audit this page';
}

// Audits the page in the active tab. auto: the first audit when the panel
// opens, which waits for a still-loading page instead of reading it half-built.
async function analyzeActiveTab({ auto = false } = {}) {
  const gen = ++analyzeGen;
  const tab = await getActiveTab();
  if (gen !== analyzeGen) return;

  if (!tab || !tab.url || scorlyIsRestrictedUrl(tab.url)) {
    if (lastData) { updatePageBar(); return; } // keep the audit on screen
    stopScoreTicker();
    progressDone();
    showError("Scorly can't audit this page (browser-internal or store page). Open a regular web page, then press Audit.");
    return;
  }

  if (auto && tab.status === 'loading') {
    autoAuditTabId = tab.id;
    showLoading('Waiting for the page to finish loading…');
    return;
  }
  autoAuditTabId = null;

  auditing = true;
  audited = { tabId: tab.id, url: tab.url };
  el('pageChangedBar').classList.add('hidden');
  showLoading();
  progressStart();
  try {
    // Not awaited: the capture runs alongside the analysis and the banner
    // shimmers until it lands.
    captureHero(tab);

    // Two-phase render: paint everything the in-page analyzer returned the
    // moment it lands, while the origin checks (robots.txt, sitemap, favicon,
    // link targets) finish in the background and trigger a second render.
    // The audit is bound to tab.id, so it finishes even if the user switches
    // tabs meanwhile; only a newer audit supersedes it.
    const data = await scorlyAnalyzeTab(tab.id, {
      onPartial: (partial) => {
        if (gen !== analyzeGen) return;
        lastData = partial;
        savedSnapshotId = null;
        lastScoreResult = scorlyComputeScore(partial);
        renderAll(true);
        startScoreTicker(lastScoreResult.overallScore);
        setAnalysisPending(true); // no partial snapshots: wait for full data
        progressPhase(92); // phase 2: network checks, the slow part
      },
    });
    if (gen !== analyzeGen) return;
    lastData = data;
    savedSnapshotId = null;
    lastScoreResult = scorlyComputeScore(lastData);
    lockInScore();
    renderAll();
    setAnalysisPending(false);
    progressDone();
  } catch (err) {
    if (gen !== analyzeGen) return;
    stopScoreTicker();
    progressDone();
    showError('Error analyzing page: ' + (err && err.message ? err.message : String(err)));
  } finally {
    if (gen === analyzeGen) { auditing = false; updatePageBar(); }
  }
}

async function initPageWatch() {
  try { panelWindowId = (await browserApi.windows.getCurrent()).id; } catch (e) { /* fall back to currentWindow */ }
  let timer = null;
  // Debounced: a navigation fires several events (url, loading, complete).
  const refresh = () => { clearTimeout(timer); timer = setTimeout(updatePageBar, 150); };
  const inOurWindow = (windowId) => panelWindowId == null || windowId === panelWindowId;

  browserApi.tabs.onActivated.addListener(({ windowId }) => { if (inOurWindow(windowId)) refresh(); });
  browserApi.tabs.onUpdated.addListener((tabId, change, tab) => {
    if (!tab || !tab.active || !inOurWindow(tab.windowId)) return;
    if (change.status === 'complete' && tabId === autoAuditTabId) { analyzeActiveTab({ auto: true }); return; }
    if (change.url || change.status) refresh();
  });
  el('pageChangedBtn').addEventListener('click', () => analyzeActiveTab());
}

function showLoading(caption) {
  el('loadingCaption').textContent = caption || 'Reading page…';
  el('loadingState').classList.remove('hidden');
  el('errorState').classList.add('hidden');
  el('mainContent').classList.add('hidden');
}

function showError(msg) {
  el('loadingState').classList.add('hidden');
  el('mainContent').classList.add('hidden');
  el('errorState').classList.remove('hidden');
  el('errorText').textContent = msg;
}

// While origin/link checks are still in flight, a saved snapshot would be
// missing them — hold Save & Compare until the data is complete.
function setAnalysisPending(pending) {
  const save = el('saveSnapBtn');
  const compare = el('compareBtn');
  const report = el('reportBtn');
  save.disabled = pending;
  compare.disabled = pending;
  report.disabled = pending;
  report.title = pending
    ? 'Finishing link and origin checks…'
    : 'Open every detail for this page in a new tab, with export';
  save.title = pending
    ? 'Finishing link and origin checks…'
    : 'Store this page locally so you can diff it against another page later';
  compare.title = pending
    ? 'Finishing link and origin checks…'
    : 'Open the full comparison view in a new tab';
}

function showMain() {
  el('loadingState').classList.add('hidden');
  el('errorState').classList.add('hidden');
  el('mainContent').classList.remove('hidden');
}

function renderAll(pending) {
  showMain();
  el('pageUrl').textContent = lastData.url;
  el('localhostBadge').classList.toggle('hidden', !lastData.isLocalhost);

  renderOverview(lastData, lastScoreResult, { pending });
  renderInsightsTab(lastData, lastScoreResult, scorlyComputeAiInsights(lastData, lastScoreResult));
  renderMetaTab(lastData);
  renderContentTab(lastData, lastScoreResult);
  renderHeadingsTab(lastData, lastScoreResult);
  renderLinksTab(lastData);
  renderLinkListTab('internalContent', lastData.links.internalList, 'No internal links found.');
  renderLinkListTab('externalContent', lastData.links.externalList, 'No external links found.');
  renderImagesTab(lastData);
  renderSchemaTab(lastData, lastScoreResult);
  renderTechTab(lastData, lastScoreResult);
  renderPerfTab(lastData, lastScoreResult);
  renderSecurityTab(lastData, lastScoreResult);
  renderA11yTab(lastData, lastScoreResult);

  const ogData = renderOgTab(lastData);
  renderOgCard(currentPlatform, ogData);
}

function initTabs() {
  const strip = el('tabStrip');
  strip.addEventListener('click', (e) => {
    const btn = e.target.closest('.tab-btn');
    if (!btn) return;
    strip.querySelectorAll('.tab-btn').forEach((b) => b.classList.remove('active'));
    document.querySelectorAll('.tab-pane').forEach((p) => p.classList.remove('active'));
    btn.classList.add('active');
    el('tab-' + btn.dataset.tab).classList.add('active');
    btn.scrollIntoView({ inline: 'nearest', block: 'nearest' });
  });

  // The strip's scrollbar is hidden (it ate ~15% of the strip on Windows), so
  // let a plain mouse wheel scroll it horizontally like a trackpad would.
  strip.addEventListener('wheel', (e) => {
    if (Math.abs(e.deltaY) <= Math.abs(e.deltaX)) return;
    strip.scrollLeft += e.deltaY;
    e.preventDefault();
  }, { passive: false });
}

function initPlatformSwitch() {
  el('platformSwitch').addEventListener('click', (e) => {
    const btn = e.target.closest('.plat-btn');
    if (!btn) return;
    document.querySelectorAll('.plat-btn').forEach((b) => b.classList.remove('active'));
    btn.classList.add('active');
    currentPlatform = btn.dataset.plat;
    if (lastData) renderOgCard(currentPlatform, getOgPreviewData(lastData));
  });
}

function initCountTiles() {
  el('countRow').addEventListener('click', (e) => {
    const tile = e.target.closest('.count-tile');
    if (!tile) return;
    const target = el('overview-' + tile.dataset.target);
    if (target) target.scrollIntoView({ behavior: 'smooth', block: 'start' });
  });
}

// "Ask your AI to fix these" buttons and the AI Visibility breakdown bars
// are handled by scorlyInitPanelInteractions (render.js), shared with the
// full-report and compare views.
function initPanelInteractions() {
  scorlyInitPanelInteractions(() => (lastData ? { data: lastData, score: lastScoreResult } : null));
}

function initExportButtons() {
  el('exportJson').addEventListener('click', () => { if (lastData) exportJson(lastData, lastScoreResult); });
  el('exportMd').addEventListener('click', () => { if (lastData) exportMarkdown(lastData, lastScoreResult); });
  el('exportCsv').addEventListener('click', () => { if (lastData) exportCsv(lastData, lastScoreResult); });
  el('exportPdf').addEventListener('click', () => { if (lastData) exportPdf(lastData, lastScoreResult); });
}

function initTheme() {
  const saved = localStorage.getItem('scorly-theme');
  if (saved) document.documentElement.setAttribute('data-theme', saved);
  el('themeBtn').addEventListener('click', () => {
    const current = document.documentElement.getAttribute('data-theme') ||
      (window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light');
    const next = current === 'dark' ? 'light' : 'dark';
    document.documentElement.setAttribute('data-theme', next);
    localStorage.setItem('scorly-theme', next);
  });
}


// ---------------------------------------------------------------------------
// Compare
// ---------------------------------------------------------------------------

// The diff is far too wide for the sidebar, so the sidebar's job is only to
// capture a snapshot and hand off to compare.html in a full tab.
async function refreshSnapCount() {
  const list = await scorlyLoadSnapshots();
  el('snapCount').textContent = list.length
    ? `${list.length} saved`
    : '';
}

async function saveCurrentSnapshot() {
  if (!lastData) return null;
  if (savedSnapshotId) return savedSnapshotId;
  const snap = await scorlySaveSnapshot(lastData, { origin: 'tab' });
  savedSnapshotId = snap.id;
  await refreshSnapCount();
  return snap.id;
}

function flashCmpButton(btn, text) {
  const original = btn.textContent;
  btn.disabled = true;
  btn.textContent = text;
  setTimeout(() => { btn.textContent = original; btn.disabled = false; }, 1400);
}

function initCompare() {
  el('saveSnapBtn').addEventListener('click', async () => {
    const id = await saveCurrentSnapshot();
    if (id) flashCmpButton(el('saveSnapBtn'), 'Saved \u2713');
  });

  el('compareBtn').addEventListener('click', async () => {
    // Snapshot this page as side A on the way out, so the compare view opens
    // with one side already filled.
    const id = await saveCurrentSnapshot();
    const url = browserApi.runtime.getURL('compare/compare.html') + (id ? '?a=' + encodeURIComponent(id) : '');
    await browserApi.tabs.create({ url });
  });

  el('reportBtn').addEventListener('click', async () => {
    const id = await saveCurrentSnapshot();
    if (!id) return;
    if (reportShot) await scorlySaveShot(id, reportShot);
    await browserApi.tabs.create({ url: browserApi.runtime.getURL('compare/report.html') + '?snap=' + encodeURIComponent(id) });
  });

  refreshSnapCount();
}

// ---- AI-agent bridge (settings/agent.html) ----
// The topbar button opens the agent settings; its dot mirrors the status
// record the background worker keeps.
function initAgentButton() {
  // Passes the analyzed page along so the settings page can prefill the
  // URL in its "Ask your agent" prompt.
  const open = async (e) => {
    e.preventDefault();
    const page = lastData && /^https?:/i.test(lastData.url) ? '?url=' + encodeURIComponent(lastData.url) : '';
    await browserApi.tabs.create({ url: browserApi.runtime.getURL('settings/agent.html') + page });
  };
  el('agentBtn').addEventListener('click', open);
  el('aboutAgentRow').addEventListener('click', open);

  el('agentStopBtn').addEventListener('click', () => {
    el('agentStopBtn').disabled = true;
    browserApi.runtime.sendMessage({ type: 'scorly-agent-stop' }).catch(() => {});
  });

  const LABEL = { off: 'off', waiting: 'on, idle until an agent audits', connected: 'connected' };
  const paint = (settings, status) => {
    const state = !(settings && settings.enabled) ? 'off' : (status && status.state === 'connected' ? 'connected' : 'waiting');
    el('agentBtn').dataset.state = state;
    el('agentBtn').title = 'AI agents (MCP / CLI): ' + LABEL[state];

    // The strip exists only while an agent's bridge is open, with a way to
    // close it there and then.
    const strip = el('agentStrip');
    strip.classList.toggle('hidden', state !== 'connected');
    if (state !== 'connected') { el('agentStopBtn').disabled = false; return; }
    const apps = Array.from(new Set((status.agents || []).map(scorlyAgentAppName)));
    strip.dataset.busy = String(!!status.busy);
    el('agentStripText').textContent = status.busy
      ? 'Agent auditing ' + status.busy
      : 'Agent bridge open' + (apps.length ? ' · ' + apps.join(', ') : '');
    if (apps.length) el('aboutAgentSub').textContent = 'Connected: ' + apps.join(', ');
  };
  browserApi.storage.local.get(['scorly-agent-settings', 'scorly-agent-status']).then((s) => {
    paint(s['scorly-agent-settings'], s['scorly-agent-status']);
    // Opening the popup is a good moment to retry instead of waiting for
    // the background worker's next 30-second alarm.
    if (s['scorly-agent-settings'] && s['scorly-agent-settings'].enabled) {
      browserApi.runtime.sendMessage({ type: 'scorly-agent-reconnect' }).catch(() => {});
    }
  });
  browserApi.storage.onChanged.addListener((changes, area) => {
    if (area !== 'local' || !(changes['scorly-agent-status'] || changes['scorly-agent-settings'])) return;
    browserApi.storage.local.get(['scorly-agent-settings', 'scorly-agent-status'])
      .then((s) => paint(s['scorly-agent-settings'], s['scorly-agent-status']));
  });
}

document.addEventListener('DOMContentLoaded', () => {
  // Version read from the manifest at runtime, so the About tab can't drift
  // from what is actually installed.
  try { el('aboutVersion').textContent = 'v' + browserApi.runtime.getManifest().version; } catch (e) { /* ignore */ }
  initTabs();
  initPlatformSwitch();
  initCountTiles();
  initPanelInteractions();
  initExportButtons();
  initTheme();
  initCompare();
  initAgentButton();
  el('refreshBtn').addEventListener('click', () => analyzeActiveTab());
  initPageWatch().then(() => analyzeActiveTab({ auto: true }));
});
