import type { Swup } from "@swup/astro/client";

// Fetch without applying the destination's styles or running its modules on the old page.
function preload(url: string, type: "style" | "module") {
	const link = document.createElement("link");
	link.rel = type === "style" ? "preload" : "modulepreload";
	if (!link.relList.supports(link.rel)) return;
	if (type === "style") link.as = "style";
	link.href = url;

	return new Promise<void>((resolve) => {
		function finish() {
			clearTimeout(timer);
			link.remove();
			resolve();
		}
		// A failed or stalled preload must not block navigation indefinitely.
		const timer = window.setTimeout(finish, 10_000);
		link.onload = link.onerror = finish;
		document.head.append(link);
	});
}

async function preparePageAssets(page: Document) {
	const active = new Set(
		Array.from(document.styleSheets, (sheet) => sheet.href),
	);
	const styles = page.head.querySelectorAll<HTMLLinkElement>(
		'link[rel="stylesheet"][href]',
	);
	const pending = [];
	for (const style of styles) {
		if (!active.has(style.href)) pending.push(preload(style.href, "style"));
	}

	// The archive list is a client-only island. Shared navbar islands stay mounted.
	const modules = new Set<string>();
	for (const island of page.querySelectorAll(
		'main astro-island[client="only"]',
	)) {
		for (const key of ["component-url", "renderer-url"]) {
			const url = island.getAttribute(key);
			if (url) modules.add(url);
		}
	}
	for (const url of modules) pending.push(preload(url, "module"));
	await Promise.all(pending);
}

export function setupPageTransitions(swup: Swup) {
	swup.hooks.on("visit:start", (visit) => {
		// Swup will parse the destination before calling visit:transition.
		visit.animation.wait = true;
	});
	swup.hooks.replace("page:load", async (visit, args, load) => {
		// The hover plugin keys pending requests by absolute href, visits by path.
		// Reuse the link's pending request even if the click arrives immediately.
		const link = visit.trigger.el;
		const method = args.options.method ?? "GET";
		if (
			method === "GET" &&
			visit.cache.read &&
			link instanceof HTMLAnchorElement
		) {
			const page = await swup.preload?.(link);
			if (page) {
				args.page = page;
				args.cache = true;
				return page;
			}
		}
		return load?.(visit, args) ?? swup.fetchPage(visit.to.url, args.options);
	});
	swup.hooks.before("visit:transition", (visit) => {
		if (visit.animation.animate && visit.to.document) {
			return preparePageAssets(visit.to.document);
		}
	});
	swup.hooks.on("visit:abort", () => {
		// Restore the current page if a second click interrupted its fade.
		swup.classes.clear();
	});
}
