import fs from "node:fs";
import { posix } from "node:path";
import { randomBytes } from "node:crypto";
import sharp from "sharp";
import { atomic, check, digest, inside, imageExt, pictureRefs, prefix } from "./library.mjs";
import { download, maxBytes } from "./download.mjs";

const indexes = "src/data/image-archive/";
const storage = "public/image-backup/";
const assetPattern =
	/^public\/image-backup\/\d{4}\/[0-9a-f]{12}\/(?:cover|\d{3,})(?:-[0-9a-f]{16})?\.(?:webp|png|jpg|gif|avif|tiff)$/;
const indexName = (id) => indexes + id + ".json";

function loadIndexes(root) {
	const dir = inside(root, indexes.slice(0, -1));
	const data = [];
	if (fs.existsSync(dir))
		for (const name of fs.readdirSync(dir)) {
			if (!/^[a-f0-9]{12}\.json$/.test(name)) continue;
			const text = fs.readFileSync(inside(root, indexes + name), "utf8");
			const record = JSON.parse(text);
			check(
				record.id + ".json" === name && Array.isArray(record.images) && /^\d{4}$/.test(record.year),
				"归档索引格式错误 " + name,
			);
			data.push({ ...record, version: digest(text) });
		}
	return data;
}

function addresses(post) {
	const seen = new Map();
	for (const item of pictureRefs(post)) {
		if (!item.url || /^(data:|#)/i.test(item.url)) continue;
		const remote = /^(?:https?:)?\/\//i.test(item.url);
		let url = item.url,
			localPath = "";
		if (remote) {
			try {
				const source = new URL(url, "https://localhost");
				source.hash = "";
				url = source.href;
			} catch {}
		} else {
			let file = url.split(/[?#]/)[0];
			try {
				file = decodeURIComponent(file);
			} catch {}
			if (file.startsWith("/")) localPath = "public/" + file.slice(1);
			else {
				const rel = posix.join(posix.dirname(post.path), file);
				if (!rel.startsWith("../")) localPath = prefix + rel;
			}
		}
		const key = remote ? url : localPath || url;
		if (!seen.has(key)) seen.set(key, { url, localPath, local: !remote, cover: item.cover });
	}
	return [...seen.values()];
}

async function imageInfo(bytes, local = false) {
	check(bytes.length && (local || bytes.length <= maxBytes), "图片为空或超过 24 MB");
	const image = sharp(bytes, { limitInputPixels: 80000000, failOn: "warning" });
	const info = await image.metadata();
	const ext = {
		jpeg: "jpg",
		png: "png",
		webp: "webp",
		gif: "gif",
		heif: "avif",
		tiff: "tiff",
		svg: local ? "svg" : null,
	}[info.format];
	check(ext && info.width && info.height, "不支持的图片格式");
	// Force a real decode, so an error page or truncated transfer cannot replace a backup.
	if (!local) await image.resize(8, 8, { fit: "inside" }).raw().toBuffer();
	return { ext, width: info.width, height: info.height, bytes: bytes.length, sha256: digest(bytes) };
}
function verified(lib, item) {
	if (
		!item ||
		!assetPattern.test(item.path) ||
		!Number.isSafeInteger(item.width) ||
		!Number.isSafeInteger(item.height)
	)
		return false;
	const file = inside(lib.root, item.path);
	return (
		fs.existsSync(file) &&
		fs.statSync(file).isFile() &&
		fs.statSync(file).size === item.bytes &&
		digest(fs.readFileSync(file)) === item.sha256
	);
}
function sameRecord(a, b) {
	return a?.url === b.url && a.path === b.path && a.sha256 === b.sha256 && a.cover === b.cover;
}

export class ImageArchive {
	constructor(lib, request = download) {
		this.lib = lib;
		this.request = request;
		this.errors = new Map();
		this.ids = new Map();
		this.uploads = new Map();
		this.cache = new Map();
	}
	remember(url, file, sha256) {
		this.uploads.set(url, { file, sha256 });
	}
	async bytes(url) {
		const cached = this.uploads.get(url);
		if (cached) {
			const file = this.lib.file(cached.file);
			if (fs.existsSync(file)) {
				const bytes = fs.readFileSync(file);
				if (digest(bytes) === cached.sha256) return bytes;
			}
		}
		return this.request(url);
	}
	async localInfo(rel) {
		check(imageExt.test(rel), "本地图片路径有误");
		const file = inside(this.lib.root, rel);
		const stat = fs.statSync(file, { throwIfNoEntry: false });
		check(stat?.isFile(), "本地图片不存在");
		const key = stat.mtimeMs + ":" + stat.size;
		if (this.cache.get(rel)?.key !== key) {
			const info = await imageInfo(fs.readFileSync(file), true);
			this.cache.set(rel, { key, info });
		}
		return this.cache.get(rel).info;
	}
	// Album IDs are saved with the article path in Git, not derived from titles.
	book(p, records) {
		const previous = this.lib.index.previous[p.id] || [];
		const known =
			records.find((b) => b.post === p.path) ||
			records.find((b) => previous.includes(b.post) || b.id === this.ids.get(p.id));
		const id = known?.id || this.ids.get(p.id) || randomBytes(6).toString("hex");
		this.ids.set(p.id, id);
		return known || { id, year: p.date.slice(0, 4), images: [] };
	}
	async catalog() {
		const records = loadIndexes(this.lib.root),
			books = [],
			photos = [];
		for (const p of this.lib.list()) {
			if (p.trash || p.error || p.draft) continue;
			const refs = addresses(p);
			if (!refs.length) continue;
			const b = this.book(p, records);
			const book = { id: b.id, pid: p.id, path: p.path, date: p.date, title: p.title, year: b.year };
			books.push(book);
			for (const [i, ref] of refs.entries()) {
				const { url, local, cover, localPath } = ref;
				const old = b.images.find((x) => x.url === url);
				let image,
					reason = "";
				try {
					if (local) image = { ...(await this.localInfo(localPath)), path: localPath };
					else if (verified(this.lib, old)) image = old;
				} catch (e) {
					reason = e.message;
				}
				const error = this.errors.get(url);
				if (!local && error) reason = error;
				const source = local ? "local" : url.startsWith(this.lib.config.url + "/") ? "picsur" : "web";
				const file = image?.path || localPath;
				const key = digest(b.id + "\n" + url).slice(0, 24);
				photos.push({
					key,
					bookId: b.id,
					url,
					local,
					source,
					i: cover ? 0 : i + Number(!refs[0].cover),
					filename: posix.basename(file || url.split("?")[0]) || "未命名图片",
					path: file,
					managed: !!image,
					lost: local ? !image : !!error,
					reason,
					bytes: image?.bytes || 0,
					pixels: image ? image.width + " × " + image.height : "未知",
					sha256: image?.sha256,
					archivedAt: old?.archivedAt,
					indexed: !!image && b.post === p.path && sameRecord(old, { ...image, url, cover }),
				});
			}
		}
		return { books, photos };
	}
	// Read only validated files that are referenced by the selected article.
	files(p) {
		if (p.draft || p.trash) return [];
		const record = loadIndexes(this.lib.root).find((b) => b.post === p.path);
		const files = record ? [indexName(record.id)] : [];
		for (const ref of addresses(p)) {
			if (ref.local) {
				if (
					ref.localPath.startsWith("public/") &&
					imageExt.test(ref.localPath) &&
					fs.statSync(inside(this.lib.root, ref.localPath), { throwIfNoEntry: false })?.isFile()
				)
					files.push(ref.localPath);
				continue;
			}
			const item = record?.images.find((i) => i.url === ref.url);
			if (verified(this.lib, item)) files.push(item.path);
		}
		return [...new Set(files)];
	}

	async sync({ key, pid, verify = false, replace = "", rollback } = {}) {
		const { lib } = this,
			records = loadIndexes(lib.root);
		const items = [],
			jobs = new Map(),
			errors = [],
			changes = [];
		const assets = new Map(),
			sources = new Map();
		for (const b of records)
			for (const image of b.images) {
				if (!verified(lib, image)) continue;
				assets.set(image.sha256, image.path);
				if (!sources.has(image.url) || sources.get(image.url).archivedAt < image.archivedAt)
					sources.set(image.url, image);
			}
		for (const p of lib.list()) {
			if (p.draft || p.trash || p.error || (pid !== undefined && p.id !== pid)) continue;
			const b = this.book(p, records);
			const refs = addresses(p);
			const selected = (ref) => !key || digest(b.id + "\n" + ref.url).slice(0, 24) === key;
			if (key && !refs.some(selected)) continue;
			if (!refs.length && !b.images.length) continue;
			items.push({ p, b, refs, selected });
			for (const ref of refs) {
				if (!selected(ref) || ref.local || (!verify && sources.has(ref.url))) continue;
				jobs.set(ref.url, null);
			}
		}
		if (key) check(items.length, "图片引用已变化，请刷新");
		let saved = 0;
		const queue = [...jobs.keys()];
		const worker = async () => {
			while (queue.length) {
				const url = queue.shift();
				try {
					const data = verify ? await this.request(url) : await this.bytes(url);
					const info = await imageInfo(data);
					jobs.set(url, { data, info });
					this.errors.delete(url);
				} catch (e) {
					const message = e.message || "获取失败";
					this.errors.set(url, message);
					errors.push({ url, message });
				}
			}
		};
		await Promise.all(Array.from({ length: Math.min(4, queue.length) }, worker));
		for (const { p, b, refs, selected } of items) {
			// No public files may be created after a concurrent save changed this post.
			lib.assert(p);
			const images = [];
			const folder = storage + b.year + "/" + b.id + "/";
			let number = 0;
			for (const x of b.images) {
				if (x.path.startsWith(folder)) number = Math.max(number, parseInt(posix.basename(x.path), 10) || 0);
			}
			for (const ref of refs) {
				const { local, localPath, cover, url } = ref;
				const old = b.images.find((x) => x.url === url);
				if (!selected(ref)) {
					if (old) images.push(old);
					continue;
				}
				let info, filename;
				if (local) {
					try {
						info = await this.localInfo(localPath);
						filename = localPath;
					} catch (e) {
						errors.push({ url, message: e.message });
					}
				} else {
					const record = verified(lib, old) ? old : sources.get(url);
					const job = jobs.get(url);
					if (job) {
						info = job.info;
						if (record && record.sha256 !== info.sha256 && replace !== info.sha256) {
							changes.push({ url, sha256: info.sha256, bytes: info.bytes });
							info = null;
						} else {
							filename = assets.get(info.sha256);
							if (!filename) {
								const stem = cover ? "cover" : String(++number).padStart(3, "0");
								filename = folder + stem + "." + info.ext;
								if (fs.existsSync(inside(lib.root, filename)))
									filename = folder + stem + "-" + info.sha256.slice(0, 16) + "." + info.ext;
								const file = inside(lib.root, filename);
								if (fs.existsSync(file))
									check(digest(fs.readFileSync(file)) === info.sha256, "归档路径已存在，请检查 " + filename);
								else {
									atomic(file, job.data, null);
									rollback?.push(() => {
										if (fs.existsSync(file) && digest(fs.readFileSync(file)) === job.info.sha256)
											fs.unlinkSync(file);
									});
								}
								assets.set(info.sha256, filename);
							}
						}
					} else if (record) {
						info = record;
						filename = record.path;
					}
				}
				if (!info) {
					if (old) images.push(old);
					continue;
				}
				const entry = {
					url,
					cover,
					path: filename,
					width: info.width,
					height: info.height,
					bytes: info.bytes,
					sha256: info.sha256,
				};
				if (sameRecord(old, entry)) images.push(old);
				else {
					images.push({ ...entry, archivedAt: new Date().toISOString() });
					saved++;
				}
			}
			const manifest = { id: b.id, post: p.path, year: b.year, images };
			const json = JSON.stringify(manifest, null, 2) + "\n";
			if ((images.length || b.version) && digest(json) !== b.version) {
				lib.assert(p);
				const target = inside(lib.root, indexName(b.id));
				const prior = rollback && b.version ? fs.readFileSync(target) : null;
				atomic(target, json, b.version ?? null);
				rollback?.push(() => {
					if (!fs.existsSync(target) || digest(fs.readFileSync(target)) !== digest(json)) return;
					if (prior) atomic(target, prior, digest(json));
					else fs.unlinkSync(target);
				});
			}
		}
		return { saved, errors, changes };
	}
}
