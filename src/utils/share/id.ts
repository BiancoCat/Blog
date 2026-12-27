import type { CollectionEntry } from "astro:content";
import { createHash } from "node:crypto";

// Short ASCII URLs also work for deeply nested, Chinese-language slugs.
export function cardId({ slug, data }: CollectionEntry<"posts">) {
	const { title, category, tags, published, image, shareCrop } = data;
	const key = JSON.stringify([
		slug,
		title,
		category,
		tags[0],
		published,
		image,
		shareCrop,
	]);
	return createHash("sha256").update(key).digest("hex").slice(0, 20);
}
