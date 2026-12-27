import { createHash } from "node:crypto";
import { mkdir, readdir, readFile, writeFile } from "node:fs/promises";
import { join, relative, sep } from "node:path";
import { pathToFileURL } from "node:url";

const sha256 = (data) => createHash("sha256").update(data).digest("hex");
const origin = "https://kbxx.cc";

export async function buildManifest(dir) {
	const files = {};
	const bundles = [];
	for (const entry of await readdir(dir, {
		recursive: true,
		withFileTypes: true,
	})) {
		if (!entry.isFile()) continue;
		const path = join(entry.parentPath, entry.name);
		const name = relative(dir, path).split(sep).join("/");
		if (
			name.startsWith("_deploy/") ||
			name === "_headers" ||
			name === "_redirects"
		)
			continue;
		const encoded = name.split("/").map(encodeURIComponent).join("/");
		const url = `/${encoded}`.replace(/\/index\.html$/, "/");
		if (name.startsWith("_astro/")) {
			// Versioned assets need no purge. Keep CSS/JS paths for the initial header migration.
			if (/\.(css|js)$/.test(name)) bundles.push(url);
			continue;
		}
		if (/^pagefind\/(fragment\/|index\/|.*\.pf_meta$)/.test(name)) continue;
		files[url] = sha256(await readFile(path));
	}
	return {
		files,
		bundles: bundles.sort(),
		headers: sha256(await readFile(join(dir, "_headers"))),
	};
}

function validatePath(path) {
	const url = new URL(path, origin);
	if (
		url.origin !== origin ||
		url.pathname !== path ||
		!path.startsWith("/") ||
		path.startsWith("//")
	) {
		throw new Error("Unexpected path in deployment manifest");
	}
	return url.href;
}

export function targets(
	current,
	previous,
	oldPages = [],
	migrateBundles = false,
) {
	if (
		!current.files?.["/"] ||
		!current.files["/sitemap-0.xml"] ||
		!current.headers
	) {
		throw new Error("Incomplete blog deployment");
	}
	const before = previous?.files ?? {};
	const changed = new Set();
	for (const [path, hash] of Object.entries(current.files)) {
		if (current.headers !== previous?.headers || before[path] !== hash)
			changed.add(path);
	}
	for (const path of [...Object.keys(before), ...oldPages]) {
		if (!Object.hasOwn(current.files, path)) changed.add(path);
	}
	if (migrateBundles) {
		for (const path of current.bundles) changed.add(path);
	}
	return Array.from(changed, validatePath).sort();
}

// Workers Builds publishes the fingerprints of the actual output, never the source files.
if (
	process.argv[1] &&
	import.meta.url === pathToFileURL(process.argv[1]).href
) {
	if (process.argv[2] === "build") {
		const sha = process.env.WORKERS_CI_COMMIT_SHA;
		if (sha) {
			if (!/^[0-9a-f]{40}$/.test(sha)) throw new Error("Invalid build SHA");
			const manifest = await buildManifest("dist");
			await mkdir("dist/_deploy", { recursive: true });
			await writeFile(
				join("dist/_deploy", `${sha}.json`),
				JSON.stringify(manifest),
			);
		}
	} else if (process.argv[2] === "plan") {
		if (process.env.EDGEONE_DOMAIN !== new URL(origin).hostname)
			throw new Error("Unexpected blog domain");
		const current = JSON.parse(await readFile("current.json", "utf8"));
		const previous = await readFile("previous.json", "utf8").then(
			JSON.parse,
			(error) => {
				if (error.code !== "ENOENT") throw error;
			},
		);
		const oldPages = [];
		if (!previous) {
			// GitHub may evict an inactive cache. Include deleted posts from the old sitemap.
			const sitemap = await fetch(`${origin}/sitemap-0.xml`, {
				signal: AbortSignal.timeout(15000),
			});
			if (!sitemap.ok) throw new Error("Could not read the existing sitemap");
			for (const [, loc] of (await sitemap.text()).matchAll(
				/<loc>([^<]+)<\/loc>/g,
			)) {
				const url = new URL(loc);
				if (url.origin === origin) oldPages.push(url.pathname);
			}
		}
		const migrate = previous
			? current.headers !== previous.headers
			: process.argv.includes("--migrate-bundles");
		const urls = targets(current, previous, oldPages, migrate);
		console.log("EdgeOne URL count:", urls.length);
		await writeFile("targets.json", JSON.stringify(urls));
	}
}
