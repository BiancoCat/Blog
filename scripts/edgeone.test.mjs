import assert from "node:assert/strict";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import test from "node:test";
import { buildManifest, targets } from "./edgeone.mjs";

const site = "https://kbxx.cc";
async function fixture(t) {
	const dir = await mkdtemp(join(tmpdir(), "blog-cache-"));
	t.after(() => rm(dir, { recursive: true, force: true }));
	const put = async (path, text) => {
		const file = join(dir, path);
		await mkdir(dirname(file), { recursive: true });
		await writeFile(file, text);
	};
	for (const path of [
		"_headers",
		"index.html",
		"about/index.html",
		"posts/a/中文/index.html",
		"2/index.html",
		"archive/index.html",
		"rss.xml",
		"sitemap-0.xml",
		"pagefind/pagefind-entry.json",
		"_astro/site.abc123.js",
		"_deploy/old.json",
		"pagefind/index/test.pf_index",
	])
		await put(path, "original");
	return { dir, put };
}

test("build reports public canonical URLs and omits versioned assets", async (t) => {
	const { dir, put } = await fixture(t);
	const before = await buildManifest(dir);
	assert.deepEqual(Object.keys(before.files).sort(), [
		"/",
		"/2/",
		"/about/",
		"/archive/",
		"/pagefind/pagefind-entry.json",
		"/posts/a/%E4%B8%AD%E6%96%87/",
		"/rss.xml",
		"/sitemap-0.xml",
	]);
	await put("_astro/style.new.css", "new");
	const after = await buildManifest(dir);
	assert.deepEqual(targets(after, before), []);
	assert.equal(
		targets(before, undefined, ["/posts/deleted/"], true).length,
		10,
	);
});

test("edits, new posts, deletions and pagination are compared by actual output", async (t) => {
	const { dir, put } = await fixture(t);
	const before = await buildManifest(dir);
	await put("index.html", "changed");
	await put("pagefind/pagefind-entry.json", "changed");
	await put("posts/new/index.html", "new");
	const after = await buildManifest(dir);
	delete after.files["/2/"];
	delete after.files["/posts/a/%E4%B8%AD%E6%96%87/"];
	assert.deepEqual(
		targets(after, before),
		[
			"/",
			"/2/",
			"/pagefind/pagefind-entry.json",
			"/posts/a/%E4%B8%AD%E6%96%87/",
			"/posts/new/",
		].map((s) => site + s),
	);
});

test("a new site-wide stylesheet updates each referring page, not the versioned CSS", async (t) => {
	const { dir, put } = await fixture(t);
	const before = await buildManifest(dir);
	await put("_astro/site.new.css", "new");
	for (const path of ["index.html", "about/index.html", "archive/index.html"])
		await put(path, "new CSS link");
	assert.deepEqual(targets(await buildManifest(dir), before), [
		`${site}/`,
		`${site}/about/`,
		`${site}/archive/`,
	]);
	await put("_headers", "new headers");
	assert.equal(targets(await buildManifest(dir), before).length, 8);
});

test("reject incomplete manifests and off-site paths", () => {
	const valid = { files: { "/": "a", "/sitemap-0.xml": "b" }, headers: "v1" };
	assert.throws(() => targets({ files: {} }, valid));
	for (const path of [
		"//other.example/",
		"/../a",
		"/test?q",
		"/a#b",
		"https://other.example/",
	]) {
		assert.throws(() => targets(valid, { files: { [path]: "abc" } }));
	}
});
