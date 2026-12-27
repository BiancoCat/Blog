import fs from "node:fs";
import os from "node:os";
import path, { posix } from "node:path";
import { createHash, randomUUID } from "node:crypto";
import { slug } from "github-slugger";
import YAML from "yaml";
import MarkdownIt from "markdown-it";
import { defaultIllustration, illustrations, pickIllustration } from "../src/utils/illustrations.mjs";

export const digest = (x) => createHash("sha256").update(x).digest("hex");
export const today = () =>
	new Date(Date.now() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 10);
export const prefix = "src/content/posts/";
export const imageExt = /\.(?:jpe?g|webp|gif|png|avif|svg|tiff?)$/i;
export const route = (file) =>
	file
		.replace(/\.md$/i, "")
		.split("/")
		.map((s) => slug(s))
		.join("/")
		.replace(/\/index$/, "");
export function check(ok, msg, code = 400) {
	if (!ok) throw Object.assign(new Error(msg), { status: code });
}
export function safeName(s) {
	const base = s
		.normalize("NFC")
		.trim()
		.replace(/[\\/:*?"<>|\x00-\x1f]/g, "-")
		.replace(/\s+/g, "-")
		.replace(/^[._-]+|[ .-]+$/g, "")
		.slice(0, 100)
		.replace(/[ .]+$/, "");
	check(
		base && slug(base) && !/^(con|prn|aux|nul|com\d|lpt\d)(?:\.|$)/i.test(base),
		"请指定有效的文章目录名",
	);
	return base;
}
export function inside(base, relative) {
	check(typeof relative === "string" && !/[\\:\x00-\x1f*?"<>|]/.test(relative), "无效文件路径");
	const parts = relative.split("/");
	let cursor = base;
	for (const element of parts) {
		check(
			element && !/^[.]|[ .]$/.test(element) && !/^(_?git|node_modules)$/i.test(element),
			"目录不允许访问",
		);
		cursor = path.join(cursor, element);
		const stat = fs.lstatSync(cursor, { throwIfNoEntry: false });
		check(!stat?.isSymbolicLink(), "不允许访问符号链接");
	}
	return cursor;
}
function mkdir(dir) {
	fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
	return dir;
}
export function atomic(file, text, expected) {
	const tmp = path.join(mkdir(path.dirname(file)), ".bianco-" + randomUUID() + ".tmp");
	try {
		fs.writeFileSync(tmp, text, { flag: "wx", mode: 0o600 });
		if (expected === null) {
			check(!fs.existsSync(file), "目标文件已存在", 409);
			fs.linkSync(tmp, file);
		} else {
			if (expected !== undefined)
				check(
					fs.existsSync(file) && digest(fs.readFileSync(file)) === expected,
					"文章已被外部修改，请先对比磁盘版本",
					409,
				);
			fs.renameSync(tmp, file);
		}
	} finally {
		fs.rmSync(tmp, { force: true });
	}
}
const readJson = (file, otherwise) =>
	fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, "utf8")) : otherwise;
const fields = {
	title: "title",
	date: "published",
	updated: "updated",
	desc: "description",
	cover: "image",
	autoCover: "autoCover",
	tags: "tags",
	cat: "category",
	draft: "draft",
	lang: "lang",
};
const defaults = {
	title: "",
	date: "",
	updated: "",
	desc: "",
	cover: "",
	autoCover: 0,
	tags: [],
	cat: "",
	draft: false,
	lang: "",
};
function validate(p) {
	for (const [k, v] of Object.entries(defaults)) {
		check(
			k === "tags"
				? Array.isArray(p.tags) && p.tags.every((t) => typeof t === "string")
				: typeof p[k] === typeof v,
			"请检查 " + fields[k] + " 字段类型",
		);
	}
	check(p.title.trim(), "请填写文章标题");
	check(
		Number.isInteger(p.autoCover) && p.autoCover >= 0 && p.autoCover <= illustrations.length,
		"请检查 autoCover 插图编号",
	);
	for (const d of [p.date, ...(p.updated ? [p.updated] : [])])
		check(
			/^\d{4}-\d\d-\d\d$/.test(d) &&
				Number.isFinite(Date.parse(d)) &&
				new Date(d).toISOString().slice(0, 10) === d,
			"请填写有效的日期 YYYY-MM-DD",
		);
}
function header(yaml) {
	const doc = YAML.parseDocument(yaml, { uniqueKeys: true });
	check(!doc.errors.length && YAML.isMap(doc.contents), doc.errors[0]?.message || "请检查 YAML 格式");
	const data = doc.toJS({ maxAliasCount: 30 });
	const p = { ...defaults };
	for (const [key, name] of Object.entries(fields))
		if (data[name] !== undefined)
			p[key] = data[name] === null && (key === "cat" || key === "cover") ? "" : data[name];
	check(data.autoCover !== 0, "autoCover 插图编号从 1 开始");
	validate(p);
	return { props: p, doc, custom: typeof data.slug === "string" ? data.slug : "" };
}
export function parse(raw) {
	const match = /^(\uFEFF?---[ \t]*\r?\n)([\s\S]*?)(\r?\n---[ \t]*(?:\r?\n|$))/.exec(raw);
	const nl = raw.includes("\r\n") ? "\r\n" : "\n";
	const body = raw.slice(match?.[0].length || 0);
	const info = {
		opening: match?.[1],
		closing: match?.[3],
		yaml: match?.[2] || "",
		nl,
		body: body.replace(/\r\n/g, "\n"),
	};
	try {
		check(match, "缺少 YAML 头部");
		return { ...info, ...header(info.yaml) };
	} catch (e) {
		return { ...info, error: e.message, props: { ...defaults, draft: true } };
	}
}
export function encode(p, old, manual = false) {
	const nl = old?.nl || "\n";
	let yaml = "";
	if (manual) {
		yaml = p.yaml.replace(/\r?\n/g, nl);
		check(!/^---\s*$/m.test(yaml), "请仅输入两个 --- 之间的字段");
	} else {
		validate(p);
		check(!old?.error, "先在文章属性中修复 YAML");
		const edits = [],
			extra = [];
		yaml = old?.yaml || "";
		for (const [k, field] of Object.entries(fields)) {
			const value = p[k];
			if (old && JSON.stringify(old.props[k]) === JSON.stringify(value)) continue;
			if (!old && (k === "updated" || k === "autoCover") && !value) continue;
			const node = old?.doc.get(field, true);
			const serialized =
				k === "date" || k === "updated"
					? value
					: typeof value === "string" && node?.type === "QUOTE_SINGLE" && !value.includes("\n")
						? "'" + value.replaceAll("'", "''") + "'"
						: JSON.stringify(value);
			if (k === "updated" && !value) {
				if (node) {
					const a = yaml.lastIndexOf("\n", node.range[0] - 1) + 1;
					const b = yaml.indexOf("\n", node.range[1]);
					edits.push([a, b < 0 ? yaml.length : b + 1, ""]);
				}
			} else if (node?.range) {
				const [a, b] = node.range;
				edits.push([
					a,
					b,
					(yaml[a - 1] === ":" ? " " : "") + serialized + (yaml[b - 1] === "\n" ? nl : ""),
				]);
			} else extra.push(field + ": " + serialized);
		}
		for (const [a, b, repl] of edits.sort((a, b) => b[0] - a[0]))
			yaml = yaml.slice(0, a) + repl + yaml.slice(b);
		if (extra.length) yaml += (yaml && !yaml.endsWith("\n") ? nl : "") + extra.join(nl);
	}
	const info = header(yaml);
	if (!manual)
		for (const k of Object.keys(fields))
			check(
				JSON.stringify(info.props[k]) === JSON.stringify(p[k]),
				"无法无损修改 " + fields[k] + "，请使用 YAML 编辑",
			);
	const boundary = old?.closing || nl + "---" + nl;
	return (
		(old?.opening || "---" + nl) +
		yaml +
		boundary +
		(p.body && !boundary.endsWith("\n") ? nl : "") +
		p.body.replace(/\r?\n/g, nl)
	);
}
const md = new MarkdownIt({ html: true });
export function pictureRefs(p) {
	const values = [];
	if (p.cover) values.push({ url: p.cover, cover: true });
	const add = (url) => {
		if (url && !/^(data:|#)/i.test(url)) values.push({ url, cover: false });
	};
	function visit(token) {
		if (token.type === "image") add(token.attrGet("src"));
		if (token.type === "html_inline" || token.type === "html_block") {
			const html = token.content.replace(
				/<!--[\s\S]*?-->|<(script|style|pre|code)\b[^>]*>[\s\S]*?<\/\1>/gi,
				"",
			);
			for (const m of html.matchAll(/<img\b[^>]*?\ssrc\s*=\s*(?:"([^"]+)"|'([^']+)'|([^\s>]+))/gi))
				add(md.utils.unescapeAll(m[1] || m[2] || m[3]));
		}
	}
	for (const token of md.parse(p.body, {})) {
		visit(token);
		for (const child of token.children || []) visit(child);
	}
	return values;
}
export function refs(p) {
	const values = pictureRefs(p).map((x) => x.url);
	return [
		...new Set(
			values
				.filter((x) => x && !/^(https?:|data:|\/|#)/i.test(x))
				.map((x) => {
					let uri = x.split(/[?#]/)[0];
					try {
						uri = decodeURIComponent(uri);
					} catch {}
					return posix.join(posix.dirname(p.path), uri);
				}),
		),
	];
}

// A hand-written post can rely on its original path until the editor renames it.
function pinBeforeRename(raw, rel) {
	const old = parse(raw);
	if (old.error || old.props.cover.trim() || old.props.autoCover) return raw;
	return encode({ ...old.props, body: old.body, autoCover: defaultIllustration(rel) }, old);
}

export class Library {
	constructor(root, home) {
		this.root = fs.realpathSync(root);
		this.dir = inside(this.root, prefix.slice(0, -1));
		this.repo = digest(this.root).slice(0, 16);
		this.home = mkdir(home || path.join(os.homedir(), ".bianco-editor", this.repo));
		this.indexFile = path.join(this.home, "index.json");
		this.index = readJson(this.indexFile, { ids: {}, removed: {}, previous: {} });
		this.historyDir = mkdir(path.join(this.home, "history"));
		this.bin = mkdir(path.join(this.home, "trash"));
		this.settings = path.join(this.home, "settings.json");
		this.config = readJson(this.settings, {
			url: "https://picsur.kbxx.cc",
			key: "",
			store: "picsur",
			webp: true,
			quality: 85,
			width: 2560,
			days: 30,
		});
	}
	persist() {
		atomic(this.indexFile, JSON.stringify(this.index));
	}
	file(rel) {
		return inside(this.dir, rel);
	}
	md(rel) {
		check(/\.md$/i.test(rel), "仅支持 Markdown 文件");
		return this.file(rel);
	}
	info(rel, raw, changed, id) {
		const { props, error, yaml, body, custom } = parse(raw);
		const slug = custom || route(rel);
		return {
			...props,
			id,
			path: rel,
			slug,
			changed,
			version: digest(raw),
			body,
			yaml,
			error,
			title: error ? posix.basename(rel, ".md") : props.title,
			illustration: props.autoCover || defaultIllustration(rel),
		};
	}
	read(rel) {
		const f = this.md(rel);
		check(fs.existsSync(f), "文章已移动或删除，当前内容已保留", 409);
		if (!this.index.ids[rel]) {
			let id = parseInt(digest(rel).slice(0, 12), 16);
			while (this.index.removed[id] || Object.values(this.index.ids).includes(id)) id++;
			this.index.ids[rel] = id;
		}
		const id = this.index.ids[rel];
		const p = this.info(rel, fs.readFileSync(f, "utf8"), 0, id);
		if (this.index.edited?.[id] === p.version) p.changed = fs.statSync(f).mtimeMs;
		return p;
	}
	list() {
		const list = [];
		const scan = (rel = "") => {
			for (const item of fs.readdirSync(rel ? this.file(rel) : this.dir, { withFileTypes: true })) {
				if (item.name.startsWith(".") || item.isSymbolicLink()) continue;
				const file = posix.join(rel, item.name);
				if (item.isDirectory()) scan(file);
				if (item.isFile() && /\.md$/i.test(file)) list.push(this.read(file));
			}
		};
		scan();
		for (const [id, r] of Object.entries(this.index.removed)) {
			list.push({
				...this.info(r.path, fs.readFileSync(path.join(this.bin, id + ".md"), "utf8"), r.time, +id),
				trash: true,
			});
		}
		return list;
	}
	assert(p) {
		const disk = this.read(p.path);
		check(
			disk.version === p.version && disk.id === p.id,
			"文章已被其他窗口或程序修改，请对比磁盘版本",
			409,
		);
		return disk;
	}
	unique(rel, id, custom) {
		const others = this.list().filter((p) => !p.trash && p.id !== id);
		const key = custom || route(rel);
		check(
			key && !key.startsWith("/") && !key.split("/").some((x) => !x || x === "." || x === ".."),
			"文章 URL 无效",
		);
		check(
			!others.some((p) => p.slug === key || p.path.toLowerCase() === rel.toLowerCase()),
			"文章地址与现有文章重复，请修改目录名",
			409,
		);
	}
	next(base, except) {
		const all = this.list().filter((p) => !p.trash && p.id !== except);
		for (let i = 1; i < 10000; i++) {
			const stem = safeName(base) + (i === 1 ? "" : "-" + i),
				rel = stem + "/index.md";
			if (!fs.existsSync(this.file(stem)) && !all.some((p) => p.slug === route(rel))) return rel;
		}
		throw Error("无法生成唯一目录名");
	}
	history(id) {
		check(Number.isSafeInteger(id), "无效文章 ID");
		const dir = path.join(this.historyDir, String(id));
		if (!fs.existsSync(dir)) return [];
		return fs
			.readdirSync(dir)
			.filter((f) => /^\d+\.json$/.test(f))
			.sort()
			.map((f) => readJson(path.join(dir, f)));
	}
	snapshot(p, force = true) {
		const history = this.history(p.id),
			last = history.at(-1),
			now = Date.now();
		if (last?.version === p.version || (!force && last && now - last.when < 300000)) return;
		const dir = path.join(this.historyDir, String(p.id));
		const when = Math.max(now, (last?.when || 0) + 1);
		atomic(
			path.join(dir, when + ".json"),
			JSON.stringify({ ...p, when, time: new Date(when).toLocaleString("zh-CN") }),
		);
		for (const item of history)
			if (item.when < now - this.config.days * 86400000)
				fs.rmSync(path.join(dir, item.when + ".json"), { force: true });
	}
	save(input, { manual = false, auto = true, force = false } = {}) {
		const p = { ...input };
		check(Number.isSafeInteger(p.id) && p.id >= 0 && typeof p.body === "string", "缺少文章内容");
		const old = p.path ? this.assert(p) : null;
		if (!old) {
			check(!this.list().some((a) => a.id === p.id), "文章标识重复，请恢复新副本", 409);
			p.path = this.next(p.stem || p.title);
			p.draft = true;
			p.autoCover ||= pickIllustration();
		} else {
			p.autoCover = old.autoCover;
			if (!p.autoCover && old.cover.trim() && !p.cover.trim()) p.autoCover = old.illustration;
		}
		const file = this.md(p.path);
		const raw = old ? fs.readFileSync(file, "utf8") : null;
		if (
			old &&
			!manual &&
			auto &&
			!old.draft &&
			p.updated === old.updated &&
			["title", "body", "tags", "desc", "cat", "cover", "lang"].some(
				(k) => JSON.stringify(old[k]) !== JSON.stringify(p[k]),
			)
		)
			p.updated = today();
		const next = encode(p, raw === null ? null : parse(raw), manual);
		if (next === raw) return old;
		this.unique(p.path, p.id, parse(next).custom);
		if (old) this.snapshot(old, force || manual);
		else {
			mkdir(this.file(posix.dirname(p.path) + "/images"));
		}
		atomic(file, next, old?.version ?? null);
		this.index.ids[p.path] = p.id;
		this.index.edited ??= {};
		this.index.edited[p.id] = digest(next);
		this.persist();
		return this.read(p.path);
	}
	remove(p) {
		const disk = this.assert(p);
		this.snapshot(disk);
		const src = this.md(p.path),
			target = path.join(this.bin, p.id + ".md");
		fs.copyFileSync(src, target, fs.constants.COPYFILE_EXCL);
		check(digest(fs.readFileSync(target)) === p.version, "备份期间文件变动，请检查", 409);
		this.index.removed[p.id] = { path: p.path, time: Date.now() };
		delete this.index.ids[p.path];
		this.persist();
		fs.unlinkSync(src);
	}
	restore(id, newName) {
		const record = this.index.removed[id];
		check(record, "找不到回收站记录");
		const file = path.join(this.bin, id + ".md"),
			raw = fs.readFileSync(file, "utf8");
		let rel = record.path;
		if (newName) rel = posix.join(posix.dirname(rel), safeName(newName) + ".md");
		this.unique(rel, id, parse(raw).custom);
		atomic(this.md(rel), rel === record.path ? raw : pinBeforeRename(raw, record.path), null);
		this.index.ids[rel] = id;
		delete this.index.removed[id];
		this.persist();
		fs.unlinkSync(file);
		return this.read(rel);
	}
	purge(id) {
		check(Number.isSafeInteger(id) && this.index.removed[id], "找不到回收站记录");
		delete this.index.removed[id];
		this.persist();
		fs.unlinkSync(path.join(this.bin, id + ".md"));
	}
	move(input, stem, copy = false) {
		const p = this.assert(input);
		check(!p.error, "请先修复文章属性");
		const name = safeName(stem);
		const nest = p.path.endsWith("/index.md");
		const dest = copy
			? this.next(name)
			: nest
				? posix.join(posix.dirname(posix.dirname(p.path)), name, "index.md")
				: posix.join(posix.dirname(p.path), name + ".md");
		const src = this.md(p.path),
			target = this.md(dest);
		check(!fs.existsSync(target), "目标已存在");
		const raw = fs.readFileSync(src, "utf8");
		check(!copy || !parse(raw).custom, "先在 YAML 中移除自定义 slug，或另建文章");
		this.unique(dest, copy ? null : p.id, parse(raw).custom);
		this.snapshot(p);
		if (copy) {
			const q = { ...p, title: stem, draft: true, date: today(), updated: "" };
			q.autoCover = pickIllustration([p.illustration]);
			for (const img of refs(p)) {
				check(imageExt.test(img), "不支持复制该资源");
				const from = this.file(img),
					rel = "./images/" + digest(img).slice(0, 6) + "-" + posix.basename(img),
					to = this.file(posix.join(posix.dirname(dest), rel));
				mkdir(path.dirname(to));
				fs.copyFileSync(from, to, fs.constants.COPYFILE_EXCL);
				const old = posix.relative(posix.dirname(p.path), img);
				if ([old, "./" + old].includes(q.cover)) q.cover = rel;
				q.body = q.body.replace(/(!\[[^\]\n]*\]\(\s*<?)([^>\n)]+)(>?[ \t]*\))/g, (m, a, b, c) =>
					[old, "./" + old].includes(b) ? a + rel + c : m,
				);
			}
			atomic(target, encode(q, parse(raw)), null);
		} else {
			const pinned = pinBeforeRename(raw, p.path);
			let from = src,
				to = target;
			if (nest) {
				const oldDir = path.dirname(src);
				check(
					!fs.existsSync(path.dirname(target)) &&
						fs.readdirSync(oldDir).every((n) => ["index.md", "images"].includes(n)),
					"请检查目标目录和同目录其他文件",
				);
				const folder = this.file(posix.dirname(p.path) + "/images");
				if (fs.existsSync(folder))
					check(
						fs
							.readdirSync(folder, { withFileTypes: true })
							.every((e) => e.isFile() && imageExt.test(e.name)),
						"图片目录含其他文件",
					);
				check(
					!this.list().some(
						(o) => o.id !== p.id && refs(o).some((x) => x.startsWith(posix.dirname(p.path) + "/")),
					),
					"其他文章仍在引用此目录的图片",
				);
				from = oldDir;
				to = path.dirname(target);
			}
			if (pinned !== raw) atomic(src, pinned, p.version);
			try {
				fs.renameSync(from, to);
			} catch (error) {
				if (pinned !== raw) atomic(src, raw, digest(pinned));
				throw error;
			}
			this.index.previous[p.id] ??= [];
			this.index.previous[p.id].push(
				p.path,
				...(nest ? refs(p).filter((x) => x.startsWith(posix.dirname(p.path) + "/")) : []),
			);
			delete this.index.ids[p.path];
			this.index.ids[dest] = p.id;
		}
		const result = this.read(dest);
		this.persist();
		return result;
	}
}
