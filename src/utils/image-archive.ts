import { existsSync } from "node:fs";
import { url } from "./url-utils";

type Manifest = {
	post: string;
	images: { url: string; path: string; archivedAt: string }[];
};
const all = import.meta.glob<Manifest>("/src/data/image-archive/*.json", { eager: true, import: "default" });
const posts = new Map<string, Record<string, string>>();
const byUrl = new Map<string, { path: string; time: string }>();
for (const record of Object.values(all)) {
	const map: Record<string, string> = {};
	for (const img of record.images) {
		if (
			!/^https?:\/\//i.test(img.url) ||
			!/^public\/image-backup\/\d{4}\/[a-f0-9]{12}\/(?:cover|\d{3,})(?:-[a-f0-9]{16})?\.(?:png|webp|jpg|avif|gif|tiff)$/.test(
				img.path,
			) ||
			!existsSync(img.path)
		)
			continue;
		map[img.url] = url(img.path.slice("public".length));
		if ((byUrl.get(img.url)?.time || "") < img.archivedAt)
			byUrl.set(img.url, { path: img.path, time: img.archivedAt });
	}
	posts.set(record.post, map);
}

export const articleImages = (postId: string) => posts.get(postId.replaceAll("\\", "/"));
export function archivedFile(src: string) {
	if (!/^(?:https?:)?\/\//i.test(src)) return;
	try {
		const u = new URL(src, "https://localhost");
		u.hash = "";
		return byUrl.get(u.href)?.path;
	} catch {
		return;
	}
}
export function archivedUrl(src: string) {
	const path = archivedFile(src);
	return path && url(path.slice("public".length));
}
