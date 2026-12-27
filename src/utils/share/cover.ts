import type { CollectionEntry } from "astro:content";
import { readFile } from "node:fs/promises";
import path from "node:path";
import sharp from "sharp";
import { siteConfig } from "../../config";
import { archivedFile } from "../image-archive";
import mail from "./mail.svg.txt?raw";

async function coverBytes({ id, data: { image } }: CollectionEntry<"posts">) {
	if (/^(https?:)?\/\//i.test(image)) {
		const backup = archivedFile(image);
		if (backup) return readFile(backup);
		const source = new URL(image, "https://localhost");
		if (
			source.protocol !== "https:" ||
			!siteConfig.seo.shareImageHosts.includes(source.host)
		)
			throw new Error("unlisted cover host");
		const res = await fetch(source, {
			redirect: "error",
			signal: AbortSignal.timeout(8500),
		});
		if (!res.ok || !res.body) throw new Error(`HTTP ${res.status}`);
		const chunks = [];
		let length = 0;
		for await (const bytes of res.body) {
			length += bytes.byteLength;
			if (length > 12 * 1024 * 1024) throw new Error("image exceeds 12 MB");
			chunks.push(bytes);
		}
		return Buffer.concat(chunks);
	}
	const root = path.resolve(
		image.startsWith("/") ? "public" : "src/content/posts",
	);
	const file = image.startsWith("/")
		? path.resolve(root, `.${image}`)
		: path.resolve(root, path.dirname(id), image);
	if (
		!file.startsWith(root + path.sep) ||
		!/\.(png|jpe?g|gif|webp|avif|svg|tiff?)$/i.test(file)
	)
		throw new Error("invalid local cover path");
	return readFile(file);
}

export async function stampArt(post: CollectionEntry<"posts">) {
	if (!post.data.image) return mail;
	try {
		const { zoom, y } = post.data.shareCrop ?? { zoom: 1, y: 0.5 };
		const width = Math.round(686 * zoom);
		const height = Math.round(514 * zoom);
		const img = await sharp(await coverBytes(post), {
			limitInputPixels: 40000000,
		})
			.rotate()
			.resize(width, height, { fit: "cover" })
			.extract({
				left: Math.floor((width - 686) / 2),
				top: Math.round((height - 514) * y),
				width: 686,
				height: 514,
			})
			.png()
			.toBuffer();
		return `<rect x="20" y="20" width="343" height="257" fill="#f8f3e9"/>
		  <image x="20" y="20" width="343" height="257" xlink:href="data:image/png;base64,${img.toString("base64")}"/>
		  ${zoom > 1 ? '<rect x="20" y="20" width="343" height="257" fill="url(#shade)"/>' : ""}`;
	} catch (error) {
		console.warn(`[share] ${post.id}: using cat illustration (${error})`);
		return mail;
	}
}
