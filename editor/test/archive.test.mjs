import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { runInNewContext } from "node:vm";
import sharp from "sharp";
import { Library, prefix, pictureRefs, digest } from "../library.mjs";
import { ImageArchive } from "../archive.mjs";
import { publicIP, download } from "../download.mjs";
import { Repository } from "../repository.mjs";

const root = fileURLToPath(new URL("../../", import.meta.url));
const png = fs.readFileSync(path.join(root, "public/favicon/favicon-light-128.png"));
const source = "https://picsur.kbxx.cc/i/a.png",
	other = "https://example.org/a.png";
function fixture(t, request = async () => png) {
	const base = fs.mkdtempSync(path.join(os.tmpdir(), "bianco-album-"));
	const dir = path.join(base, "repo");
	const home = path.join(base, "home");
	fs.mkdirSync(path.join(dir, prefix), { recursive: true });
	const lib = new Library(dir, home);
	t.after(() => fs.rmSync(base, { force: true, recursive: true, maxRetries: 4 }));
	const write = (file, cover, body = "", draft = false) => {
		fs.writeFileSync(
			lib.md(file),
			[
				"---",
				"title: " + file,
				"published: 2025-01-01",
				"draft: " + draft,
				"image: '" + cover + "'",
				"---",
				body,
			].join("\n"),
		);
		return lib.read(file);
	};
	const git = (...args) =>
		execFileSync("git", args, { cwd: dir, windowsHide: true, encoding: "utf8" }).trim();
	return { lib, write, dir, git, home, archive: new ImageArchive(lib, request) };
}
test("scan only actual Markdown, HTML images and covers, not code or drafts", async (t) => {
	const { lib, archive, write } = fixture(t);
	const p = write(
		"m.md",
		source,
		"~~~md\n![ignore](wrong.jpg)\n~~~\n\n![ref][a]\n\n[a]: " +
			other +
			"\n\n<img alt='local' data-src='wrong.png' src='pic.png'>\n\n[link](https://example.org/ref.jpg)",
	);
	write("secret.md", other, "", true);
	fs.writeFileSync(lib.file("pic.png"), png);
	assert.deepEqual(
		pictureRefs(p).map((r) => r.url),
		[source, other, "pic.png"],
	);
	const { books, photos } = await archive.catalog();
	assert.equal(books.length, 1);
	assert.equal(photos.length, 3);
	assert.equal(photos.filter((p) => p.managed).length, 1);
	assert.equal((await archive.sync()).saved, 3);
	const result = await archive.catalog();
	assert.equal(result.photos[0].path, result.photos[1].path);
	assert.equal(result.photos[2].path, prefix + "pic.png");
	assert.equal(lib.read(p.path).version, p.version);
	assert.equal((await archive.sync()).saved, 0);
	await assert.rejects(archive.sync({ key: "https://example.org/arbitrary" }), /引用/);
});
test("IDs survive moves and fresh checkouts, old backups survive bad bytes and changed sources", async (t) => {
	let data = png,
		n = 0;
	const { lib, write, archive, dir, home } = fixture(t, async () => {
		n++;
		return data;
	});
	const p = write("old.md", source, "![dup](" + source + ")");
	await archive.sync();
	const before = (await archive.catalog()).photos[0];
	const file = path.join(dir, before.path);
	assert.equal(n, 1);
	const moved = lib.move(p, "new");
	await archive.sync();
	assert.equal(n, 1);
	const fresh = new ImageArchive(new Library(dir, path.join(home, "new")));
	const after = (await fresh.catalog()).photos[0];
	assert.equal(before.bookId, after.bookId);
	assert.equal(after.path, before.path);
	assert.equal(archive.files(moved).length, 2);
	data = Buffer.from("<!doctype html>gateway");
	assert.equal((await archive.sync({ verify: true })).errors.length, 1);
	assert.deepEqual(fs.readFileSync(file), png);
	assert.equal((await archive.catalog()).photos[0].lost, true);
	data = await sharp(png).resize(40).webp().toBuffer();
	const { changes } = await archive.sync({ key: after.key, verify: true });
	assert.equal(changes.length, 1);
	assert.deepEqual(fs.readFileSync(file), png);
	await archive.sync({ key: after.key, verify: true, replace: changes[0].sha256 });
	const updated = (await archive.catalog()).photos[0];
	assert.equal(updated.sha256, digest(data));
	assert.notEqual(updated.path, before.path);
	assert.deepEqual(fs.readFileSync(file), png);
	fs.writeFileSync(path.join(dir, updated.path), "corrupt");
	assert.equal((await archive.catalog()).photos[0].managed, false);
	await archive.sync();
	assert.equal((await archive.catalog()).photos[0].managed, true);
});
test("reuses imported bytes and separates the selected article's Git files", async (t) => {
	const { git, lib, archive, dir, write } = fixture(t, async () => {
		throw Error("offline");
	});
	const a = write("a.md", source),
		b = write("b.md", other);
	fs.writeFileSync(lib.file("upload.png"), png);
	archive.remember(source, "upload.png", digest(png));
	git("init", "-qb", "main");
	git("config", "user.name", "test");
	git("config", "user.email", "test@example.test");
	git("commit", "--allow-empty", "-qm", "initial");
	const result = await archive.sync();
	assert.equal(result.saved, 1);
	assert.equal(result.errors.length, 1);
	const repo = new Repository(lib, archive);
	const plan = await repo.plan(a);
	assert.equal(plan.files.length, 3);
	assert.equal(archive.files(b).length, 0);
	await repo.publish({ post: a, stamp: plan.stamp, message: "post" });
	assert.equal(git("ls-files", prefix + "b.md"), "");
	assert.equal(git("ls-files", prefix + "upload.png"), "");
	for (const f of archive.files(a)) assert.equal(git("ls-files", f), f);
	const files = fs.readdirSync(path.join(dir, "public/image-backup"), { recursive: true });
	assert.equal(files.filter((f) => f.endsWith(".png")).length, 1);
});
test("draft release only archives on confirmation and rolls back new files on failure", async (t) => {
	let fail = true;
	const { lib, archive, write, git, dir } = fixture(t, async (url) => {
		if (url === other && fail) throw Error("HTTP 503");
		return png;
	});
	git("init", "-qb", "main");
	git("config", "user.name", "test");
	git("config", "user.email", "test@example.test");
	git("commit", "--allow-empty", "-qm", "initial");
	const draft = write("a.md", source, "![second](" + other + ")", true);
	const repo = new Repository(lib, archive);
	const submit = async () =>
		repo.publish({ post: draft, release: true, stamp: (await repo.plan(draft)).stamp, message: "release" });
	assert.equal((await archive.sync()).saved, 0);
	await assert.rejects(submit(), /503/);
	assert.equal(lib.read("a.md").draft, true);
	assert.equal(git("status", "--porcelain", "-uall"), "?? " + prefix + "a.md");
	fail = false;
	const { post } = await submit();
	assert.equal(post.draft, false);
	assert.equal(git("ls-files", "src/data/image-archive").split("\n").filter(Boolean).length, 1);
	assert.equal(git("ls-files", "public/image-backup").split("\n").filter(Boolean).length, 1);
	assert.equal(git("status", "--porcelain"), "");
});
test("rejects local, non-HTTPS, credentialed and special network destinations", async () => {
	for (const ip of [
		"127.0.0.1",
		"10.0.0.2",
		"169.254.169.254",
		"192.168.1.10",
		"::1",
		"::ffff:127.0.0.1",
		"fc00::1",
		"fe80::1",
		"0.0.0.0",
	])
		assert.equal(publicIP(ip), false, ip);
	for (const u of [
		"http://example.org/",
		"https://user:pass@example.org/",
		"https://127.0.0.1/",
		"https://[::1]/",
		"https://example.org:9000/",
	])
		await assert.rejects(download(u));
});

// Exercise the same browser script that ships with the static site, using a
// controllable clock so the tests never depend on a live host or real delays.
function browser() {
	const location = new URL("https://blog.example/posts/demo/");
	const window = {},
		handlers = {},
		timers = new Set();
	let mutate, intersect;
	class Image {
		dataset = {};
		complete = false;
		naturalWidth = 0;
		isConnected = true;
		set src(v) {
			this.url = new URL(v, location).href;
		}
		get src() {
			return this.url;
		}
		closest() {
			return this.parent;
		}
		removeAttribute(name) {
			delete this[name];
		}
	}
	const document = {
		documentElement: {},
		querySelectorAll: () => [],
		addEventListener: (name, cb) => {
			handlers[name] = cb;
		},
	};
	runInNewContext(fs.readFileSync(path.join(root, "public/image-fallback.js"), "utf8"), {
		window,
		document,
		location,
		HTMLImageElement: Image,
		URL,
		URLSearchParams,
		MutationObserver: class {
			constructor(cb) {
				mutate = cb;
			}
			observe() {}
		},
		IntersectionObserver: class {
			constructor(cb) {
				intersect = cb;
			}
			observe() {}
			unobserve() {}
		},
		setTimeout: (fn, ms) => {
			assert.equal(ms, 5000);
			timers.add(fn);
			return fn;
		},
		clearTimeout: (fn) => timers.delete(fn),
	});
	function add(src, backup, loading = "eager") {
		const img = new Image();
		img.src = src;
		img.loading = loading;
		if (backup) img.dataset.backup = backup;
		img.parent = { dataset: { imageBackups: JSON.stringify({ [source]: "/image-backup/inline.png" }) } };
		mutate([{ type: "childList", addedNodes: [img] }]);
		return img;
	}
	function error(target) {
		const event = { target };
		handlers.error(event);
		return window.biancoImages.retried(event);
	}
	return { add, error, handlers, timers, enter: (target) => intersect([{ target, isIntersecting: true }]) };
}
test("image errors switch only once, then bypass a repeatedly failing host", () => {
	const { add, error, timers } = browser();
	const inline = add(source);
	assert.equal(error(inline), true);
	assert.equal(inline.src, "https://blog.example/image-backup/inline.png");
	assert.equal(error(inline), false);
	const cover = add(source, "/cover.png");
	assert.equal(cover.src, source);
	assert.equal(error(cover), true);
	assert.equal(cover.src, "https://blog.example/cover.png");
	assert.equal(add(source, "/next.png").src, "https://blog.example/next.png");
	assert.equal(add(other).src, other);
	assert.equal(timers.size, 0);
});
test("lazy images time out only near the viewport and a successful load cancels fallback", () => {
	const { add, timers, handlers, enter } = browser();
	const slow = add(source, undefined, "lazy");
	assert.equal(timers.size, 0);
	enter(slow);
	assert.equal(timers.size, 1);
	const loaded = add(other, "/fast.png");
	handlers.load({ target: loaded });
	assert.equal(timers.size, 1);
	for (const timeout of timers) timeout();
	assert.equal(loaded.src, other);
	assert.equal(slow.src, "https://blog.example/image-backup/inline.png");
	assert.equal(timers.size, 0);
});
