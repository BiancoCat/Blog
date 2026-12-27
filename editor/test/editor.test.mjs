import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { fileURLToPath } from "node:url";
import { execFileSync } from "node:child_process";
import { Library, encode, parse, route, prefix } from "../library.mjs";
import { Repository } from "../repository.mjs";
import { start } from "../server.mjs";
import { configure, importImage, uploadImage } from "../images.mjs";
import {
	defaultIllustration,
	illustrations,
	pickIllustration,
	postCover,
} from "../../src/utils/illustrations.mjs";

const root = fileURLToPath(new URL("../../", import.meta.url));
function fixture(t) {
	const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "bianco-editor-"));
	const dir = path.join(tmp, "blog");
	fs.mkdirSync(path.join(dir, prefix), { recursive: true });
	const home = path.join(tmp, "user");
	const lib = new Library(dir, home);
	const git = (...args) =>
		execFileSync("git", args, { cwd: dir, windowsHide: true, encoding: "utf8" }).trimEnd();
	const draft = {
		id: 42,
		title: "测试 文章",
		date: "2026-01-02",
		updated: "",
		cat: "笔记",
		desc: "",
		cover: "",
		draft: true,
		tags: ["a"],
		body: "正文\n",
		lang: "",
	};
	t.after(() => fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 4 }));
	return { lib, dir, draft, git, tmp, home };
}
test("existing articles round-trip without rewriting Markdown", (t) => {
	const { lib } = fixture(t);
	fs.cpSync(path.join(root, prefix), lib.dir, { recursive: true });
	assert.ok(lib.list().length);
	for (const p of lib.list()) {
		const raw = fs.readFileSync(lib.md(p.path), "utf8");
		assert.equal(encode(p, parse(raw)), raw, p.path);
	}
	assert.equal(route("中文/A + B/index.md"), "中文/a--b");
});
test("all 25 numbered illustrations are available and manual images take priority", () => {
	assert.equal(new Set(illustrations).size, 25);
	for (const [i, url] of illustrations.entries()) {
		assert.equal(postCover("post.md", { autoCover: i + 1, image: "" }), url);
		assert.ok(fs.statSync(path.join(root, "public", url)).size > 0);
	}
	const image = "https://example.org/cover.png";
	assert.equal(postCover("post.md", { image, autoCover: 2 }), image);
	assert.equal(postCover("dir\\note.md", {}), postCover("dir/note.md", { image: " " }));
	assert.equal(pickIllustration(Array.from({ length: 24 }, (_, i) => i + 1)), 25);
});
test("cover selection persists across saves, manual overrides, moves and fresh checkouts", (t) => {
	const { lib, draft, dir, tmp } = fixture(t);
	const saved = lib.save(draft);
	const number = saved.autoCover;
	assert.ok(number >= 1 && number <= illustrations.length);
	assert.match(saved.yaml, new RegExp("^autoCover: " + number + "$", "m"));
	const custom = lib.save({ ...saved, title: "新标题", cover: "./manual.png" });
	const restored = lib.save({ ...custom, cover: "" });
	assert.equal(restored.autoCover, number);
	const moved = lib.move(restored, "新目录");
	const fresh = new Library(dir, path.join(tmp, "fresh"));
	assert.equal(fresh.read(moved.path).illustration, number);
	assert.notEqual(lib.move(moved, "复制文章", true).autoCover, number);
	assert.throws(
		() =>
			lib.save({ ...moved, yaml: moved.yaml.replace(/autoCover: \d+/, "autoCover: 99") }, { manual: true }),
		/autoCover/,
	);
});
test("older posts and pnpm new-post use the same defaults as the site", (t) => {
	const { lib, dir } = fixture(t);
	fs.writeFileSync(lib.md("old.md"), "---\ntitle: old\npublished: 2025-01-01\nimage: /my.webp\n---\n");
	const cleared = lib.save({ ...lib.read("old.md"), cover: "" });
	assert.equal(cleared.autoCover, defaultIllustration("old.md"));
	fs.writeFileSync(lib.md("unmarked.md"), "---\ntitle: note\npublished: 2025-01-02\n---\n");
	const note = lib.read("unmarked.md");
	assert.equal(lib.move(note, "moved").autoCover, note.illustration);
	execFileSync(process.execPath, [path.join(root, "scripts/new-post.js"), "CLI"], { cwd: dir });
	const p = lib.read("CLI.md");
	assert.ok(illustrations[p.autoCover - 1]);
	assert.equal(postCover(p.path, { autoCover: p.autoCover }), illustrations[p.illustration - 1]);
});
test("YAML preservation, dated updates, snapshots, stale writes, copy, rename, trash and restore", (t) => {
	const { lib, draft } = fixture(t);
	const raw =
		"---\r\ntitle: '旧文' # 标题\r\npublished: 2020-01-01\r\ntags: [x, y]\r\ncustom: xyz # 注释\r\n---\r\n\r\n正文\r\n";
	fs.writeFileSync(lib.md("old.md"), raw);
	const a = lib.read("old.md");
	const b = lib.save({ ...a, title: "新文", body: a.body + "内容\n" });
	assert.equal(
		fs.readFileSync(lib.md("old.md"), "utf8"),
		raw.replace("旧文", "新文").replace("---\r\n\r\n", "updated: " + b.updated + "\r\n---\r\n\r\n") +
			"内容\r\n",
	);
	assert.throws(() => lib.save(a), /修改/);
	assert.equal(lib.history(a.id)[0].title, "旧文");
	assert.throws(() => lib.save({ ...b, date: "2026-02-29" }), /日期/);
	const p = lib.save(draft);
	assert.equal(p.path, "测试-文章/index.md");
	assert.equal(lib.save({ ...draft, id: 45 }).path, "测试-文章-2/index.md");
	const q = lib.move(p, "手动改名");
	assert.equal(q.id, p.id);
	const copy = lib.move(q, "全新副本", true);
	assert.ok(copy.draft);
	lib.remove(q);
	assert.ok(lib.list().find((x) => x.id === q.id).trash);
	assert.equal(lib.restore(q.id).version, q.version);
	assert.throws(() => lib.file("../config.ts"));
	assert.throws(() => lib.md("..\\file.md"));
	assert.throws(() => lib.md("test.ts"));
});
test("local-only session, request source checks and settings redaction", async (t) => {
	const { dir, home } = fixture(t);
	const { server, origin } = await start({ root: dir, home, port: 0 });
	t.after(() => server.close());
	const token = (await (await fetch(origin)).text()).match(/name="session" content="(\w+)"/)[1];
	const call = (url, data = {}, headers = {}) =>
		fetch(origin + "/api/" + url, {
			method: "POST",
			headers: { "content-type": "application/json", "x-bianco": token, origin, ...headers },
			body: JSON.stringify(data),
		});
	assert.equal((await call("init", {}, { origin: "http://else.invalid" })).status, 403);
	assert.equal((await call("init", {}, { "x-bianco": "no" })).status, 403);
	assert.equal((await call("read", { path: "../a.md" })).status, 400);
	assert.equal((await fetch(origin + "/server.mjs")).status, 404);
	assert.equal(
		(await call("settings", { url: "https://example.invalid", key: "test-only-secret" })).status,
		200,
	);
	assert.ok(!(await (await call("init")).text()).includes("test-only-secret"));
});
test("local WebP conversion and Picsur contract without a network request", async (t) => {
	const { lib, draft } = fixture(t);
	configure(lib, {
		url: "https://example.invalid",
		key: "test-only",
		store: "picsur",
		webp: true,
		width: 1280,
		quality: 85,
	});
	const p = lib.save(draft);
	const data = fs.readFileSync(path.join(root, "public/favicon/favicon-light-128.png")).toString("base64");
	const { ref } = await importImage(lib, { post: p, data });
	assert.match(ref, /\.webp$/);
	const q = lib.save({ ...p, cover: ref, body: "![图片](" + ref + ")" });
	const result = await uploadImage(lib, { post: q, ref }, async (url, options) => {
		assert.equal(url, "https://example.invalid/api/image/upload");
		assert.equal(options.headers.Authorization, "Api-Key test-only");
		assert.equal(options.body.get("image").type, "image/webp");
		return Response.json({ data: { id: "a-123" } });
	});
	assert.equal(result, "https://example.invalid/i/a-123.webp");
	const copy = lib.move(q, "独立副本", true);
	assert.ok(copy.body.includes(copy.cover));
	assert.ok(fs.existsSync(lib.file("独立副本/" + copy.cover.slice(2))));
});
test("publishing respects staging, stale plans, remote history, rollback and push retry", async (t) => {
	const { lib, dir, tmp, draft, git } = fixture(t);
	const repo = new Repository(lib);
	git("init", "-qb", "main");
	git("config", "user.name", "test");
	git("config", "user.email", "test@example.test");
	git("config", "core.autocrlf", "false");
	git("commit", "-qm", "initial", "--allow-empty");
	const remote = path.join(tmp, "test-remote.git");
	git("init", "-q", "--bare", remote);
	git("remote", "add", "origin", remote);
	git("push", "-qu", "origin", "main");
	const p = lib.save(draft);
	const other = lib.save({ ...draft, id: 12, title: "私人草稿" });
	fs.writeFileSync(path.join(dir, "unrelated.txt"), "separate");
	git("add", "unrelated.txt");
	const stage = git("ls-files", "-s", "unrelated.txt");
	const plan = await repo.plan(p);
	assert.deepEqual(
		plan.files.map((f) => f.file),
		[prefix + p.path],
	);
	const params = { post: p, stamp: plan.stamp, message: "publish", release: true };
	await assert.rejects(() => repo.publish({ ...params, stamp: "stale" }));
	const hook = path.join(dir, ".git/hooks/pre-commit");
	fs.writeFileSync(hook, "#!/bin/sh\nexit 1\n", { mode: 0o755 });
	await assert.rejects(() => repo.publish(params));
	fs.unlinkSync(hook);
	assert.equal(lib.read(p.path).version, p.version);
	assert.equal(git("ls-files", "-s", "unrelated.txt"), stage);
	const latest = await repo.plan(p);
	const result = await repo.publish({ ...params, stamp: latest.stamp, push: true });
	assert.equal(result.pushError, undefined);
	assert.equal(result.pushed, true);
	assert.equal(git("rev-parse", "origin/main"), result.head);
	assert.equal(git("ls-files", "-s", "unrelated.txt"), stage);
	assert.equal(git("ls-files", prefix + other.path), "");
	assert.equal(result.post.draft, false);
	const renamed = lib.move(result.post, "改名");
	const next = await repo.plan(renamed);
	assert.equal(next.files.length, 2);
	await repo.publish({ post: renamed, stamp: next.stamp, message: "rename" });
	const info = await repo.status();
	assert.match(info.outgoing, /rename/);
	const reject = path.join(remote, "hooks/pre-receive");
	fs.writeFileSync(reject, "#!/bin/sh\nexit 1\n", { mode: 0o755 });
	await assert.rejects(() => repo.sync("push", info));
	fs.unlinkSync(reject);
	assert.equal(git("rev-parse", "HEAD"), info.head);
	await repo.sync("push", info);
	assert.equal((await repo.status()).outgoing, "");
	const fetched = await repo.sync("fetch", await repo.status());
	assert.equal(fetched.behind, 0);
	await assert.rejects(() => repo.sync("pull", fetched), /工作区/);
	lib.remove(renamed);
	const deleted = lib.list().find((p) => p.trash);
	const removal = await repo.plan(deleted);
	assert.equal(removal.files.length, 1);
	await repo.publish({ post: deleted, stamp: removal.stamp, message: "remove" });
	assert.equal(git("ls-files", prefix + renamed.path), "");
});
