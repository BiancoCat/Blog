import fs from "node:fs";
import path from "node:path";
import sharp from "sharp";
import { check, atomic, digest, refs } from "./library.mjs";

export function settings(lib) {
	const { key, ...values } = lib.config;
	return { ...values, connected: !!key };
}
export function configure(lib, input) {
	const url = new URL(input.url);
	check(
		url.protocol === "https:" && !url.username && !url.password && !url.search && !url.hash,
		"请填写 HTTPS 图床地址",
	);
	const base = url.href.replace(/\/+$/, "");
	const key = input.clear ? "" : input.key?.trim() || (base === lib.config.url ? lib.config.key : "");
	check(!/[\r\n]/.test(key), "无效密钥");
	const num = (v, min, max) => Math.max(min, Math.min(max, Math.round(Number(v) || min)));
	const config = {
		url: base,
		key,
		store: input.store === "local" ? "local" : "picsur",
		webp: !!input.webp,
		quality: num(input.quality, 10, 100),
		width: num(input.width, 320, 10000),
		days: num(input.days, 1, 3650),
	};
	atomic(lib.settings, JSON.stringify(config));
	lib.config = config;
	return settings(lib);
}
export async function importImage(lib, { post, data, original }) {
	lib.assert(post);
	const bytes = Buffer.from(data, "base64");
	check(bytes.length && bytes.length <= 24 * 1024 * 1024, "图片大小上限 24 MB");
	const img = sharp(bytes, { animated: true, limitInputPixels: 80000000 });
	const info = await img.metadata();
	check(["webp", "png", "jpeg", "gif", "svg", "heif"].includes(info.format), "图片格式不支持");
	const config = lib.config;
	const convert =
		!original && config.webp && (info.pages || 1) === 1 && !["svg", "gif"].includes(info.format);
	const out = convert
		? await img
				.rotate()
				.resize({ width: config.width, withoutEnlargement: true })
				.webp({ quality: config.quality })
				.toBuffer()
		: bytes;
	const ext = convert ? "webp" : { jpeg: "jpg", heif: "avif" }[info.format] || info.format;
	const ref = "./images/bianco-" + digest(out).slice(0, 20) + "." + ext;
	const file = lib.file(path.posix.join(path.posix.dirname(post.path), ref));
	if (!fs.existsSync(file)) atomic(file, out, null);
	const originalFile = path.join(lib.home, "originals", digest(bytes) + "." + info.format);
	if (!fs.existsSync(originalFile)) atomic(originalFile, bytes, null);
	return { ref, upload: config.store === "picsur" && !!config.key && ext !== "svg" };
}
export async function uploadImage(lib, { post, ref }, request = fetch, archive) {
	const disk = lib.assert(post);
	const { key, url, store } = lib.config;
	check(key && store === "picsur", "请先配置 Picsur");
	check(/^\.\/images\/bianco-[\da-f]{20}\.(?:jpg|webp|gif|png|avif)$/.test(ref), "请选择本地导入的图片");
	const rel = path.posix.join(path.posix.dirname(post.path), ref);
	check(refs(disk).includes(rel), "图片已从文章移除");
	const bytes = fs.readFileSync(lib.file(rel)),
		ext = path.extname(rel);
	check(ref.includes(digest(bytes).slice(0, 20)), "图片内容已发生变化");
	const form = new FormData();
	form.set(
		"image",
		new Blob([bytes], { type: "image/" + (ext === ".jpg" ? "jpeg" : ext.slice(1)) }),
		path.basename(rel),
	);
	const res = await request(url + "/api/image/upload", {
		method: "POST",
		redirect: "error",
		headers: { Authorization: "Api-Key " + key },
		body: form,
		signal: AbortSignal.timeout(60000),
	});
	check(res.ok, "Picsur 上传失败 HTTP " + res.status);
	const id = (await res.json()).data?.id;
	check(typeof id === "string" && /^[\da-z-]+$/i.test(id), "Picsur 返回的图片 ID 无效");
	const source = url + "/i/" + id + ext;
	archive?.remember(source, rel, digest(bytes));
	return source;
}
