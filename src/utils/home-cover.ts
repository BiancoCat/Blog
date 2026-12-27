import type { CollectionEntry } from "astro:content";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import sharp from "sharp";
import { siteConfig } from "../config";
import { localCoverFile } from "./cover-file";
import { postCover } from "./illustrations.mjs";
import { url } from "./url-utils";

const letter = siteConfig.theme === "letter";
const quality = 86;
const limitInputPixels = 40_000_000;

// The letter stamp is 11rem wide on desktop and about a quarter of the
// viewport on phones. Classic uses a wider, variable-aspect frame.
const widths = letter ? [208, 352] : [480, 960];
const sizes = letter
	? "(max-width: 540px) clamp(81px, 25vw, 112px), (max-width: 767px) clamp(81px, 26vw, 133px), 176px"
	: "(max-width: 767px) 94vw, 360px";

export type Thumbnail = {
	id: string;
	file: string;
	width: number;
	height: number;
};

async function variants(id: string, image: string): Promise<Thumbnail[]> {
	const file = localCoverFile(id, image);
	if (!file) return [];
	try {
		const bytes = await readFile(file);
		const meta = await sharp(bytes, { limitInputPixels }).metadata();
		if ((meta.pages ?? 1) > 1 || meta.format === "svg") return [];
		const [w, h] =
			(meta.orientation ?? 1) >= 5
				? [meta.height, meta.width]
				: [meta.width, meta.height];
		// Match object-fit: cover without enlarging small illustrations.
		const maxWidth = letter ? Math.min(w, Math.floor((h * 4) / 3)) : w;
		if (maxWidth < 4) return [];
		const input = new Uint8Array(
			bytes.buffer,
			bytes.byteOffset,
			bytes.byteLength,
		);
		const key = createHash("sha256").update(input).digest("hex").slice(0, 20);
		const usable = new Set(widths.map((size) => Math.min(size, maxWidth)));
		return [...usable].map((width) => {
			const height = Math.max(1, Math.round(width * (letter ? 3 / 4 : h / w)));
			return {
				file,
				width,
				height,
				id: `${key}-${width}x${height}-q${quality}`,
			};
		});
	} catch (error) {
		console.warn(`[thumbnail] ${id}: using original cover (${error})`);
		return [];
	}
}

// Automatic artwork belongs exclusively to the paginated home list.
// Leave data.image empty for the article, structured data and share card.
export async function homeCover(entry: CollectionEntry<"posts">) {
	const image = postCover(entry.id, entry.data);
	const thumbs = await variants(entry.id, image);
	return { image, thumbs };
}

export function thumbnailAttrs(thumbs: Thumbnail[]) {
	if (!thumbs.length) return;
	const href = (t: Thumbnail) => url(`/thumbnails/${t.id}.webp`);
	const first = thumbs[0];
	return {
		src: href(first),
		width: first.width,
		height: first.height,
		srcset: thumbs.map((t) => `${href(t)} ${t.width}w`).join(", "),
		sizes,
	};
}

export function renderThumbnail({ file, width, height }: Thumbnail) {
	return sharp(file, { limitInputPixels })
		.rotate()
		.resize(width, height, { fit: "cover", kernel: sharp.kernel.lanczos3 })
		.webp({ quality, smartSubsample: true, effort: 5 })
		.toBuffer();
}
