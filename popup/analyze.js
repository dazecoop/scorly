// Shared page-analysis step, used by both the popup (active tab) and the
// compare view (a URL loaded in a background tab) so the two capture paths
// cannot drift apart and produce falsely different results.

const scorlyBrowser = (typeof browser !== 'undefined') ? browser : chrome;

function scorlyIsRestrictedUrl(url) {
  return /^(chrome|chrome-extension|edge|about|moz-extension|view-source|devtools):/i.test(url) ||
    /^https:\/\/chrome\.google\.com\/webstore/.test(url) ||
    /^https:\/\/addons\.mozilla\.org/.test(url);
}

async function scorlyFetchOk(url, ms) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), ms);
  try {
    const res = await fetch(url, { signal: ctrl.signal, cache: 'no-store' });
    return res.ok;
  } catch (e) {
    return false;
  } finally {
    clearTimeout(timer);
  }
}

// Fetches a small text file and returns its body (or null). Used for
// robots.txt so the AI-crawler rules can be parsed from the same request
// that already proves the file exists.
async function scorlyFetchText(url, ms, maxBytes = 100000) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), ms);
  try {
    const res = await fetch(url, { signal: ctrl.signal, cache: 'no-store' });
    if (!res.ok) return null;
    const text = await res.text();
    return text.slice(0, maxBytes);
  } catch (e) {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

// The AI assistant/training crawlers worth knowing about. A site that blocks
// them in robots.txt is (deliberately or not) invisible to the AI answer
// engines that increasingly send traffic.
const SCORLY_AI_BOTS = [
  { bot: 'GPTBot', engine: 'ChatGPT (training)' },
  { bot: 'OAI-SearchBot', engine: 'ChatGPT Search' },
  { bot: 'ChatGPT-User', engine: 'ChatGPT (browsing)' },
  { bot: 'ClaudeBot', engine: 'Claude' },
  { bot: 'anthropic-ai', engine: 'Claude (training)' },
  { bot: 'PerplexityBot', engine: 'Perplexity' },
  { bot: 'Google-Extended', engine: 'Gemini (training)' },
  { bot: 'CCBot', engine: 'Common Crawl' },
];

// Minimal robots.txt group parser: for each AI bot, is "/" disallowed under
// its own user-agent group or under *? (Longest-match rules and wildcards
// beyond a bare "Disallow: /" are out of scope — the blanket block is the
// pattern that actually occurs in the wild.)
function scorlyParseAiBotAccess(robotsText) {
  if (!robotsText) return SCORLY_AI_BOTS.map((b) => ({ ...b, allowed: true, explicit: false }));
  const groups = []; // { agents: [..], disallowAll, allowAll }
  let current = null;
  robotsText.split(/\r?\n/).forEach((line) => {
    const clean = line.replace(/#.*$/, '').trim();
    const m = clean.match(/^([a-z-]+)\s*:\s*(.*)$/i);
    if (!m) return;
    const key = m[1].toLowerCase();
    const val = m[2].trim();
    if (key === 'user-agent') {
      // Consecutive user-agent lines share one group; any other directive closes it.
      if (!current || current.closed) { current = { agents: [], disallowAll: false, allowAll: false, closed: false }; groups.push(current); }
      current.agents.push(val.toLowerCase());
    } else if (current) {
      if (key === 'disallow' && (val === '/' || val === '/*')) current.disallowAll = true;
      if (key === 'allow' && val === '/') current.allowAll = true;
      current.closed = true;
    }
  });
  return SCORLY_AI_BOTS.map((b) => {
    const name = b.bot.toLowerCase();
    const own = groups.filter((g) => g.agents.includes(name));
    const star = groups.filter((g) => g.agents.includes('*'));
    const pick = own.length ? own : star;
    const blocked = pick.some((g) => g.disallowAll) && !pick.some((g) => g.allowAll);
    return { ...b, allowed: !blocked, explicit: own.length > 0 };
  });
}

// Does robots.txt let Googlebot crawl this exact URL? Google's matching:
// the most specific user-agent group (googlebot, else *), then the longest
// matching Allow/Disallow path wins, Allow on a tie; * and $ wildcards.
// Returns { blocked, rule, agent } or null without a robots.txt.
function scorlyRobotsPathRule(robotsText, pageUrl) {
  if (robotsText == null) return null;
  let path;
  try { const u = new URL(pageUrl); path = u.pathname + u.search; } catch (e) { return null; }
  const groups = [];
  let current = null;
  robotsText.split(/\r?\n/).forEach((line) => {
    const clean = line.replace(/#.*$/, '').trim();
    const m = clean.match(/^([a-z-]+)\s*:\s*(.*)$/i);
    if (!m) return;
    const key = m[1].toLowerCase();
    const val = m[2].trim();
    if (key === 'user-agent') {
      if (!current || current.closed) { current = { agents: [], rules: [], closed: false }; groups.push(current); }
      current.agents.push(val.toLowerCase());
    } else if (current && (key === 'allow' || key === 'disallow')) {
      current.closed = true;
      if (val) current.rules.push({ allow: key === 'allow', path: val });
    } else if (current) {
      current.closed = true;
    }
  });
  let agent = 'googlebot';
  let pick = groups.filter((g) => g.agents.includes('googlebot'));
  if (!pick.length) { agent = '*'; pick = groups.filter((g) => g.agents.includes('*')); }
  const rules = pick.flatMap((g) => g.rules);
  const toRe = (p) => new RegExp('^' + p.replace(/[.+?^{}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*').replace(/\\\$$|\$$/, '$'));
  let best = null;
  rules.forEach((r) => {
    let re;
    try { re = toRe(r.path); } catch (e) { return; }
    if (!re.test(path)) return;
    if (!best || r.path.length > best.path.length || (r.path.length === best.path.length && r.allow && !best.allow)) best = r;
  });
  return { blocked: !!(best && !best.allow), rule: best ? (best.allow ? 'Allow: ' : 'Disallow: ') + best.path : null, agent };
}

function scorlyCheckFavicon(url) {
  if (!url) return Promise.resolve(false);
  // No Image() in the agent bridge's service worker or the Node CLI — a
  // plain request answers the same question there.
  if (typeof Image === 'undefined') return scorlyFetchOk(url, 2500);
  return new Promise((resolve) => {
    const img = new Image();
    const timer = setTimeout(() => resolve(false), 2500);
    img.onload = () => { clearTimeout(timer); resolve(true); };
    img.onerror = () => { clearTimeout(timer); resolve(false); };
    img.src = url;
  });
}

// ---- Redirect hops ----
// fetch() follows redirects without saying how (301? 302? how many?). In the
// extension a webRequest observer records every hop of the extension's own
// requests (tabId -1: never the user's tabs), keyed by the URL that
// redirected. Observe-only: nothing is blocked or changed. In Node (the
// agent CLI/MCP engine) there is no webRequest, but fetch's redirect:'manual'
// returns the real 3xx there, so the hops are walked by hand instead.
const scorlyRedirectLog = (() => {
  try {
    const wr = scorlyBrowser && scorlyBrowser.webRequest;
    if (!wr || !wr.onBeforeRedirect) return null;
    const log = new Map();
    wr.onBeforeRedirect.addListener((d) => {
      log.set(d.url, { status: d.statusCode, to: d.redirectUrl });
      if (log.size > 3000) log.delete(log.keys().next().value);
    }, { urls: ['<all_urls>'], tabId: -1 });
    return log;
  } catch (e) {
    return null;
  }
})();
const SCORLY_MANUAL_REDIRECTS = !scorlyRedirectLog && typeof document === 'undefined' && typeof importScripts !== 'function';

// fetch() plus the redirect chain it went through: { res, hops: [{ url, status }] }.
async function scorlyFetchTraced(url, init) {
  if (SCORLY_MANUAL_REDIRECTS) {
    const hops = [];
    let cur = url;
    for (let i = 0; i < 10; i++) {
      const res = await fetch(cur, { ...init, redirect: 'manual' });
      const loc = res.status >= 300 && res.status < 400 ? res.headers.get('location') : null;
      if (!loc) return { res, hops };
      try { if (res.body) await res.body.cancel(); } catch (e) { /* ignore */ }
      hops.push({ url: cur, status: res.status });
      cur = new URL(loc, cur).href;
    }
    throw new Error('redirect loop');
  }
  const res = await fetch(url, init);
  const hops = [];
  if (res.redirected && scorlyRedirectLog) {
    // The webRequest event and the response race over IPC; give it a beat.
    if (!scorlyRedirectLog.has(url)) await new Promise((r) => setTimeout(r, 40));
    let cur = url;
    while (scorlyRedirectLog.has(cur) && hops.length < 10) {
      const h = scorlyRedirectLog.get(cur);
      hops.push({ url: cur, status: h.status });
      cur = h.to;
    }
  }
  return { res, hops };
}

// Fetches one URL and reports its final status and any redirect hops. HEAD
// first to avoid downloading bodies; GET fallback for servers that reject
// HEAD (405/501). Requests go only to the site being analyzed, without
// cookies, so they see the page as an anonymous visitor (and crawler) would.
async function scorlyFetchStatus(url, ms) {
  const attempt = async (method) => {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), ms);
    try {
      const { res, hops } = await scorlyFetchTraced(url, { method, signal: ctrl.signal, cache: 'no-store', credentials: 'omit' });
      // Only the status matters — stop the body download a GET would start.
      try { if (res.body) await res.body.cancel(); } catch (e) { /* ignore */ }
      const finalUrl = res.url || (hops.length ? null : url);
      return {
        url,
        status: res.status,
        ok: res.ok,
        redirectedTo: (res.redirected || hops.length) ? (finalUrl || url) : null,
        ...(hops.length ? { hops } : {}),
      };
    } finally {
      clearTimeout(timer);
    }
  };
  try {
    const result = await attempt('HEAD');
    // Redirect/tracking endpoints (e.g. affiliate "via=lander" links) often
    // only implement GET and return a non-2xx to HEAD even though a real
    // browser's GET navigation succeeds — don't trust a failing HEAD alone.
    if (!result.ok) return await attempt('GET');
    return result;
  } catch (e) {
    try { return await attempt('GET'); } catch (e2) {
      return { url, status: null, ok: false, redirectedTo: null, error: true };
    }
  }
}

// Same site = same registrable domain, near enough: example.com, www.example.com
// and shop.example.com count; example.co.uk vs other.co.uk do not. Keeps the
// follow-up checks (canonical, hreflang, sitemaps) on the site being audited.
function scorlySiteKey(host) {
  const parts = String(host || '').toLowerCase().replace(/\.$/, '').split('.');
  if (parts.length <= 2) return parts.join('.');
  const sld = parts[parts.length - 2];
  const tld = parts[parts.length - 1];
  const take = (tld.length === 2 && sld.length <= 3) ? 3 : 2; // co.uk, com.au, ...
  return parts.slice(-take).join('.');
}
function scorlySameSite(a, b) {
  try { return scorlySiteKey(new URL(a).hostname) === scorlySiteKey(new URL(b).hostname); } catch (e) { return false; }
}

// "/page", "/page/", "/page#x" and "HTTPS://Host/page" are the same URL for
// every comparison Scorly makes.
function scorlyNormUrl(u) {
  try {
    const x = new URL(u);
    x.hash = '';
    return (x.protocol + '//' + x.host.toLowerCase() + x.pathname.replace(/\/+$/, '') + x.search);
  } catch (e) {
    return String(u || '').split('#')[0].replace(/\/+$/, '').toLowerCase();
  }
}

function scorlyDecodeEntities(s) {
  return String(s).replace(/&amp;/g, '&').replace(/&#0*38;/g, '&').replace(/&quot;/g, '"').replace(/&#0*39;|&apos;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>');
}

// Attributes of one raw tag, e.g. '<link rel="alternate" hreflang=de href=/de>'.
function scorlyTagAttrs(tag) {
  const attrs = {};
  const re = /([a-zA-Z_:][-a-zA-Z0-9_:.]*)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+))/g;
  let m;
  while ((m = re.exec(tag))) attrs[m[1].toLowerCase()] = scorlyDecodeEntities(m[2] != null ? m[2] : m[3] != null ? m[3] : m[4]);
  return attrs;
}

// GETs an HTML page anonymously with its redirect chain, X-Robots-Tag and
// the first chunk of markup: the shared read behind the canonical-target and
// hreflang-return checks.
async function scorlyFetchPage(url, ms, maxBytes = 400000) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), ms);
  try {
    const { res, hops } = await scorlyFetchTraced(url, { signal: ctrl.signal, cache: 'no-store', credentials: 'omit' });
    let html = '';
    try { html = (await res.text()).slice(0, maxBytes); } catch (e) { /* ignore */ }
    return { url, status: res.status, ok: res.ok, hops, finalUrl: res.url || url, xRobotsTag: res.headers.get('x-robots-tag'), html };
  } catch (e) {
    return { url, status: null, ok: false, hops: [], error: true, html: '' };
  } finally {
    clearTimeout(timer);
  }
}

function scorlyHtmlNoindex(html) {
  const head = String(html || '').slice(0, 200000);
  const tags = head.match(/<meta\b[^>]*>/gi) || [];
  return tags.some((t) => {
    const a = scorlyTagAttrs(t);
    return /^(robots|googlebot)$/i.test(a.name || '') && /\bnoindex\b|\bnone\b/i.test(a.content || '');
  });
}

// Checks whether the alternate www/non-www host for this domain redirects to
// the canonical host — the classic setup where both subdomains serve
// identical content with no redirect, which search engines treat as
// duplicate content. Returns null when there's no www/bare-domain pair to
// check (localhost, bare IPs, or a subdomain other than www).
async function scorlyCheckWwwRedirect(url, ms) {
  let u;
  try { u = new URL(url); } catch (e) { return null; }
  const host = u.hostname;
  const isWww = host.startsWith('www.');
  if (!isWww && host.split('.').length > 2) return null;
  if (!isWww && !/\./.test(host)) return null; // localhost, bare hostnames
  const altHost = isWww ? host.slice(4) : 'www.' + host;
  const altUrl = u.protocol + '//' + altHost + '/';

  let result;
  try {
    result = await scorlyFetchStatus(altUrl, ms);
  } catch (e) {
    return null;
  }
  if (!result.ok) return { checked: true, altHost, duplicate: false, unreachable: true };

  let redirectsToCanonical = false;
  if (result.redirectedTo) {
    try { redirectsToCanonical = new URL(result.redirectedTo).hostname === host; } catch (e) { /* ignore */ }
  }
  return { checked: true, altHost, duplicate: !redirectsToCanonical, unreachable: false };
}

// Reads a few security-relevant response headers that page-context JS can
// never see (document/location expose no header API), plus the HTML as it
// was actually served. A second request to the same URL — cheap, and the
// only way to get at this data from an extension.
//
// The served markup matters on its own: the in-page analyzer reads the DOM
// *after* JavaScript has run, so a client-rendered app looks fully populated
// to it while a crawler that does not execute scripts sees whatever is in
// this response. Comparing the two is the only way to tell the difference,
// and it is the single most consequential trait of a generated SPA.
async function scorlyFetchServedDocument(url, ms, maxBytes = 600000) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), ms);
  try {
    const res = await fetch(url, { signal: ctrl.signal, cache: 'no-store' });
    let html = '';
    try { html = (await res.text()).slice(0, maxBytes); } catch (e) { /* ignore */ }
    return {
      status: res.status,
      links: scorlyServedLinks(html, res.url || url),
      truncated: html.length >= maxBytes,
      headers: {
        hsts: res.headers.get('strict-transport-security'),
        csp: res.headers.get('content-security-policy'),
        xContentTypeOptions: res.headers.get('x-content-type-options'),
        xFrameOptions: res.headers.get('x-frame-options'),
        referrerPolicy: res.headers.get('referrer-policy'),
        permissionsPolicy: res.headers.get('permissions-policy'),
        // Indexing directives and a canonical can also arrive as headers,
        // where no amount of reading the DOM will find them.
        xRobotsTag: res.headers.get('x-robots-tag'),
        linkCanonical: (() => {
          const link = res.headers.get('link') || '';
          const m = link.match(/<([^>]+)>\s*;[^,]*rel="?canonical"?/i);
          if (!m) return null;
          try { return new URL(m[1], url).href; } catch (e) { return m[1]; }
        })(),
      },
      served: scorlyDescribeServedHtml(html, res),
    };
  } catch (e) {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

// Every <a href> in the served HTML, resolved and without #fragment — what a
// crawler that does not run JavaScript can follow.
function scorlyServedLinks(html, baseUrl) {
  const out = new Set();
  if (!html) return [];
  // Script/template bodies often hold markup strings ('<a href=…>') that are
  // only links once JavaScript inserts them — exactly what this must not count.
  const tags = html.replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<script\b[\s\S]*?<\/script>/gi, ' ')
    .replace(/<template\b[\s\S]*?<\/template>/gi, ' ')
    .match(/<a\b[^>]*>/gi) || [];
  for (const t of tags) {
    const href = (scorlyTagAttrs(t).href || '').trim();
    if (!href || /^(mailto:|tel:|javascript:|#)/i.test(href)) continue;
    try { const u = new URL(href, baseUrl); u.hash = ''; out.add(u.href); } catch (e) { /* ignore */ }
    if (out.size >= 3000) break;
  }
  return Array.from(out);
}

// Links the rendered page has that the served HTML does not: injected by
// JavaScript, so only crawlers that render (Google, on a later pass) see them.
function scorlyCompareJsLinks(data, served) {
  if (!served || !served.links) return null;
  const servedSet = new Set(served.links);
  const seen = new Set();
  const rendered = [];
  [...((data.links && data.links.internalList) || []), ...((data.links && data.links.externalList) || [])].forEach((l) => {
    let key;
    try { const u = new URL(l.href); u.hash = ''; key = u.href; } catch (e) { return; }
    if (seen.has(key)) return;
    seen.add(key);
    rendered.push({ href: key, text: l.text || '' });
  });
  const jsOnly = rendered.filter((l) => !servedSet.has(l.href));
  return { served: servedSet.size, rendered: rendered.length, count: jsOnly.length, list: jsOnly.slice(0, 40), truncated: !!served.truncated };
}

// Strips the served HTML down to the text and metadata a non-executing
// crawler would come away with. Tag-stripping with regexes is crude, but it
// only has to produce a word count that is right to within a few percent —
// the question being asked is "nearly nothing, or a real page?".
function scorlyDescribeServedHtml(html, res) {
  if (!html) return null;
  const head = html.slice(0, 200000);
  const stripped = html
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<template[\s\S]*?<\/template>/gi, ' ')
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&(?:nbsp|amp|lt|gt|quot|#\d+);/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  const generatorMatch = head.match(/<meta[^>]+name=["']generator["'][^>]+content=["']([^"']+)["']/i) ||
    head.match(/<meta[^>]+content=["']([^"']+)["'][^>]+name=["']generator["']/i);
  // Deployment platform, from the headers only a server can set.
  const platform = (() => {
    const h = (n) => { try { return res.headers.get(n); } catch (e) { return null; } };
    if (h('x-vercel-id') || h('x-vercel-cache')) return 'Vercel';
    if (h('x-nf-request-id')) return 'Netlify';
    if (h('x-railway-request-id')) return 'Railway';
    if (/cloudflare/i.test(h('server') || '')) return 'Cloudflare';
    if (/^Fly/i.test(h('server') || '')) return 'Fly.io';
    if (h('x-render-origin-server')) return 'Render';
    return h('server') || null;
  })();
  return {
    bytes: html.length,
    words: stripped ? stripped.split(/\s+/).filter(Boolean).length : 0,
    generator: generatorMatch ? generatorMatch[1].slice(0, 120) : null,
    platform,
    poweredBy: (() => { try { return res.headers.get('x-powered-by'); } catch (e) { return null; } })(),
    hasH1: /<h1[\s>]/i.test(html),
    titleLength: (() => { const m = head.match(/<title[^>]*>([\s\S]*?)<\/title>/i); return m ? m[1].trim().length : 0; })(),
    rootOnly: /<(?:div|main)[^>]+id=["'](?:root|app|__next|__nuxt)["'][^>]*>\s*<\/(?:div|main)>/i.test(html),
  };
}

// Does the site serve a real 404 for a URL that cannot exist? A 200 here
// (soft 404) means search engines may index junk URLs; a tiny default body
// means users hitting a dead link get a bare server error page.
async function scorlyCheck404Page(origin, ms) {
  const probe = origin + '/scorly-404-probe-' + Math.random().toString(36).slice(2, 10);
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), ms);
  try {
    const res = await fetch(probe, { signal: ctrl.signal, cache: 'no-store' });
    let bodyLength = 0;
    try { bodyLength = (await res.text()).length; } catch (e) { /* ignore */ }
    return { status: res.status, soft404: res.ok, custom: bodyLength > 1500, bodyLength };
  } catch (e) {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

// Samples the page's heaviest same-origin static assets and re-requests
// them to read caching headers and spot unminified JS/CSS — the only way to
// see response headers/bodies from an extension. Bounded like the link
// checker: a handful of requests, all to the site being analyzed.
async function scorlyCheckAssets(data, { maxAssets = 8, perRequestMs = 4000 } = {}) {
  const sameOrigin = (data.resources || []).filter((r) => {
    try { return new URL(r.url).hostname === data.hostname && r.type !== 'document'; } catch (e) { return false; }
  });
  const isStatic = (u) => /\.(js|mjs|css|png|jpe?g|webp|avif|gif|svg|woff2?)(\?|$)/i.test(u);
  const targets = sameOrigin
    .filter((r) => isStatic(r.url))
    .sort((a, b) => (b.transferSize || 0) - (a.transferSize || 0))
    .slice(0, maxAssets);
  if (!targets.length) return null;

  const results = [];
  for (const r of targets) {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), perRequestMs);
    try {
      const isCode = /\.(js|mjs|css)(\?|$)/i.test(r.url);
      const res = await fetch(r.url, { signal: ctrl.signal, cache: 'force-cache' });
      const cacheControl = res.headers.get('cache-control');
      const expires = res.headers.get('expires');
      // "Cacheable" = any positive caching signal; no-store/no-cache/max-age=0
      // or no header at all means every repeat visitor re-downloads it.
      const cacheable = cacheControl
        ? !/no-store|no-cache|max-age=0(?!\d)/i.test(cacheControl) && /max-age=[1-9]|immutable|public/i.test(cacheControl)
        : !!expires;
      let minified = null;
      if (isCode) {
        const text = (await res.text()).slice(0, 200000);
        if (text.length > 2500) {
          const lines = text.split('\n');
          const avgLine = text.length / lines.length;
          // Minified code has very long lines; hand-written code averages <200 chars.
          minified = avgLine > 250;
        }
      } else {
        try { if (res.body) await res.body.cancel(); } catch (e) { /* ignore */ }
      }
      results.push({ url: r.url, kind: isCode ? (/\.css/i.test(r.url) ? 'css' : 'js') : 'asset', cacheControl, cacheable, minified });
    } catch (e) {
      /* unreachable asset — skip rather than guess */
    } finally {
      clearTimeout(timer);
    }
  }
  if (!results.length) return null;
  const code = results.filter((x) => x.minified !== null);
  return {
    checked: results.length,
    uncached: results.filter((x) => !x.cacheable).length,
    uncachedList: results.filter((x) => !x.cacheable).map((x) => x.url),
    codeChecked: code.length,
    unminified: code.filter((x) => !x.minified).length,
    unminifiedList: code.filter((x) => !x.minified).map((x) => x.url),
  };
}

// Reads a sitemap file (plain or .gz) and returns its text, or null.
async function scorlyFetchSitemapText(url, ms, maxBytes = 10000000) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), ms);
  try {
    const res = await fetch(url, { signal: ctrl.signal, cache: 'no-store', credentials: 'omit' });
    if (!res.ok) return null;
    const type = res.headers.get('content-type') || '';
    if ((/\.gz(\?|$)/i.test(url) || /gzip/i.test(type)) && typeof DecompressionStream !== 'undefined' && typeof Response !== 'undefined' && res.body) {
      try { return (await new Response(res.body.pipeThrough(new DecompressionStream('gzip'))).text()).slice(0, maxBytes); } catch (e) { /* served already decoded */ }
      return null;
    }
    return (await res.text()).slice(0, maxBytes);
  } catch (e) {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

// Is this page in the site's XML sitemap? Sitemaps come from robots.txt's
// Sitemap: lines, else /sitemap.xml and /sitemap_index.xml; sitemap indexes
// are followed. Bounded: 15 files, 20 seconds, same site only.
//   state: 'listed' (exact URL), 'variant' (only a different spelling:
//   slash, http/https, www, case), 'missing', or 'none' (no sitemap found).
//   partial: not every sitemap file could be read, so 'missing' is a maybe.
async function scorlyCheckSitemapListing(data, robotsText, { maxFiles = 15, budgetMs = 20000 } = {}) {
  let origin;
  try { origin = new URL(data.url).origin; } catch (e) { return null; }
  const target = (data.canonical && /^https?:/i.test(data.canonical) ? data.canonical : data.url).split('#')[0];
  const fromRobots = (robotsText || '').split(/\r?\n/)
    .map((l) => l.replace(/#.*$/, '').match(/^\s*sitemap\s*:\s*(\S+)/i))
    .filter(Boolean).map((m) => m[1]).filter((u) => scorlySameSite(u, data.url));
  const queue = fromRobots.length ? fromRobots : [origin + '/sitemap.xml', origin + '/sitemap_index.xml'];
  const started = Date.now();
  const seen = new Set();
  const read = [];
  let failed = 0;
  let variant = null;
  // Loose key: no protocol, no www, no trailing slash, case-insensitive.
  const loose = (u) => scorlyNormUrl(u).replace(/^https?:\/\/(www\.)?/, '').toLowerCase();
  const targetLoose = loose(target);
  while (queue.length && read.length + failed < maxFiles && Date.now() - started < budgetMs) {
    const url = queue.shift();
    if (seen.has(url)) continue;
    seen.add(url);
    const xml = await scorlyFetchSitemapText(url, 8000);
    if (xml == null || !/<(urlset|sitemapindex)\b/i.test(xml)) {
      // The fallback guesses are allowed to not exist.
      if (fromRobots.length) failed++;
      continue;
    }
    read.push(url);
    const locs = (xml.match(/<loc>\s*([^<]+?)\s*<\/loc>/gi) || []).map((l) => scorlyDecodeEntities(l.replace(/<\/?loc>/gi, '').trim()));
    if (/<sitemapindex\b/i.test(xml)) {
      locs.filter((u) => scorlySameSite(u, data.url)).forEach((u) => { if (!seen.has(u)) queue.push(u); });
      continue;
    }
    for (const loc of locs) {
      if (loc === target) return { state: 'listed', sitemap: url, read: read.length, target };
      if (!variant && loose(loc) === targetLoose) variant = { loc, sitemap: url };
    }
  }
  const partial = failed > 0 || queue.some((u) => !seen.has(u));
  if (variant) return { state: 'variant', sitemap: variant.sitemap, listedAs: variant.loc, read: read.length, target, partial };
  if (!read.length) return { state: 'none', target, partial };
  return { state: 'missing', read: read.length, target, partial };
}

// Where does a canonical pointing elsewhere actually lead? A canonical to a
// 404, a redirect or a noindex page is ignored by Google (or worse, drops
// both pages). Same-site targets only; self-canonicals need no request.
async function scorlyCheckCanonicalTarget(data, ms = 6000) {
  const c = data.canonical;
  if (!c || !/^https?:/i.test(c)) return null;
  if (scorlyNormUrl(c) === scorlyNormUrl(data.url)) return { self: true, url: c };
  if (!scorlySameSite(c, data.url)) return { url: c, crossSite: true };
  const page = await scorlyFetchPage(c, ms);
  return {
    url: c,
    status: page.status,
    ok: page.ok,
    error: !!page.error,
    hops: page.hops,
    finalUrl: page.finalUrl,
    noindex: page.ok ? (/\bnoindex\b|\bnone\b/i.test(page.xRobotsTag || '') || scorlyHtmlNoindex(page.html)) : false,
  };
}

// hreflang only counts when it's mutual: every alternate must list this page
// back. Fetches each same-site alternate (max 12) and reads its served
// <link rel="alternate" hreflang> tags.
async function scorlyCheckHreflangReturn(data, { max = 12, ms = 6000 } = {}) {
  const hl = data.hreflangs || [];
  if (!hl.length) return null;
  const self = new Set([scorlyNormUrl(data.url), data.canonical ? scorlyNormUrl(data.canonical) : null].filter(Boolean));
  const seen = new Set();
  const targets = [];
  hl.forEach((h) => {
    if (!h.href) return;
    const key = scorlyNormUrl(h.href);
    if (self.has(key) || seen.has(key)) return;
    seen.add(key);
    targets.push(h);
  });
  if (!targets.length) return { checked: 0, list: [] };
  const list = await Promise.all(targets.slice(0, max).map(async (h) => {
    if (!scorlySameSite(h.href, data.url)) return { lang: h.lang, href: h.href, crossSite: true };
    const page = await scorlyFetchPage(h.href, ms);
    if (!page.ok) return { lang: h.lang, href: h.href, status: page.status, ok: false, hops: page.hops };
    const links = (page.html.match(/<link\b[^>]*>/gi) || []).map(scorlyTagAttrs)
      .filter((a) => /\balternate\b/i.test(a.rel || '') && a.hreflang && a.href);
    const returns = links.some((a) => { try { return self.has(scorlyNormUrl(new URL(a.href, page.finalUrl).href)); } catch (e) { return false; } });
    return { lang: h.lang, href: h.href, status: page.status, ok: true, hops: page.hops, returns, alternates: links.length };
  }));
  return { checked: list.filter((x) => !x.crossSite).length, skipped: Math.max(0, targets.length - max), list };
}

// Checks that every internal link on the page actually resolves. Bounded so a
// link-heavy page can't stall the analysis: 60 unique targets, 6 at a time,
// and anything still unchecked when the time budget runs out is skipped
// rather than reported as broken.
async function scorlyCheckInternalLinks(data, { max = 60, concurrency = 6, perRequestMs = 4000, budgetMs = 10000 } = {}) {
  const seen = new Set();
  const targets = [];
  ((data.links && data.links.internalList) || []).forEach((l) => {
    if (!l.href || seen.has(l.href) || targets.length >= max) return;
    seen.add(l.href);
    targets.push(l.href);
  });
  if (!targets.length) return null;

  const started = Date.now();
  const results = [];
  let next = 0;
  async function worker() {
    while (next < targets.length) {
      const url = targets[next++];
      if (Date.now() - started > budgetMs) {
        results.push({ url, status: null, ok: null, redirectedTo: null, skipped: true });
        continue;
      }
      results.push(await scorlyFetchStatus(url, perRequestMs));
    }
  }
  await Promise.all(Array.from({ length: concurrency }, worker));

  const checked = results.filter((r) => !r.skipped);
  return {
    total: targets.length,
    checked: checked.length,
    broken: checked.filter((r) => !r.ok).length,
    redirected: checked.filter((r) => r.ok && r.redirectedTo).length,
    // Hop status codes over all redirected links, e.g. { 301: 4, 302: 1 }.
    redirectCodes: checked.reduce((acc, r) => { (r.hops || []).forEach((h) => { acc[h.status] = (acc[h.status] || 0) + 1; }); return acc; }, {}),
    list: results,
  };
}

// Runs the in-page analyzer in `tabId` and adds the few facts that can only be
// checked from outside the page (origin-level files, favicon reachability,
// internal link targets).
//
// `onPartial` (optional) fires as soon as the in-page read is done — before
// the network checks, which on a slow site dominate the wait. The popup uses
// it to paint everything it already knows; robotsTxt / sitemapXml /
// faviconOk / linkCheck are still undefined at that point and fill in on the
// final return (same object, mutated).
async function scorlyAnalyzeTab(tabId, { onPartial } = {}) {
  const results = await scorlyBrowser.scripting.executeScript({
    target: { tabId },
    func: scorlyInPageAnalyze,
  });
  const data = results && results[0] && results[0].result;
  if (!data) throw new Error('Could not read page content.');
  if (onPartial) {
    try { onPartial(data); } catch (e) { /* rendering must not kill analysis */ }
  }
  return scorlyCompleteAnalysis(data);
}

// The network half of an analysis: everything after the in-page read. Split
// out so the Node CLI / MCP server (agent/engine.js), which reads the page
// through Puppeteer instead of executeScript, runs exactly the same checks.
async function scorlyCompleteAnalysis(data) {
  let origin;
  try { origin = new URL(data.url).origin; } catch (e) { origin = null; }

  const robotsPromise = origin ? scorlyFetchText(origin + '/robots.txt', 4000) : Promise.resolve(null);
  const [robotsTxtBody, sitemapXml, faviconOk, linkCheck, wwwRedirect, servedDoc, llmsTxt, notFoundPage, assetCheck, sitemapListing, canonicalTarget, hreflangReturn] = await Promise.all([
    robotsPromise,
    origin ? scorlyFetchOk(origin + '/sitemap.xml', 4000) : Promise.resolve(false),
    scorlyCheckFavicon(data.favicon),
    scorlyCheckInternalLinks(data),
    origin ? scorlyCheckWwwRedirect(data.url, 4000) : Promise.resolve(null),
    origin ? scorlyFetchServedDocument(data.url, 6000) : Promise.resolve(null),
    origin ? scorlyFetchOk(origin + '/llms.txt', 4000) : Promise.resolve(false),
    origin ? scorlyCheck404Page(origin, 5000) : Promise.resolve(null),
    scorlyCheckAssets(data),
    origin ? robotsPromise.then((txt) => scorlyCheckSitemapListing(data, txt)).catch(() => null) : Promise.resolve(null),
    scorlyCheckCanonicalTarget(data).catch(() => null),
    scorlyCheckHreflangReturn(data).catch(() => null),
  ]);

  data.robotsTxt = robotsTxtBody !== null;
  data.aiBotAccess = scorlyParseAiBotAccess(robotsTxtBody);
  data.llmsTxt = llmsTxt;
  data.notFoundPage = notFoundPage;
  data.assetCheck = assetCheck;
  data.sitemapXml = sitemapXml;
  data.faviconOk = faviconOk;
  data.linkCheck = linkCheck;
  data.wwwRedirect = wwwRedirect;
  // The security headers are meaningless on localhost (no TLS, no CDN), but
  // the served-HTML read is just as useful there as anywhere.
  data.securityHeaders = (servedDoc && !data.isLocalhost) ? servedDoc.headers : null;
  data.servedHtml = servedDoc ? servedDoc.served : null;
  // Inputs to the indexability verdict, kept even on localhost (unlike
  // securityHeaders): the served status, X-Robots-Tag and robots.txt rule.
  data.indexSignals = {
    status: servedDoc ? servedDoc.status : null,
    xRobotsTag: servedDoc ? servedDoc.headers.xRobotsTag : null,
    robots: scorlyRobotsPathRule(robotsTxtBody, data.url),
  };
  data.sitemapListing = sitemapListing;
  data.canonicalTarget = canonicalTarget;
  data.hreflangReturn = hreflangReturn;
  data.jsOnlyLinks = scorlyCompareJsLinks(data, servedDoc);
  return data;
}

// Loads a URL in an inactive tab, analyzes it, then closes the tab again.
// The tab is never brought to the foreground, so the browser does not paint
// it and no LCP/CLS entries are recorded — snapshots taken this way are
// marked `origin: 'background'` and their paint timings are not compared.
async function scorlyAnalyzeUrlInBackgroundTab(url, { settleMs = 1200, timeoutMs = 25000 } = {}) {
  const tab = await scorlyBrowser.tabs.create({ url, active: false });
  try {
    await scorlyWaitForTabLoad(tab.id, timeoutMs);
    await new Promise((r) => setTimeout(r, settleMs));
    return await scorlyAnalyzeTab(tab.id);
  } finally {
    try { await scorlyBrowser.tabs.remove(tab.id); } catch (e) { /* already gone */ }
  }
}

function scorlyWaitForTabLoad(tabId, timeoutMs) {
  return new Promise((resolve, reject) => {
    const deadline = Date.now() + timeoutMs;
    (function poll() {
      scorlyBrowser.tabs.get(tabId).then((tab) => {
        if (tab && tab.status === 'complete') resolve(tab);
        else if (Date.now() > deadline) reject(new Error('Timed out loading the page.'));
        else setTimeout(poll, 200);
      }, reject);
    }());
  });
}
