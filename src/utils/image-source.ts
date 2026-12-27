import { getImage } from "astro:assets";
import path from "node:path";
import { url } from "./url-utils";

const images = import.meta.glob<ImageMetadata>(
	"/src/**/*.{avif,gif,jpg,jpeg,png,svg,webp,tif,tiff,AVIF,GIF,JPG,JPEG,PNG,SVG,WEBP,TIF,TIFF}",
	{ import: "default" },
);

// Resolve article-relative images the same way for the page and its metadata.
export async function imageSource(src: string, basePath: string) {
	if (/^(?:https?:|data:|\/\/)/i.test(src)) return src;
	if (src.startsWith("/")) return url(src);

	const file = path.posix.join("/src", basePath.replaceAll("\\", "/"), src);
	const load = images[file];
	if (!load) throw new Error(`Image file not found: ${file}`);
	return load();
}

export async function coverUrl(src: string, basePath: string, site: URL) {
	if (!src || src.startsWith("data:")) return undefined;
	const source = await imageSource(src, basePath);
	const href =
		typeof source === "string" ? source : (await getImage({ src: source })).src;
	return new URL(href, site).href;
}
