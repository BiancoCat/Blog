/* Shared by Astro and the editor. Also covers images inserted by Swup. */
(() => {
	if (window.biancoImages) return;
	const down = new Map(),
		active = new WeakMap(),
		scopes = new WeakMap();
	const retried = new WeakSet();
	const simulated = () => new URLSearchParams(location.search).get("biancoOffline") === "1";
	let extra = {};
	function backup(img) {
		if (img.dataset.backup) return img.dataset.backup;
		const scope = img.closest("[data-image-backups]");
		if (scope && !scopes.has(scope)) {
			try {
				scopes.set(scope, JSON.parse(scope.dataset.imageBackups));
			} catch {
				scopes.set(scope, {});
			}
		}
		const src = img.src.split("#")[0];
		return scopes.get(scope)?.[src] || extra[src];
	}
	const stop = (img) => {
		clearTimeout(active.get(img)?.timer);
		active.delete(img);
		lazy?.unobserve(img);
	};
	function swap(img, record, count = true) {
		if (active.get(img) !== record || img.src !== record.src) return;
		stop(img);
		if (count) {
			const last = down.get(record.host);
			const failures = (last?.until > Date.now() ? last.failures : 0) + 1;
			down.set(record.host, { failures, until: Date.now() + 60000 });
		}
		img.dataset.originalSrc = record.src;
		img.removeAttribute("srcset");
		img.src = record.local;
	}
	function start(img) {
		const task = active.get(img);
		if (!task || task.timer) return;
		task.timer = setTimeout(() => {
			if (img.isConnected && (!img.complete || !img.naturalWidth)) swap(img, task);
			else stop(img);
		}, 5000);
	}
	const lazy =
		typeof IntersectionObserver === "function"
			? new IntersectionObserver(
					(entries) => {
						for (const e of entries) if (e.isIntersecting) start(e.target);
					},
					{ rootMargin: "250px" },
				)
			: null;
	function watch(img) {
		const src = img.src;
		if (!src || active.get(img)?.src === src) return;
		stop(img);
		const local = backup(img);
		if (
			!local ||
			!local.startsWith("/") ||
			local.startsWith("//") ||
			new URL(local, location.href).href === src
		)
			return;
		let host;
		try {
			host = new URL(src).host;
		} catch {
			return;
		}
		const record = { src, local, host };
		active.set(img, record);
		const last = down.get(host);
		if (simulated() || (last?.failures >= 2 && last.until > Date.now())) return swap(img, record, false);
		if (img.complete) {
			if (!img.naturalWidth) swap(img, record);
			else stop(img);
		} else if (img.loading === "lazy" && lazy) lazy.observe(img);
		else start(img);
	}
	function scan(node) {
		if (node instanceof HTMLImageElement) watch(node);
		else node.querySelectorAll?.("img").forEach(watch);
	}
	document.addEventListener(
		"error",
		(event) => {
			const img = event.target;
			if (!(img instanceof HTMLImageElement)) return;
			const before = img.src;
			if (!active.has(img)) watch(img);
			const record = active.get(img);
			if (record) swap(img, record);
			if (img.src !== before) retried.add(event);
		},
		true,
	);
	document.addEventListener(
		"load",
		(event) => {
			const img = event.target,
				record = active.get(img);
			if (record && img.src === record.src) {
				down.delete(record.host);
				stop(img);
			}
		},
		true,
	);
	new MutationObserver((mutations) => {
		for (const change of mutations) {
			if (change.type === "attributes") watch(change.target);
			else change.addedNodes.forEach(scan);
		}
	}).observe(document.documentElement, { subtree: true, childList: true, attributeFilter: ["src"] });
	window.biancoImages = {
		retried: (event) => retried.has(event),
		update(map) {
			extra = map;
			scan(document);
		},
	};
	scan(document);
})();
