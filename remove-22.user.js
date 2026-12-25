// ==UserScript==
// @name         Remove=22
// @namespace    https://github.com/oooooooo/remove-22.user.js
// @version      1.6.0
// @description  Remove Amazon affiliate tags and tracking parameters from links, and turn sjv.io affiliate links into Google searches
// @author       oooooooo
// @license      AGPL-3.0-or-later
// @match        *://*/*
// @run-at       document-start
// @grant        GM_xmlhttpRequest
// @connect      amzn.to
// @connect      amazon.co.jp
// @connect      amazon.com
// @connect      amazon.co.uk
// @connect      amazon.de
// @updateURL    https://github.com/oooooooo/remove-22.user.js/raw/main/remove-22.user.js
// @downloadURL  https://github.com/oooooooo/remove-22.user.js/raw/main/remove-22.user.js
// @supportURL   https://github.com/oooooooo/remove-22.user.js/
// ==/UserScript==

// Copyright (C) 2026 oooooooo
// SPDX-License-Identifier: AGPL-3.0-or-later

(() => {
	// Settings: change the values below to change the behaviour.
	const CONFIG = {
		// The most amzn.to links to expand on one page. amzn.to hides its tag
		// behind a redirect, so expanding one costs a network request. Spend that
		// budget only on links the reader actually scrolls to.
		shortLinkLimit: 3,
		// true: expand only links in the main content (main, article), not in
		// sidebars, navigation or widgets. false: expand links anywhere.
		shortLinkMainOnly: true,
		// utm_*, fbclid, gclid, ... only tell the destination where the click came
		// from. false: keep them and remove only the -22 tag.
		removeTracking: true,
	};

	// Associate tags handed out by Amazon Japan always end with "-22".
	const AFFILIATE_TAG = /^.+-22$/;
	// Campaign parameters plus the click IDs of the big ad platforms. Click IDs
	// rarely change, so this list needs a new name only every few years.
	// shem is undocumented, but shows up on links to many unrelated sites.
	const TRACKING_KEY =
		/^(?:utm_.*|fbclid|gclid|dclid|gbraid|wbraid|msclkid|ttclid|twclid|yclid|srsltid|shem)$/i;
	const AMAZON_HOST =
		/(?:^|\.)(?:amazon\.(?:com(?:\.(?:au|be|br|mx|tr))?|co\.(?:jp|uk|za)|ae|ca|cn|de|eg|es|fr|ie|in|it|nl|pl|sa|se|sg)|amzn\.(?:to|asia|eu|com))$/i;
	// Associates Central reads tag= to pick a tracking ID; stripping it breaks the dashboard.
	const ASSOCIATES_HOST = /^affiliate(?:-program)?\.amazon\./i;
	// Links whose embedded URL must stay byte-for-byte: a signature covers it, or it
	// names the resource itself (an archive snapshot, a bookmark entry).
	const UNTOUCHABLE = [
		{ host: /(?:^|\.)google\.[a-z.]+$/i, path: /^\/url$/ },
		{
			host: /^(?:l|lm)\.facebook\.com$|^l\.messenger\.com$|^l\.instagram\.com$/i,
			path: /^\//,
		},
		{ host: /(?:^|\.)youtube\.com$/i, path: /^\/redirect$/ },
		{ host: /^web\.archive\.org$/i, path: /^\/web\// },
		{ host: /^archive\.(?:today|ph|is|li|vn|md|fo)$/i, path: /^\// },
		{ host: /^b\.hatena\.ne\.jp$/i, path: /^\/entry\// },
	];
	// Sites that read the tracking parameters themselves and break without them,
	// taken from AdGuard's URL Tracking filter (TrackParamFilter allowlist.txt and
	// the $denyallow exceptions in general_url.txt). The -22 tag is still removed.
	const KEEPS_TRACKING = [
		{ host: /(?:^|\.)google\.[a-z.]+$/i, path: /^\/maps(?:\/|$)/ },
		{ host: /^ad\.doubleclick\.net$/i, path: /^\/ddm\/trackclk\// },
		{ host: /^assetstore\.unity\.com$/i, path: /^\/packages\// },
		{ host: /^allegro\.pl$/i, path: /^\/affiliate$/ },
		{
			host: /(?:^|\.)(?:3dnews\.ru|auto-swiat\.pl|businessinsider\.com\.pl|canadacompanyregistry\.com|eneba\.com|fakt\.pl|glavnoe\.life|hobbygames\.ru|komputerswiat\.pl|lanacion\.com\.ar|medonet\.pl|meituan\.com|metabase\.com|noizz\.pl|ofeminin\.pl|onet\.pl|plejada\.pl|plex\.tv|sendgb\.com|transfernow\.net|uploadnow\.[a-z]+|usprobioticguide\.com|video-shoper\.ru)$/i,
			path: /^\//,
		},
		{
			host: /^(?:carrefourpl\.snrpage\.com|gaugau\.futabanet\.jp|insurancexblog\.blogspot\.com|mmcref\.pl|rd\.bizrate\.com|reddit\.app\.link|redirects\.tradedoubler\.com|t\.send\.vt\.edu)$/i,
			path: /^\//,
		},
	];
	// Legacy link style: /exec/obidos/ASIN/<asin>/<tag>/ref=nosim
	const LEGACY_TAG_PATH =
		/^(\/(?:exec\/obidos\/(?:ASIN|redirect)|o\/ASIN|gp\/product)\/[A-Z0-9]{10})\/[^/]+-22(?=\/|$)/i;
	// A destination URL embedded in a redirector, plain or percent-encoded.
	const EMBEDDED_URL = /https?(?::\/\/|%3a%2f%2f)/i;
	const EMBEDDED_URL_START =
		/^(?:https?:\/\/|https?%(?:3a|25)|\/\/|%2f%2f|%252f)/i;
	const SHORT_HOST = /^(?:www\.)?amzn\.to$/i;
	// sjv.io affiliate links hide the destination behind an opaque ID; only the
	// subdomain names the shop.
	const SJV_AFFILIATE = /^https:\/\/([^/@]+)\.sjv\.io\/[^?#]/;
	const MAIN_CONTENT = 'main, [role="main"], article';
	const OFF_CONTENT =
		'aside, nav, header, footer, [role="complementary"], [role="navigation"], [role="banner"], [role="contentinfo"], [class*="sidebar" i], [id*="sidebar" i], [class*="widget" i]';
	const MAX_DEPTH = 3;
	const MAX_HOPS = 3;
	// A page script that re-adds the tag after every rewrite would otherwise trade
	// mutations with us forever and freeze the tab.
	const MAX_REWRITES = 5;
	// Tampermonkey honours redirect:"manual" from 5.x and returns the Location
	// header of the redirect; 5.3.2 is the oldest release seen doing both.
	const MIN_TAMPERMONKEY = [5, 3, 2];

	if (ASSOCIATES_HOST.test(location.hostname)) return;

	/** "+" means a space only in a query string; in a path it is a literal plus. */
	function decodeOnce(text, plusIsSpace = true) {
		try {
			return decodeURIComponent(plusIsSpace ? text.replace(/\+/g, " ") : text);
		} catch {
			return null;
		}
	}

	function matchesRule(rules, url) {
		return rules.some(
			(rule) => rule.host.test(url.hostname) && rule.path.test(url.pathname),
		);
	}

	function isUntouchable(url) {
		return ASSOCIATES_HOST.test(url.hostname) || matchesRule(UNTOUCHABLE, url);
	}

	/**
	 * True when value is an unencoded Amazon URL with its own query: the outer
	 * query's later pairs then belong to it, so a "tag" among them is Amazon's.
	 */
	function leaksAmazonQuery(value) {
		if (!/^(?:https?:)?\/\//i.test(value) || !value.includes("?")) return false;
		try {
			const host = new URL(value, location.href).hostname;
			return AMAZON_HOST.test(host) && !ASSOCIATES_HOST.test(host);
		} catch {
			return false;
		}
	}

	/**
	 * Cleans a string that is itself a destination URL, plain or percent-encoded,
	 * and returns it in the same encoding it came in. Null when nothing changed.
	 */
	function cleanEmbedded(value, depth, inPath = false) {
		if (!value || depth > MAX_DEPTH) return null;
		if (/^https?:\/\//i.test(value)) return cleanUrl(value, depth + 1);
		if (/^\/\//.test(value)) {
			const cleaned = cleanUrl(location.protocol + value, depth + 1);
			return cleaned === null ? null : cleaned.slice(location.protocol.length);
		}
		if (/^(?:https?%(?:3a|25)|%2f%2f|%252f)/i.test(value)) {
			const decoded = decodeOnce(value, !inPath);
			if (decoded === null || decoded === value) return null;
			const cleaned = cleanEmbedded(decoded, depth + 1, inPath);
			return cleaned === null ? null : encodeURIComponent(cleaned);
		}
		return null;
	}

	/** Returns a cleaned href, or null when the URL needs no change. */
	function cleanUrl(rawHref, depth, base) {
		if (depth > MAX_DEPTH) return null;
		let url;
		try {
			url = new URL(rawHref, base || location.href);
		} catch {
			return null;
		}
		if (url.protocol !== "http:" && url.protocol !== "https:") return null;
		if (isUntouchable(url)) return null;

		// Redirector carrying the destination in its path: /r/https://www.amazon.co.jp/dp/...
		const inPath = EMBEDDED_URL.exec(url.pathname);
		if (inPath && inPath.index > 0) {
			const prefix = url.origin + url.pathname.slice(0, inPath.index);
			const pathTail = url.pathname.slice(inPath.index);
			if (/^https?:\/\//i.test(pathTail)) {
				// An unencoded destination owns the query and fragment that follow it.
				const cleaned = cleanEmbedded(pathTail + url.search + url.hash, depth);
				return cleaned === null ? null : prefix + cleaned;
			}
			// An encoded destination ends with the path; the query belongs to the redirector.
			const cleaned = cleanEmbedded(pathTail, depth, true);
			return cleaned === null ? null : prefix + cleaned + url.search + url.hash;
		}

		const onAmazon = AMAZON_HOST.test(url.hostname);
		const stripTracking =
			CONFIG.removeTracking && !matchesRule(KEEPS_TRACKING, url);
		let changed = false;

		const rawQuery = url.search.slice(1);
		if (rawQuery && EMBEDDED_URL_START.test(rawQuery)) {
			// Redirector whose whole query string is the destination: ?https://www.amazon.co.jp/...
			const cleaned = cleanEmbedded(rawQuery, depth);
			if (cleaned !== null) {
				url.search = cleaned;
				changed = true;
			}
		} else if (rawQuery) {
			const kept = [];
			let leaked = false;
			for (const pair of rawQuery.split("&")) {
				const eq = pair.indexOf("=");
				const rawKey = eq === -1 ? pair : pair.slice(0, eq);
				const rawValue = eq === -1 ? "" : pair.slice(eq + 1);

				if (stripTracking && TRACKING_KEY.test(decodeOnce(rawKey) ?? rawKey)) {
					changed = true;
					continue;
				}

				if (
					(onAmazon || leaked) &&
					eq !== -1 &&
					decodeOnce(rawKey) === "tag" &&
					AFFILIATE_TAG.test(decodeOnce(rawValue) ?? rawValue)
				) {
					changed = true;
					continue;
				}

				// A destination sits either in a named param (url=, vc_url=, ...) or bare (?https://...).
				const target = eq === -1 ? rawKey : rawValue;
				if (!leaked) leaked = leaksAmazonQuery(target);
				const cleaned = cleanEmbedded(target, depth);
				if (cleaned === null) {
					kept.push(pair);
					continue;
				}
				changed = true;
				kept.push(eq === -1 ? cleaned : `${rawKey}=${cleaned}`);
			}
			if (changed) url.search = kept.join("&");
		}

		if (url.hash.length > 1) {
			const cleaned = cleanEmbedded(url.hash.slice(1), depth);
			if (cleaned !== null) {
				url.hash = `#${cleaned}`;
				changed = true;
			}
		}

		if (onAmazon) {
			const path = url.pathname.replace(LEGACY_TAG_PATH, "$1");
			if (path !== url.pathname) {
				url.pathname = path;
				changed = true;
			}
		}

		return changed ? url.href : null;
	}

	// --- DOM helpers -----------------------------------------------------------

	const rewrites = new WeakMap();

	/** Rich-text editors save the DOM they hold, so a rewrite there edits the author's content. */
	function isEditable(element) {
		if (element.ownerDocument.designMode === "on") return true;
		const host = element.closest("[contenteditable]");
		return (
			host !== null &&
			host.getAttribute("contenteditable").toLowerCase() !== "false"
		);
	}

	/**
	 * Rewrites a tagged href. Counts only the page putting back the very href we
	 * cleaned last time, so a reused anchor pointed at new products keeps working.
	 */
	function setHref(anchor, href) {
		const tagged = anchor.getAttribute("href");
		const last = rewrites.get(anchor);
		const count = last?.tagged === tagged ? last.count + 1 : 1;
		if (count > MAX_REWRITES) return;
		rewrites.set(anchor, { tagged, cleaned: href, count });
		anchor.setAttribute("href", href);
	}

	/** Forgets the fight once the page moves the anchor to an unrelated href. */
	function noteUntaggedHref(anchor, href) {
		const last = rewrites.get(anchor);
		if (last && href !== last.cleaned && href !== last.tagged) {
			rewrites.delete(anchor);
		}
	}

	// --- amzn.to expansion -----------------------------------------------------

	/**
	 * Other managers, and older Tampermonkey, ignore redirect:"manual" and follow
	 * amzn.to to Amazon with the tag before we could stop them, so expand nowhere else.
	 */
	function stopsAtRedirect() {
		if (typeof GM_info !== "object" || GM_info === null) return false;
		if (GM_info.scriptHandler !== "Tampermonkey") return false;
		const version = String(GM_info.version).split(".").map(Number);
		for (const [i, min] of MIN_TAMPERMONKEY.entries()) {
			const part = version[i] ?? 0;
			if (Number.isNaN(part)) return false;
			if (part !== min) return part > min;
		}
		return true;
	}

	const canRequest =
		typeof GM_xmlhttpRequest === "function" && stopsAtRedirect();
	const expanded = new Map(); // short href -> expanded href, or null when unresolvable
	const queuedShortLink = new WeakMap(); // anchor -> short href already queued
	let budget = CONFIG.shortLinkLimit;

	function absolute(anchor) {
		try {
			return new URL(
				anchor.getAttribute("href"),
				anchor.baseURI || location.href,
			);
		} catch {
			return null;
		}
	}

	function inMainContent(element) {
		if (!CONFIG.shortLinkMainOnly) return true;
		if (element.closest(OFF_CONTENT)) return false;
		if (element.closest(MAIN_CONTENT)) return true;
		return document.querySelector(MAIN_CONTENT) === null;
	}

	function head(url) {
		return new Promise((resolve) => {
			GM_xmlhttpRequest({
				method: "HEAD",
				url,
				// "manual" stops at the shortener itself, so Amazon never sees the request.
				redirect: "manual",
				// No cookies: resolving a link must not look like a click to Amazon.
				anonymous: true,
				timeout: 8000,
				onload: resolve,
				onerror: () => resolve(null),
				ontimeout: () => resolve(null),
			});
		});
	}

	function locationHeader(response) {
		const match = /^location:[ \t]*(.+)$/im.exec(
			response?.responseHeaders || "",
		);
		return match ? match[1].trim() : null;
	}

	/** Follows a shortener to its Amazon destination and cleans it. Null on failure. */
	async function expand(shortHref) {
		let current = shortHref;
		for (let hop = 0; hop < MAX_HOPS; hop += 1) {
			const next = locationHeader(await head(current));
			if (!next) return null;
			let url;
			try {
				url = new URL(next, current);
			} catch {
				return null;
			}
			if (url.href === current) return null;
			if (SHORT_HOST.test(url.hostname)) {
				current = url.href;
				continue;
			}
			// Never send a request to whatever host a redirect names; only Amazon is a destination.
			if (!AMAZON_HOST.test(url.hostname)) return null;
			return cleanUrl(url.href, 0) || url.href;
		}
		return null;
	}

	function applyExpansion(shortHref, target) {
		if (!target) return;
		for (const anchor of document.querySelectorAll("a[href]")) {
			if (isEditable(anchor)) continue;
			const url = absolute(anchor);
			if (url && url.href === shortHref) setHref(anchor, target);
		}
	}

	function resolveShortLink(anchor) {
		const url = absolute(anchor);
		// The href may have changed since the link was queued.
		if (!url || !SHORT_HOST.test(url.hostname) || isEditable(anchor)) return;
		// So may its place in the page; forget it so a move back queues it again.
		if (!inMainContent(anchor)) {
			queuedShortLink.delete(anchor);
			return;
		}
		if (expanded.has(url.href)) {
			applyExpansion(url.href, expanded.get(url.href));
			return;
		}
		if (budget <= 0) return;
		budget -= 1;
		expanded.set(url.href, null); // claim it so parallel anchors do not refetch
		expand(url.href).then((target) => {
			expanded.set(url.href, target);
			applyExpansion(url.href, target);
		});
	}

	const viewportWatcher =
		typeof IntersectionObserver === "function"
			? new IntersectionObserver(
					(entries) => {
						for (const entry of entries) {
							if (!entry.isIntersecting) continue;
							viewportWatcher.unobserve(entry.target);
							resolveShortLink(entry.target);
						}
					},
					{ rootMargin: "200px" },
				)
			: null;

	function queueShortLink(anchor) {
		if (!canRequest) return;
		const url = absolute(anchor);
		if (!url || !SHORT_HOST.test(url.hostname)) return;
		if (queuedShortLink.get(anchor) === url.href) {
			// The page put back a short link we already expanded for this anchor.
			const target = expanded.get(url.href);
			if (target) setHref(anchor, target);
			return;
		}
		if (!inMainContent(anchor)) return;
		queuedShortLink.set(anchor, url.href);
		if (viewportWatcher) viewportWatcher.observe(anchor);
		else resolveShortLink(anchor);
	}

	// --- sjv.io search ---------------------------------------------------------

	/** Returns the link's text without the markup and code that textContent includes. */
	function linkText(anchor) {
		const walker = document.createTreeWalker(anchor, NodeFilter.SHOW_TEXT);
		let text = "";
		while (walker.nextNode()) {
			const { data, parentElement } = walker.currentNode;
			if (!parentElement.closest("noscript, script, style")) text += data;
		}
		return text.trim().replace(/\s+/g, " ");
	}

	/** Returns a Google search for the shop and text of an sjv.io link, or null. */
	function sjvSearch(anchor) {
		const match = SJV_AFFILIATE.exec(absolute(anchor)?.href);
		if (!match) return null;
		const text = linkText(anchor);
		if (!text) return null;
		// Some shops register with a company suffix: humblebundleinc.
		const shop = match[1].replace(/inc$/, "");
		return `https://www.google.com/search?${new URLSearchParams({ q: `${shop} ${text}` })}`;
	}

	// --- DOM plumbing ----------------------------------------------------------

	function cleanAnchor(anchor, inUse = false) {
		if (isEditable(anchor)) return;
		const href = anchor.getAttribute("href");
		if (!href) {
			rewrites.delete(anchor);
			return;
		}
		// While the page loads, the link text may have arrived only in part.
		// DOMContentLoaded cleans the link again; a link in use cannot wait.
		const textReady = inUse || document.readyState !== "loading";
		const cleaned =
			(textReady && sjvSearch(anchor)) ||
			cleanUrl(href, 0, anchor.baseURI || location.href);
		if (cleaned) setHref(anchor, cleaned);
		else noteUntaggedHref(anchor, href);
		queueShortLink(anchor);
	}

	function cleanTree(root) {
		if (!root || typeof root.querySelectorAll !== "function") return;
		if (typeof root.matches === "function" && root.matches("a[href]"))
			cleanAnchor(root);
		for (const anchor of root.querySelectorAll("a[href]")) cleanAnchor(anchor);
	}

	function cleanLocation() {
		const cleaned = cleanUrl(location.href, 0);
		if (!cleaned) return;
		// The tag already reached the server; this only keeps the visible/copied URL clean.
		try {
			history.replaceState(history.state, "", cleaned);
		} catch {
			// Sandboxed frames may forbid rewriting their URL; the links are already clean.
		}
	}

	const observer = new MutationObserver((mutations) => {
		for (const mutation of mutations) {
			if (mutation.type === "attributes") {
				const target = mutation.target;
				if (target.matches("a[href]")) cleanAnchor(target);
				// A removed href ends any fight over it.
				else rewrites.delete(target);
				continue;
			}
			for (const node of mutation.addedNodes) cleanTree(node);
		}
	});

	function start() {
		observer.observe(document.documentElement, {
			subtree: true,
			childList: true,
			attributes: true,
			attributeFilter: ["href"],
		});
		cleanTree(document);
	}

	if (document.documentElement) {
		start();
	} else {
		new MutationObserver((_, self) => {
			if (!document.documentElement) return;
			self.disconnect();
			start();
		}).observe(document, { childList: true });
	}

	// Sites rewrite hrefs right before navigating, so clean once more at that moment.
	const cleanTarget = (event) => {
		const target = event.target;
		if (!(target instanceof Element)) return;
		const anchor = target.closest("a[href]");
		if (anchor) cleanAnchor(anchor, true);
	};
	for (const type of [
		"pointerdown",
		"mousedown",
		"click",
		"auxclick",
		"contextmenu",
		"dragstart",
	]) {
		document.addEventListener(type, cleanTarget, true);
	}

	document.addEventListener("DOMContentLoaded", () => cleanTree(document));
	window.addEventListener("popstate", cleanLocation);
	cleanLocation();
})();
