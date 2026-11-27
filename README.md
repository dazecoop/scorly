<img alt="social-preview" src="store-assets/social-preview.png" />

![Platform](https://img.shields.io/badge/platform-Chrome%20%7C%20Firefox%20%7C%20Edge-0A0A0C)
![Manifest](https://img.shields.io/badge/manifest-v3-10b981)
![Licence](https://img.shields.io/badge/licence-MIT-2F7DD1)

<a href="https://chrome.google.com/webstore/detail/kkeiigabedjkjpmegfppoanfeglkgcfh"><img alt="Available in the Chrome Web Store" src="docs/chrome-web-store-badge.png" width="248" height="70" /></a>
<a href="https://addons.mozilla.org/addon/scorly/"><img alt="Get the add-on for Firefox" src="docs/firefox-add-ons-badge.png" width="248" height="70" /></a>

A free, open source browser extension that scores any page's on-page SEO in
depth, shows how it will look when shared on social platforms, and diffs the
version you're building against the one that's already live.

Click the icon and Scorly opens in your browser's sidebar and audits the page
you're already on — no URL to paste, no account, no subscription. The only
requests it makes are to the site you're auditing (robots.txt, its sitemaps,
the favicon, the page's own links), and nothing is sent to a remote server.

The audit stays in the sidebar while you browse. Switch tabs or follow a link
and a **Page changed** bar offers to audit the new page; **Re-audit** at the
top runs the current tab again whenever you like.

It works on `localhost` and private-network URLs too, where most SEO tools
simply refuse to run.

Your AI coding agent can use it too. Scorly includes a local MCP server and
command-line tool, so Claude Code, Claude Desktop, Cursor or VS Code can audit
a page, fix what Scorly finds in your code, then re-audit and tell you how the
score moved. It all runs on your own computer, with the same checks as the
extension. See [AI agents](#ai-agents-mcp-server-and-cli) below.

### Compare localhost against live

Press **Compare** and Scorly opens a full-tab diff of two pages — your local
build on one side, production on the other.

Not just the scores: the exact wording. Title, meta description, every `og:`
and `twitter:` tag, the heading outline, and every paragraph, list item,
button and label on the page, diffed word by word, so a one-word edit to a
155-character description reads as a one-word edit instead of "these differ".
Links and image alt text are matched by path, so the same link on localhost
and live is never reported as a change.

Scores, checks and findings are diffed too, including an **AI Copy & Vibe
Code** section — so you can see a rewrite move the copy score, or catch a
deploy that shipped a dev build.

Fill either side from a snapshot you saved earlier or let Scorly load a URL
in a background tab. Filter to just the differences, then export the whole
comparison as PDF, CSV, JSON or Markdown — for a pull request, a client
email, or a spreadsheet.

Snapshots live in local extension storage, are capped at 8, and can be
deleted at any time. Nothing is uploaded, and nothing is stored unless you
press Save.

## AI agents: MCP server and CLI

<img alt="A terminal running a Scorly re-audit of localhost:3000: category score bars, then the change since the previous audit, with the overall score up from 84 to 88 and five checks now passing" src="docs/preview-ai-agents.png" />

The same audits the extension runs are available to AI coding agents over
MCP, and to scripts and CI from a terminal. The audit and scoring code is the
extension's own, loaded unchanged, so an agent sees exactly the verdicts the
sidebar shows. The MCP server runs on your own computer: there's no Scorly
server, account or API key. The full guide is at
[dazecoop.github.io/scorly/agents.html](https://dazecoop.github.io/scorly/agents.html).

### Set up

Needs [Node.js 18+](https://nodejs.org). One command adds Scorly to every
agent app on the machine and proves it starts:

```
npx -y github:dazecoop/scorly install      # Claude Code, Claude Desktop, Cursor: whichever you have
npx -y github:dazecoop/scorly status       # which apps have it, and does it start?
npx -y github:dazecoop/scorly uninstall    # remove it everywhere, and confirm it's gone
```

Name an app to limit it (`install claude-code`, `install claude` for both
Claude apps, `install vscode` in a project folder). `install` writes absolute
Node paths into each app's config, because desktop apps don't get your
shell's `PATH` and a bare `npx` fails for nvm/Homebrew installs. It keeps a
`.scorly-backup` of each file it changes, then starts the server the way the
app will and ends with ✔ Verified, or ✘ and the reason. Restart the apps
afterwards; a new chat isn't enough.

### Use it

The extension's **AI agents** page (robot icon in the sidebar) walks through
setup, gives a prompt to test the install, and builds the prompt for you:
the page to audit, an optional page to compare with, whether the agent should
fix issues or only report them, and the project folder.

| Tool | Returns |
| --- | --- |
| `scorly_audit` | Overall and category scores, then every failing check and warning with severity and reason, most severe first. Re-auditing a URL adds what changed. `detail: "full"` / `"json"` for more. |
| `scorly_compare` | A field-by-field diff of two audits from the session, from the same engine as the Compare view. |
| `scorly_status` | Whether audits run in your browser or in headless Chrome. |

Prompts should name the tools. Agents with many tools load them on demand,
and MCP tool names usually carry a prefix (`mcp__scorly__scorly_audit`), so
"use Scorly" alone can make an agent conclude it isn't installed.

### Your browser or headless

Audits run in a headless Chrome by default. Turn on **Let AI agents use
Scorly** in the extension and they run in your own browser instead, with your
logins, so pages behind sign-in work too:

- The agent tool opens a bridge on `ws://127.0.0.1:47615` only while it's
  auditing, and closes it after 10 idle minutes. Web pages can't connect to
  it, only the extension and local programs.
- The extension looks for the bridge every 30 seconds while the switch is on.
  Each audit runs in a background tab that closes when it's done.
- While it's connected, the sidebar shows a strip with a **Stop** button.
- It's off by default, can be limited to localhost URLs, and the port can be
  changed (`SCORLY_PORT`).

### CLI

```
npx -y github:dazecoop/scorly audit http://localhost:3000 --save before.json
npx -y github:dazecoop/scorly audit http://localhost:3000 --compare before.json
npx -y github:dazecoop/scorly compare live.json local.json
```

In a terminal the report is colour-coded: the score, a bar per category, and
severity badges on every issue and warning. Piped output is plain Markdown
(`--markdown` or `NO_COLOR=1` force it). `--detail full|json` gives the
complete report or raw data, and `--via browser|headless` picks the engine.
Works in CI.

---

## What it does

**Scores the whole page, not just the title tag.** One overall score (0–100)
broken into 9 categories — Technical, Content, Perf, Schema, Security,
Mobile, Accessibility, AI Visibility, E-E-A-T — each with its own bar, so you can see
exactly which part of the page is dragging the score down.

**Says whether the page can be indexed at all.** The Overview opens with a
verdict, *Indexable* or *Not indexable*, and names the reason: `noindex` in
the robots meta tag or an `X-Robots-Tag` header, a robots.txt rule that blocks
the URL, a status other than 200, or a canonical pointing at another URL.
robots.txt is matched the way Google matches it: the `Googlebot` group if
there is one, the longest rule wins, `Allow` wins a tie, and `*` and `$`
wildcards work.

**Follows the signals instead of only reading them.** Scorly requests what the
page's tags point at and checks they hold up:

- the canonical URL answers 200 without redirecting, and isn't `noindex`
- each `hreflang` alternate links back to this page
- the page is listed in the sitemap, including sitemap indexes and `.gz` files
- internal links resolve without redirects, with every hop shown
  (`301 → 302 → 200`)
- links that only exist after JavaScript runs, so a crawler reading the HTML
  as served never sees them, are listed under **Added by JavaScript**

It only follows URLs on the same site as the page.

**Catches the small things.** Broken images and images over 1 MB, the same
anchor text pointing at different URLs, skipped heading levels and duplicate
headings. **Copy outline** on the H Tags tab copies the heading structure as an
indented list.

**Explains every check.** 15 tabs of detail: Overview with a SERP preview,
AI Insights, Meta, Content (readability and grade level, word/sentence stats, top keywords and phrases),
H Tags, Links, Internal/External link lists, Images (alt-text audit), Schema
(JSON-LD viewer), Tech, Perf (TTFB, requests, transfer size), Security,
Access (colour contrast, form labels, button names, skip link, landmarks), and
Open Graph Preview. Every check is tagged pass / warn / fail with a severity,
and rolled up into the Issues / Warnings / Passed counts on the Overview tab.

**Tells you how visible the page is to AI answer engines.** The AI Insights
tab breaks the AI Visibility score into the six things it is made of —
crawler access, machine readability, trust signals, freshness, human-written
copy and build quality — as one bar each. Click a bar to jump to the section
that explains it. Every bar shows the same number as the section it opens,
and all six read the same way round: higher is better.

<img alt="Scorly's AI Insights tab: an AI Visibility score of 88 broken into six bars, computed locally with no AI involved" src="docs/preview-ai-insights.png" />

**Flags copy that reads as unedited AI output.** Fifteen families of surface
tell, taken from Wikipedia's [Signs of AI
writing](https://en.wikipedia.org/wiki/Wikipedia:Signs_of_AI_writing):
em-dash density, curly quotes, over-represented AI vocabulary, stock phrase
formulas ("stands as a testament", "in today's fast-paced"), false ranges
("from X to Y"), rule-of-three cadence, negative parallelism, participle
tails, copula avoidance, vague attribution, inline-header lists, emoji
headings, Title Case headings, uniform sentence rhythm, and chatbot text left
in the page. Each one names the passages it matched, so you can read the
evidence rather than trust a number.

That source is explicit that isolated tells prove nothing — one em dash is
ordinary writing — so a page tripping fewer than three independent families
is held below the "some patterns" band no matter how hard it trips them.

**Spots a vibe-coded build, and separates it from what that costs.** Two
different questions, answered separately. The *verdict* identifies the
toolchain: builder fingerprints (Lovable, v0, Bolt, Replit), source-location
attributes left in the markup, dev-server artifacts, the shadcn/Radix/Lucide
kit, Tailwind by its own vocabulary, and the icon-library + utility-CSS +
hydrating-React stack that every AI builder emits. A recognised CMS cancels
it. The *score* is only about faults that actually cost visibility — chief
among them a client-rendered shell, found by comparing the HTML as served
against the DOM after JavaScript runs, which is the only way to see what a
non-executing crawler gets.

A generated site that server-renders and has real copy therefore scores
100/100 here and is still named as generated. The toolchain is not the fault.

**Shows you the share card before you post it.** The Open Graph tab renders
the page exactly as it would appear when shared on Facebook, X, LinkedIn,
WhatsApp, or Discord/Slack. No Open Graph tags? It builds a best-effort
fallback from the `<title>`, meta description, and favicon, and flags it
clearly as a fallback rather than pretending it's real.

**Measures real performance, not a synthetic lab score.** TTFB, request
count, and transferred size come straight from the browser's own
Navigation/Resource Timing entries for the page as it actually loaded — no
extra page load is triggered to measure it.

**Works where other SEO tools give up.** `localhost` and private-network
URLs are detected and shown with a badge; HTTPS checks are skipped there
instead of penalizing a page that was never meant to have a certificate yet.

**Diffs two versions of a page.** See
[Compare localhost against live](#compare-localhost-against-live) above —
side-by-side scores, every check whose verdict changed, and word-level diffs
of all the page's text and tags.

**Exports what it finds.** PDF, CSV, JSON or Markdown, from the sidebar's
footer bar or the compare view's Export menu — all generated locally, PDF via
a bundled copy of jsPDF, no network call involved.

**Costs nothing to run.** No account, no API key, no rate limit, no
subscription. Light/dark theme follows your OS by default, with a manual
toggle.

> **About "AI Visibility" and "E-E-A-T"** — these two categories are
> heuristic signals (structured data, semantic HTML landmarks, author byline,
> publish date, about/contact/privacy links, and the like), not an official
> metric from any search engine or AI provider. Treat them as directional
> indicators, not ground truth.
>
> **About the AI-copy and vibe-code detectors** — these count surface
> patterns and name the evidence. They cannot prove how a page was made, and
> nothing here should be read as proof. Both are deliberately bounded: at
> most 12 and 10 of the 100 AI Visibility points, 20 combined, so neither can
> sink a page on its own, and AI Visibility is itself 7.5% of the overall
> score — a full deduction moves it by 1.5.
>
> Two limits worth knowing. Good human writing can trip several copy tells at
> once, which is why a cluster is required before anything is deducted. And a
> production build strips most generated-site evidence (source attributes,
> unbundled paths, dev modules), so on a well-made deployed site the stack is
> all that remains detectable — and plenty of hand-built sites use the same
> stack. The better the page, the less there is to find.
>
> They are placed under AI Visibility because Google's spam policies discount
> mass-produced, low-added-value pages regardless of how they were made — its
> [scaled content
> abuse](https://developers.google.com/search/docs/essentials/spam-policies)
> policy — and because AI answer engines cite sources that say something
> specific. The deduction is about that, not about the tool.

---

## Install

### From a store

<a href="https://chrome.google.com/webstore/detail/kkeiigabedjkjpmegfppoanfeglkgcfh"><img alt="Available in the Chrome Web Store" src="docs/chrome-web-store-badge.png" width="248" height="70" /></a>
<a href="https://addons.mozilla.org/addon/scorly-seo-score-og-preview/"><img alt="Get the add-on for Firefox" src="docs/firefox-add-ons-badge.png" width="248" height="70" /></a>

- **Chrome, Edge, Brave** — [Chrome Web Store](https://chrome.google.com/webstore/detail/kkeiigabedjkjpmegfppoanfeglkgcfh)
- **Firefox** — [Firefox Add-ons](https://addons.mozilla.org/addon/scorly-seo-score-og-preview/)

### Opening Scorly

Click the toolbar icon to open Scorly in the sidebar, and use the sidebar's
close button to close it. Chrome needs version 116 or later for the side
panel.

Chrome puts its side panel on the right; you can change that under
**Settings → Appearance → Side panel position**. Firefox shows sidebars on the
left by default, and its sidebar settings can move them to the right.
Extensions can't choose the side themselves.

### Chrome / Edge / Brave, from source

1. Go to `chrome://extensions`.
2. Enable **Developer mode** (top right).
3. Click **Load unpacked** and select this folder (or `dist/chrome` after
   running `npm run build:chrome`).

### Firefox, from source

1. Go to `about:debugging#/runtime/this-firefox`.
2. Click **Load Temporary Add-on…** and select `manifest.json` in this
   folder (or `dist/firefox` after running `npm run build:firefox`).

   Loading this folder's `manifest.json` shows two warnings about
   `sidePanel` and `side_panel`. Those are Chrome's sidebar settings, which
   the root manifest carries so either browser can load it; Firefox ignores
   them. `dist/firefox` has them removed.

   Temporary add-ons are removed when Firefox closes. For a permanent
   install, use the signed build on
   [Firefox Add-ons](https://addons.mozilla.org/addon/scorly-seo-score-og-preview/).

## How it works

- **No content script runs on every page load.** Analysis happens on demand
  (`chrome.scripting.executeScript`): once when you open the sidebar, then
  only when you press **Audit this page** or **Re-audit**. There's no
  background overhead and no always-on access to pages you're not inspecting.
  While the sidebar is open it watches which page the active tab shows (its
  address and load state, nothing more) so it can tell you the page changed. The background worker only does anything while **Let AI agents
  use Scorly** is on, and then only audits the URLs an agent on this computer
  asks for.
- `robots.txt`, `sitemap.xml` and `llms.txt` are checked with same-origin
  `fetch()` calls made from the sidebar, to the site you're already looking at.
  So are the canonical URL, `hreflang` alternates (up to 12), the sitemaps
  robots.txt lists (up to 15 files) and the page's internal links, but only
  when they're on the same site.
- **Redirect hops** come from a passive `webRequest.onBeforeRedirect`
  listener filtered to `tabId: -1`, which is the extension's own requests.
  It can't block or change anything and never sees the pages you browse.
- **The page's own URL is requested once more**, because an extension cannot
  see response headers any other way. That one response does double duty: its
  headers give the security checks (HSTS, CSP, X-Frame-Options) and its body
  is the HTML *as served*. The injected analyzer reads the DOM after
  JavaScript has run, so comparing the two is the only way to tell what a
  crawler that does not execute scripts actually receives — the
  "crawlers see an empty shell" finding comes from that difference.
- Performance stats come from the page's own `performance` Navigation/
  Resource Timing entries — nothing is re-fetched or re-loaded to measure
  them.
- **Comparison snapshots stay on your machine.** Pressing *Save snapshot*
  writes one analysis result to `chrome.storage.local` (local, not synced).
  Nothing is stored unless you ask for it, at most 8 are kept, and the
  compare view can delete any or all of them. Nothing is ever uploaded.
- A page captured in a background tab is never painted by the browser, so it
  records no LCP or CLS. Scorly marks those snapshots and leaves their paint
  timings — and the scoring checks derived from them — out of the comparison
  rather than reporting a regression that isn't real.
- Everything is processed locally in the browser. The only network calls are
  to the inspected site itself (robots.txt / sitemap.xml / favicon), plus any
  URL you explicitly ask the compare view to load. See
  [PRIVACY.md](PRIVACY.md) for the full breakdown.

## Project structure

```
manifest.json
popup/
  popup.html           Sidebar UI markup — 15 tabs + page-changed bar + compare bar + export footer
                       + AI-agent strip (the same page is Chrome's side panel and Firefox's sidebar)
  theme.css            Design tokens (light + dark), shared with the compare view
  popup.css            Sidebar styling
  popup.js             Orchestration: audit the active tab, watch for tab changes, wire up tabs/buttons
  inpage-analyzer.js   Function injected into the page to extract all SEO/content/perf/security data,
                       including the AI-writing and generated-build signal counts
  analyze.js           Shared capture step: run the analyzer in a tab, add robots/sitemap/favicon
                       checks, read the page's served HTML + response headers, and follow the
                       canonical, hreflang, sitemap and link targets (same site only)
  snapshots.js         Local snapshot store (chrome.storage.local) for the compare view
  agent-names.js       MCP client ids → app names, shared by the sidebar strip and the AI agents page
  scoring.js           Turns extracted data into 9 category scores + a severity-tagged checklist,
                       plus the AI Visibility breakdown and the AI-copy / vibe-code detectors
  render.js            All DOM rendering for every tab
  export.js            JSON / CSV / PDF / Markdown generation
  vendor/jspdf.umd.min.js   Bundled jsPDF (MIT) — used for local, offline PDF export
compare/
  compare.html         Full-tab comparison view
  compare.css          Comparison styling
  diff.js              Pure diff engine: two snapshots in, a renderable comparison model out
  compare.js           Compare-view controller and renderers
  export-diff.js       PDF / CSV / JSON / Markdown export of a comparison
background/
  panel.js             Opens the sidebar from the toolbar icon (Chrome side panel / Firefox sidebar)
  agent-bridge.js      Opt-in link to a local AI agent: runs audits it requests in a background tab
settings/
  agent.html/.js/.css  AI agents page: switch, live status + Stop, setup detection, test prompt,
                       prompt builder / CLI commands
agent/                 Node side (MCP server + CLI), not shipped in the extension
  cli.js               `scorly audit | compare | status | install | uninstall | mcp`
  mcp.js               MCP server over stdio: scorly_audit, scorly_compare, scorly_status
  engine.js            Loads the extension's own scripts into a vm; headless capture via Puppeteer;
                       summary/delta report models
  terminal.js          Colour terminal rendering of reports (TTY only; piped output stays Markdown)
  bridge.js            On-demand ws://127.0.0.1 bridge the extension connects to, shared by every
                       agent process; closes after 10 idle minutes or on Stop
  run.js               Picks the extension or headless Chrome for each audit
  install.js           Adds/removes the MCP entry in each agent app's config, then verifies it
icons/
```

Build and test:

```
npm run build            # dist/chrome + dist/firefox, zipped and unpacked
npm test                 # end-to-end compare checks, driven in real Chrome
npm run test:agent       # end-to-end AI-agent checks: settings page, bridge, Stop, audits, MCP
npm run store-assets     # regenerate the store screenshots in store-assets/
```

`npm test` and the store-asset scripts drive an unpacked build in Chrome via
Puppeteer against a local two-variant demo server, so `npm run build:chrome`
has to have run first.

## Support

If my projects have been useful to you and you'd like to support the work, you can buy me a coffee. Completely optional, but always appreciated!

<a href="https://www.buymeacoffee.com/dazecoop" target="_blank"><img src="https://cdn.buymeacoffee.com/buttons/v2/default-yellow.png" alt="Buy Me a Coffee" style="height: 60px !important;width: 217px !important;" ></a>

## Licence

MIT
