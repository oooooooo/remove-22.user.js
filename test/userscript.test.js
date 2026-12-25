import { readFileSync } from "node:fs";
import { JSDOM } from "jsdom";
import { describe, expect, it } from "vitest";

const SCRIPT = readFileSync(
	new URL("../remove-22.user.js", import.meta.url),
	"utf8",
);

/** Loads the userscript into a fresh page, the way a userscript manager would. */
function run({ url = "https://example.com/", html = "", setup } = {}) {
	const dom = new JSDOM(
		`<!doctype html><html><head></head><body>${html}</body></html>`,
		{
			url,
			runScripts: "outside-only",
		},
	);
	setup?.(dom.window);
	dom.window.eval(SCRIPT);
	return dom.window;
}

/** Runs the script on a page holding one link and returns the link's href afterwards. */
function cleanLink(href, options) {
	const win = run({ ...options, html: `<a id="a" href="${href}">x</a>` });
	return win.document.getElementById("a").getAttribute("href");
}

const tick = () => new Promise((resolve) => setTimeout(resolve, 0));

/** Lets mutation observers and fake requests run to completion. */
async function settle() {
	for (let i = 0; i < 5; i += 1) await tick();
}

describe("tag removal that must keep working", () => {
	it("strips the tag from an Amazon link", () => {
		expect(
			cleanLink("https://www.amazon.co.jp/dp/B000000000?tag=foo-22&th=1"),
		).toBe("https://www.amazon.co.jp/dp/B000000000?th=1");
	});

	it("strips the tag from a percent-encoded destination", () => {
		expect(
			cleanLink(
				"https://example.com/r?url=https%3A%2F%2Fwww.amazon.co.jp%2Fdp%2FB000000000%3Ftag%3Dfoo-22",
			),
		).toBe(
			"https://example.com/r?url=https%3A%2F%2Fwww.amazon.co.jp%2Fdp%2FB000000000",
		);
	});

	it("strips a tag leaked from an unencoded destination into the outer query", () => {
		expect(
			cleanLink(
				"https://example.com/r?url=https://www.amazon.co.jp/dp/B000000000?th=1&tag=foo-22",
			),
		).toBe(
			"https://example.com/r?url=https://www.amazon.co.jp/dp/B000000000?th=1",
		);
	});

	it("strips the legacy path tag", () => {
		expect(
			cleanLink(
				"https://www.amazon.co.jp/exec/obidos/ASIN/B000000000/foo-22/ref=nosim",
			),
		).toBe("https://www.amazon.co.jp/exec/obidos/ASIN/B000000000/ref=nosim");
	});

	it("cleans the page URL on Amazon", () => {
		const win = run({
			url: "https://www.amazon.co.jp/dp/B000000000?tag=foo-22",
		});
		expect(win.location.href).toBe("https://www.amazon.co.jp/dp/B000000000");
	});

	it("cleans a link added after load", async () => {
		const win = run();
		win.document.body.insertAdjacentHTML(
			"beforeend",
			'<a id="late" href="https://www.amazon.co.jp/dp/B000000000?tag=foo-22">x</a>',
		);
		await tick();
		expect(win.document.getElementById("late").getAttribute("href")).toBe(
			"https://www.amazon.co.jp/dp/B000000000",
		);
	});
});

describe("editable content", () => {
	const tagged = "https://www.amazon.co.jp/dp/B000000000?tag=foo-22";

	it("leaves links inside a contenteditable editor alone", () => {
		const win = run({
			html: `<div contenteditable="true"><p><a id="a" href="${tagged}">x</a></p></div>`,
		});
		expect(win.document.getElementById("a").getAttribute("href")).toBe(tagged);
	});

	it("leaves links typed into an editor after load alone", async () => {
		const win = run({ html: '<div id="editor" contenteditable=""></div>' });
		win.document.getElementById("editor").innerHTML =
			`<a id="a" href="${tagged}">x</a>`;
		await tick();
		win.document.getElementById("a").setAttribute("href", `${tagged}&th=1`);
		await tick();
		expect(win.document.getElementById("a").getAttribute("href")).toBe(
			`${tagged}&th=1`,
		);
	});

	it("still cleans a non-editable island inside an editor", () => {
		const win = run({
			html: `<div contenteditable="true"><div contenteditable="false"><a id="a" href="${tagged}">x</a></div></div>`,
		});
		expect(win.document.getElementById("a").getAttribute("href")).toBe(
			"https://www.amazon.co.jp/dp/B000000000",
		);
	});

	it("leaves links in a designMode document alone", async () => {
		const win = run();
		win.document.designMode = "on";
		win.document.body.insertAdjacentHTML(
			"beforeend",
			`<a id="a" href="${tagged}">x</a>`,
		);
		await tick();
		expect(win.document.getElementById("a").getAttribute("href")).toBe(tagged);
	});
});

describe("URLs whose embedded destination must not change", () => {
	it.each([
		[
			"Google redirect signed with usg",
			"https://www.google.com/url?q=https://www.amazon.co.jp/dp/B000000000?tag=foo-22&sa=U&usg=AOvVaw0abc",
		],
		[
			"Facebook redirect signed with h",
			"https://l.facebook.com/l.php?u=https%3A%2F%2Fwww.amazon.co.jp%2Fdp%2FB000000000%3Ftag%3Dfoo-22&h=AT0xyz",
		],
		[
			"YouTube redirect signed with redir_token",
			"https://www.youtube.com/redirect?q=https%3A%2F%2Fwww.amazon.co.jp%2Fdp%2FB000000000%3Ftag%3Dfoo-22&redir_token=abc",
		],
		[
			"Wayback Machine snapshot",
			"https://web.archive.org/web/2020/https://www.amazon.co.jp/dp/B000000000?tag=foo-22",
		],
		[
			"Hatena Bookmark entry",
			"https://b.hatena.ne.jp/entry/https://www.amazon.co.jp/dp/B000000000?tag=foo-22",
		],
		[
			"Associates Central",
			"https://affiliate.amazon.co.jp/home/reports?tag=foo-22",
		],
	])("leaves a %s link unchanged", (_, href) => {
		expect(cleanLink(href)).toBe(href);
	});

	it("does not touch the URL of an Associates Central page", () => {
		const url = "https://affiliate.amazon.co.jp/home/reports?tag=foo-22";
		const win = run({
			url,
			html: '<a id="a" href="https://www.amazon.co.jp/dp/B000000000?tag=foo-22">x</a>',
		});
		expect(win.location.href).toBe(url);
		expect(win.document.getElementById("a").getAttribute("href")).toBe(
			"https://www.amazon.co.jp/dp/B000000000?tag=foo-22",
		);
	});
});

describe("tags that do not belong to Amazon", () => {
	it("keeps a site's own tag next to a query-less Amazon URL", () => {
		const href =
			"https://example.com/blog?ref=https://amazon.co.jp/&tag=2024-10-22";
		expect(cleanLink(href)).toBe(href);
	});

	it("keeps a site's own tag next to an encoded Amazon URL", () => {
		const href =
			"https://example.com/share?u=https%3A%2F%2Famazon.co.jp%2Fdp%2FB000000000%3Fth%3D1&tag=2024-10-22";
		expect(cleanLink(href)).toBe(href);
	});

	it.each([
		"https://amazon.example.org/?tag=abc-22",
		"https://www.amazon.co.jp.example.com/?tag=abc-22",
	])("treats %s as a non-Amazon host", (href) => {
		expect(cleanLink(href)).toBe(href);
	});

	it("keeps a tag that trails an embedded Associates Central URL", () => {
		const href =
			"https://example.com/r?u=https://affiliate.amazon.co.jp/home/reports?x=1&tag=foo-22";
		expect(cleanLink(href)).toBe(href);
	});
});

describe("destinations embedded in a path", () => {
	it("decodes + in a path as a literal plus, not a space", () => {
		expect(
			cleanLink(
				"https://example.com/r/https%3A%2F%2Fwww.amazon.co.jp%2Fs%3Fk%3Dc+%2B%26tag%3Dfoo-22",
			),
		).toBe(
			"https://example.com/r/https%3A%2F%2Fwww.amazon.co.jp%2Fs%3Fk%3Dc%2B%2B",
		);
	});

	it("keeps the outer query out of an encoded destination", () => {
		expect(
			cleanLink(
				"https://example.com/r/https%3A%2F%2Fwww.amazon.co.jp%2Fdp%2FB000000000%3Ftag%3Dfoo-22?src=mail#top",
			),
		).toBe(
			"https://example.com/r/https%3A%2F%2Fwww.amazon.co.jp%2Fdp%2FB000000000?src=mail#top",
		);
	});
});

describe("amzn.to expansion", () => {
	const SHORT = "https://amzn.to/abc123";
	const TAMPERMONKEY = { scriptHandler: "Tampermonkey", version: "5.3.2" };
	const amazonLocation = (asin) => ({
		responseHeaders: `location: https://www.amazon.co.jp/dp/${asin}?tag=foo-22\r\n`,
	});

	/** Fake GM_xmlhttpRequest answering each call with respond(details). */
	function fakeRequest(respond) {
		const calls = [];
		const request = (details) => {
			calls.push(details);
			setTimeout(() => details.onload(respond(details)), 0);
		};
		return { calls, request };
	}

	async function expandLink(
		respond,
		{
			html = `<a id="a" href="${SHORT}">x</a>`,
			gmInfo = TAMPERMONKEY,
			setup,
		} = {},
	) {
		const fake = fakeRequest(respond);
		const win = run({
			html,
			setup: (w) => {
				w.GM_xmlhttpRequest = fake.request;
				if (gmInfo) w.GM_info = gmInfo;
				setup?.(w);
			},
		});
		await settle();
		return {
			calls: fake.calls,
			win,
			href: win.document.getElementById("a").getAttribute("href"),
		};
	}

	it("expands through the Location header with a cookie-less HEAD that does not follow it", async () => {
		const { calls, href } = await expandLink(() =>
			amazonLocation("B000000000"),
		);
		expect(href).toBe("https://www.amazon.co.jp/dp/B000000000");
		expect(calls).toHaveLength(1);
		expect(calls[0]).toMatchObject({
			method: "HEAD",
			url: SHORT,
			redirect: "manual",
			anonymous: true,
		});
	});

	it("does not expand from finalUrl alone, since reaching it means the manager already contacted Amazon", async () => {
		const { calls, href } = await expandLink(() => ({
			responseHeaders: "content-type: text/html\r\n",
			finalUrl: "https://www.amazon.co.jp/dp/B000000000?tag=foo-22",
		}));
		expect(href).toBe(SHORT);
		expect(calls).toHaveLength(1);
	});

	it.each([
		["no GM_info", null],
		["Violentmonkey", { scriptHandler: "Violentmonkey", version: "2.31.0" }],
		[
			"another manager with a high version",
			{ scriptHandler: "Violentmonkey", version: "9.9.9" },
		],
		[
			"Tampermonkey older than 5.3.2",
			{ scriptHandler: "Tampermonkey", version: "5.3.1" },
		],
		["Tampermonkey 4", { scriptHandler: "Tampermonkey", version: "4.19.0" }],
		["an unknown version", { scriptHandler: "Tampermonkey", version: "beta" }],
	])("sends no request under %s", async (_, gmInfo) => {
		const { calls, href } = await expandLink(
			() => amazonLocation("B000000000"),
			{ gmInfo },
		);
		expect(calls).toHaveLength(0);
		expect(href).toBe(SHORT);
	});

	it("expands under a newer Tampermonkey", async () => {
		const { calls } = await expandLink(() => amazonLocation("B000000000"), {
			gmInfo: { scriptHandler: "Tampermonkey", version: "5.10.0" },
		});
		expect(calls).toHaveLength(1);
	});

	it("does not follow a redirect to a non-Amazon host", async () => {
		const { calls, href } = await expandLink(() => ({
			responseHeaders: "location: https://tracker.example.net/next\r\n",
		}));
		expect(href).toBe(SHORT);
		expect(calls).toHaveLength(1);
	});

	it("spends at most 3 requests per page", async () => {
		const links = [1, 2, 3, 4]
			.map((n) => `<a id="s${n}" href="https://amzn.to/s${n}">x</a>`)
			.join("");
		const { calls } = await expandLink(() => amazonLocation("B000000000"), {
			html: `<a id="a" href="https://example.com/">x</a>${links}`,
		});
		expect(calls).toHaveLength(3);
	});

	it("does not expand a short link inside an editor", async () => {
		const { calls, href } = await expandLink(() => ({}), {
			html: `<div contenteditable="true"><a id="a" href="${SHORT}">x</a></div>`,
		});
		expect(href).toBe(SHORT);
		expect(calls).toHaveLength(0);
	});

	it("expands a short link in any article, not just the first one", async () => {
		const { calls, href } = await expandLink(
			() => amazonLocation("B000000000"),
			{
				html: `<article>first</article><article><a id="a" href="${SHORT}">x</a></article>`,
			},
		);
		expect(calls).toHaveLength(1);
		expect(href).toBe("https://www.amazon.co.jp/dp/B000000000");
	});

	it("skips a short link outside the main content when the page has one", async () => {
		const { calls } = await expandLink(() => amazonLocation("B000000000"), {
			html: `<main>body</main><div><a id="a" href="${SHORT}">x</a></div>`,
		});
		expect(calls).toHaveLength(0);
	});

	it("expands a new short link put into an anchor that was already expanded", async () => {
		const { calls, win } = await expandLink(
			(details) =>
				amazonLocation(
					details.url.endsWith("one") ? "B000000001" : "B000000002",
				),
			{ html: '<a id="a" href="https://amzn.to/one">x</a>' },
		);
		const anchor = win.document.getElementById("a");
		anchor.setAttribute("href", "https://amzn.to/two");
		await settle();
		expect(calls.map((c) => c.url)).toEqual([
			"https://amzn.to/one",
			"https://amzn.to/two",
		]);
		expect(anchor.getAttribute("href")).toBe(
			"https://www.amazon.co.jp/dp/B000000002",
		);
	});

	it("does not request a link whose href changed away from amzn.to before it scrolled into view", async () => {
		let fire;
		const fake = fakeRequest(() => ({}));
		const win = run({
			html: `<a id="a" href="${SHORT}">x</a>`,
			setup: (w) => {
				w.GM_xmlhttpRequest = fake.request;
				w.GM_info = TAMPERMONKEY;
				w.IntersectionObserver = class {
					constructor(callback) {
						fire = (target) => callback([{ isIntersecting: true, target }]);
					}
					observe() {}
					unobserve() {}
				};
			},
		});
		const anchor = win.document.getElementById("a");
		anchor.setAttribute("href", "https://example.net/elsewhere");
		await tick();
		fire(anchor);
		await tick();
		expect(fake.calls).toHaveLength(0);
	});

	it("re-applies the expansion when the page puts the same short link back", async () => {
		const { calls, win } = await expandLink(() => amazonLocation("B000000000"));
		const anchor = win.document.getElementById("a");
		anchor.setAttribute("href", SHORT);
		await settle();
		expect(anchor.getAttribute("href")).toBe(
			"https://www.amazon.co.jp/dp/B000000000",
		);
		expect(calls).toHaveLength(1);
	});

	it("expands a short link that moves from a sidebar into the main content", async () => {
		const { calls, win } = await expandLink(
			() => amazonLocation("B000000000"),
			{
				html: `<aside><a id="a" href="${SHORT}">x</a></aside><main id="main"></main>`,
			},
		);
		expect(calls).toHaveLength(0);
		const anchor = win.document.getElementById("a");
		win.document.getElementById("main").append(anchor);
		await settle();
		expect(calls).toHaveLength(1);
		expect(anchor.getAttribute("href")).toBe(
			"https://www.amazon.co.jp/dp/B000000000",
		);
	});

	describe("when links scroll into view later", () => {
		/**
		 * Runs the script with an IntersectionObserver the test fires by hand.
		 * Like the real one, it only reports elements that are being observed.
		 */
		function runWithViewport(html) {
			const observed = new Set();
			let notify;
			const fake = fakeRequest(() => amazonLocation("B000000000"));
			const win = run({
				html,
				setup: (w) => {
					w.GM_xmlhttpRequest = fake.request;
					w.GM_info = TAMPERMONKEY;
					w.IntersectionObserver = class {
						constructor(callback) {
							notify = (target) => callback([{ isIntersecting: true, target }]);
						}
						observe(target) {
							observed.add(target);
						}
						unobserve(target) {
							observed.delete(target);
						}
					};
				},
			});
			const fire = (target) => {
				if (observed.has(target)) notify(target);
			};
			return { calls: fake.calls, win, fire };
		}

		it("does not request a link moved out of the main content before it scrolled into view", async () => {
			const { calls, win, fire } = runWithViewport(
				`<main><a id="a" href="${SHORT}">x</a></main><aside id="side"></aside>`,
			);
			const anchor = win.document.getElementById("a");
			win.document.getElementById("side").append(anchor);
			await settle();
			fire(anchor);
			await settle();
			expect(calls).toHaveLength(0);
		});

		it("requests it once it comes back into the main content", async () => {
			const { calls, win, fire } = runWithViewport(
				`<main id="main"><a id="a" href="${SHORT}">x</a></main><aside id="side"></aside>`,
			);
			const anchor = win.document.getElementById("a");
			win.document.getElementById("side").append(anchor);
			await settle();
			fire(anchor);
			await settle();
			win.document.getElementById("main").append(anchor);
			await settle();
			fire(anchor);
			await settle();
			expect(calls).toHaveLength(1);
		});
	});
});

describe("tracking parameters", () => {
	it("strips utm_* from a link on any host and keeps other params", () => {
		expect(
			cleanLink(
				"https://example.org/post?id=1&utm_source=x&utm_medium=y&UTM_Campaign=z#top",
			),
		).toBe("https://example.org/post?id=1#top");
	});

	it("drops the question mark when only utm_* was there", () => {
		expect(cleanLink("https://example.org/post?utm_source=x")).toBe(
			"https://example.org/post",
		);
	});

	it("strips utm_* and the tag together from an Amazon link", () => {
		expect(
			cleanLink(
				"https://www.amazon.co.jp/dp/B000000000?tag=foo-22&utm_source=x&th=1",
			),
		).toBe("https://www.amazon.co.jp/dp/B000000000?th=1");
	});

	it("strips utm_* from a percent-encoded destination", () => {
		expect(
			cleanLink(
				"https://example.com/r?url=https%3A%2F%2Fexample.org%2Fa%3Fid%3D1%26utm_source%3Dx",
			),
		).toBe("https://example.com/r?url=https%3A%2F%2Fexample.org%2Fa%3Fid%3D1");
	});

	it("leaves params that only start like utm alone", () => {
		const href = "https://example.org/post?utmost=1&my_utm_source=2";
		expect(cleanLink(href)).toBe(href);
	});

	it("does not touch signed redirectors", () => {
		const href =
			"https://www.google.com/url?q=https://example.org/?utm_source=x&sa=D";
		expect(cleanLink(href)).toBe(href);
	});

	it("strips the click IDs of the big ad platforms", () => {
		expect(
			cleanLink(
				"https://example.org/?fbclid=a&gclid=b&msclkid=c&gbraid=d&wbraid=e&ttclid=f&twclid=g&yclid=h&dclid=i&srsltid=j&page=2",
			),
		).toBe("https://example.org/?page=2");
	});

	it("strips shem, with or without other params", () => {
		expect(cleanLink("https://pocket-id.org/?shem=aimgspe,")).toBe(
			"https://pocket-id.org/",
		);
		expect(cleanLink("https://example.org/?sku=1&shem=aimgspe%2C")).toBe(
			"https://example.org/?sku=1",
		);
	});

	it("keeps tracking parameters on sites that need them, but still strips the tag", () => {
		expect(cleanLink("https://app.plex.tv/auth-form/?utm_source=x")).toBe(
			"https://app.plex.tv/auth-form/?utm_source=x",
		);
		expect(
			cleanLink("https://www.google.com/maps/place/x?utm_campaign=y"),
		).toBe("https://www.google.com/maps/place/x?utm_campaign=y");
		expect(
			cleanLink(
				"https://reddit.app.link/?url=https%3A%2F%2Fwww.amazon.co.jp%2Fdp%2FB000000000%3Ftag%3Dfoo-22&utm_content=x",
			),
		).toBe(
			"https://reddit.app.link/?url=https%3A%2F%2Fwww.amazon.co.jp%2Fdp%2FB000000000&utm_content=x",
		);
	});

	it("keeps tracking parameters on a page URL that needs them", () => {
		const win = run({ url: "https://www.metabase.com/docs?utm_term=x" });
		expect(win.location.href).toBe("https://www.metabase.com/docs?utm_term=x");
	});

	it("cleans the page URL", () => {
		const win = run({ url: "https://example.org/post?id=1&utm_source=x" });
		expect(win.location.href).toBe("https://example.org/post?id=1");
	});
});

describe("sjv.io affiliate links", () => {
	const AFFILIATE = "https://humblebundleinc.sjv.io/Ag9aPK";

	/** Returns the link's href once the page has finished loading. */
	async function hrefAfterLoad(text, href = AFFILIATE) {
		const win = run({ html: `<a id="a" href="${href}">${text}</a>` });
		await settle();
		return win.document.getElementById("a").getAttribute("href");
	}

	it.each([
		[
			"https://greenmangaming.sjv.io/0GWOzR",
			"TONS OF GUNS BUNDLE",
			"greenmangaming+TONS+OF+GUNS+BUNDLE",
		],
		[
			AFFILIATE,
			"Party Games for the Holidays",
			"humblebundle+Party+Games+for+the+Holidays",
		],
		["https://shop.eu.sjv.io/abc", "Sale", "shop.eu+Sale"],
	])(
		"turns %s into a Google search for the shop and the link text",
		async (href, text, query) => {
			expect(await hrefAfterLoad(text, href)).toBe(
				`https://www.google.com/search?q=${query}`,
			);
		},
	);

	it.each([
		["an image", '<img src="banner.png">'],
		[
			"a lazy-loaded image with a noscript fallback",
			// Escaped because a browser running scripts parses noscript as text.
			'<img><noscript>&lt;img src="banner.png"></noscript>',
		],
		["a styled image", '<style>img { width: 9px }</style><img src="b.png">'],
	])("leaves a link holding only %s alone", async (_, content) => {
		expect(await hrefAfterLoad(content)).toBe(AFFILIATE);
	});

	it.each([
		"https://humblebundleinc.sjv.io/",
		"https://humblebundleinc.sjv.io/?sku=1",
		"https://humblebundleinc.sjv.io/#top",
		"https://notsjv.io/Ag9aPK",
	])("leaves %s alone", async (href) => {
		expect(await hrefAfterLoad("Party Games", href)).toBe(href);
	});

	it("searches for the whole text when the page arrives in pieces", async () => {
		const win = run({ html: `<a id="a" href="${AFFILIATE}">Party</a>` });
		const anchor = win.document.getElementById("a");
		expect(win.document.readyState).toBe("loading");
		anchor.append(" Games");
		await settle();
		expect(anchor.getAttribute("href")).toBe(
			"https://www.google.com/search?q=humblebundle+Party+Games",
		);
	});

	it("replaces a link clicked while the page is still loading", () => {
		const win = run({ html: `<a id="a" href="${AFFILIATE}">Party Games</a>` });
		const anchor = win.document.getElementById("a");
		expect(win.document.readyState).toBe("loading");
		anchor.dispatchEvent(new win.MouseEvent("mousedown", { bubbles: true }));
		expect(anchor.getAttribute("href")).toBe(
			"https://www.google.com/search?q=humblebundle+Party+Games",
		);
	});
});

describe("robustness", () => {
	const tagged = (asin) => `https://www.amazon.co.jp/dp/${asin}?tag=foo-22`;
	const clean = (asin) => `https://www.amazon.co.jp/dp/${asin}`;

	it("ignores href changes on elements other than links", async () => {
		const win = run();
		const link = win.document.createElement("link");
		link.rel = "preload";
		win.document.head.append(link);
		await tick();
		link.setAttribute("href", tagged("B000000000"));
		await tick();
		expect(link.getAttribute("href")).toBe(tagged("B000000000"));
	});

	/** A page script that puts the tag back after every rewrite, until stopped. */
	function fightBack(win, anchor, href) {
		let retags = 0;
		const observer = new win.MutationObserver(() => {
			// The cap keeps a broken script from hanging the test.
			if (anchor.getAttribute("href") !== href && retags < 100) {
				retags += 1;
				anchor.setAttribute("href", href);
			}
		});
		observer.observe(anchor, { attributes: true });
		return { retags: () => retags, stop: () => observer.disconnect() };
	}

	it("gives up on a link that the page keeps re-tagging after 5 rewrites", async () => {
		const win = run();
		const anchor = win.document.createElement("a");
		const page = fightBack(win, anchor, tagged("B000000000"));
		anchor.setAttribute("href", tagged("B000000000"));
		win.document.body.append(anchor);
		await settle();
		expect(page.retags()).toBe(5);
		expect(anchor.getAttribute("href")).toBe(tagged("B000000000"));
	});

	it("cleans again after giving up once the page moves the link elsewhere", async () => {
		const win = run();
		const anchor = win.document.createElement("a");
		const page = fightBack(win, anchor, tagged("B000000000"));
		anchor.setAttribute("href", tagged("B000000000"));
		win.document.body.append(anchor);
		await settle();
		page.stop();
		anchor.setAttribute("href", tagged("B000000001"));
		await settle();
		expect(anchor.getAttribute("href")).toBe(clean("B000000001"));
	});

	it("cleans again after giving up once the page detours through another URL", async () => {
		const win = run();
		const anchor = win.document.createElement("a");
		const page = fightBack(win, anchor, tagged("B000000000"));
		anchor.setAttribute("href", tagged("B000000000"));
		win.document.body.append(anchor);
		await settle();
		page.stop();
		anchor.setAttribute("href", "https://example.com/");
		await settle();
		anchor.setAttribute("href", tagged("B000000000"));
		await settle();
		expect(anchor.getAttribute("href")).toBe(clean("B000000000"));
	});

	it.each([
		["emptied", (anchor) => anchor.setAttribute("href", "")],
		["removed", (anchor) => anchor.removeAttribute("href")],
	])(
		"cleans again after giving up once the page %s the href",
		async (_, detour) => {
			const win = run();
			const anchor = win.document.createElement("a");
			const page = fightBack(win, anchor, tagged("B000000000"));
			anchor.setAttribute("href", tagged("B000000000"));
			win.document.body.append(anchor);
			await settle();
			page.stop();
			detour(anchor);
			await settle();
			anchor.setAttribute("href", tagged("B000000000"));
			await settle();
			expect(anchor.getAttribute("href")).toBe(clean("B000000000"));
		},
	);

	it("keeps cleaning a reused link that the page points at new products", async () => {
		const win = run();
		const anchor = win.document.createElement("a");
		win.document.body.append(anchor);
		for (let n = 0; n < 8; n += 1) {
			anchor.setAttribute("href", tagged(`B00000000${n}`));
			await settle();
			expect(anchor.getAttribute("href")).toBe(clean(`B00000000${n}`));
		}
	});

	it("keeps cleaning when the page alternates between two tagged links", async () => {
		const win = run();
		const anchor = win.document.createElement("a");
		win.document.body.append(anchor);
		for (let n = 0; n < 8; n += 1) {
			anchor.setAttribute("href", tagged(`B00000000${n % 2}`));
			await settle();
			expect(anchor.getAttribute("href")).toBe(clean(`B00000000${n % 2}`));
		}
	});

	it("survives replaceState throwing in a sandboxed frame", () => {
		expect(() =>
			run({
				url: tagged("B000000000"),
				setup: (w) => {
					w.history.replaceState = () => {
						throw new w.DOMException("blocked", "SecurityError");
					};
				},
			}),
		).not.toThrow();
	});
});
