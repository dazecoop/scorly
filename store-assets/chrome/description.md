Scorly is an in-depth SEO auditor and Open Graph preview tool for developers, marketers, and SEO specialists. Open it in your browser's sidebar on any page - live, staging, or localhost - and get a detailed breakdown of its SEO, performance, content, accessibility, technical setup, and social sharing metadata, entirely in your browser.

What Scorly checks:

- Opens in the sidebar: Scorly sits beside the page instead of in a popup that closes when you click away. The audit stays open while you browse; when you move to another page, a "Page changed" bar offers to audit it, and Re-audit is always one click away.

- Indexable or not: The overview starts with a plain verdict on whether search engines can index the page, and why not if they can't: a noindex tag or header, a robots.txt rule (matched the way Google matches it), an error status, or a canonical pointing elsewhere.

- Follows the signals: Scorly checks that the canonical URL loads without redirecting, that hreflang alternates link back, that the page is in the sitemap (including sitemap indexes and gzipped sitemaps), and that internal links resolve without redirect chains, showing every hop. It also lists links that only appear after JavaScript runs, which crawlers reading the served HTML never see. Only URLs on the same site are followed.

- SEO score and breakdown: Get an overall score from 0-100, broken down into 9 categories - Technical, Content, Performance, Schema, Security, Mobile, Accessibility, AI Visibility, and E-E-A-T. Each category includes a detailed checklist showing what passed, what needs attention, and what failed, with the reason for each.

- Detailed page analysis: Explore meta tags, readability and keyword statistics, heading structure (with a copyable outline), internal and external links, image alt text and broken or oversized images, JSON-LD schema, technology signals, performance data such as TTFB, request count and transfer size, security checks including HTTPS, mixed content, and security headers, and accessibility checks such as colour contrast, form labels, and landmarks.

- AI visibility insights: See how visible a page is to AI answer engines such as ChatGPT, Claude, Perplexity, and Gemini, broken down into crawler access, machine-readable structure, trust signals, and freshness. Scorly also flags copy that reads as unedited AI output and common faults of generated sites. These are heuristics computed from the page itself: no AI model is used and nothing is uploaded.

- Page comparison: Compare any two pages, whether live, staging, or localhost, with a word-by-word diff of metadata, headings, page content, links, and image alt text. Filter to changes and export the comparison as PDF, CSV, JSON, or Markdown.

- Social share previews: See how your page is likely to appear when shared on Facebook, X, LinkedIn, WhatsApp, and Discord. If Open Graph tags are missing, Scorly generates a fallback preview based on the page content.

- Localhost support: Analyse local and private-network URLs without treating the lack of HTTPS as a failure. Localhost pages are clearly marked so you can distinguish them from production sites.

- AI coding agents (optional, off by default): Scorly also has a free, open source companion tool that lets AI coding agents such as Claude Code, Claude Desktop, Cursor, and VS Code run Scorly audits, fix what they find in your code, and re-audit to confirm the improvement. The companion tool is a local MCP server that runs on your own computer; it is installed separately, and setup instructions are on the extension's AI agents page. If you turn on "Let AI agents use Scorly", audits can run in this browser, so pages you are signed in to can be audited. The extension then connects only to that tool on your own computer (127.0.0.1), and there is no Scorly server, account, or API key. A Stop button in the sidebar ends the connection at any time.

- Runs entirely in your browser: No accounts, subscriptions, tracking, or remote analysis. Scorly runs when you open it or press Re-audit, or, only if you turn on AI agent access, when an agent on your own computer asks it to audit a page. Network requests are limited to the site being inspected, such as robots.txt, its sitemaps, the favicon, and the page's own links and canonical and hreflang URLs on the same site, plus that local connection when agent access is on.

- Offline exports: Export the full analysis as PDF, CSV, JSON, or Markdown, or open a full-page report. Reports are generated locally in your browser.

Scorly is free and open source, with no account or subscription required.
