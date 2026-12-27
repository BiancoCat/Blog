import { getSortedPosts } from "@utils/content-utils";
import { homeCover, renderThumbnail, type Thumbnail } from "@utils/home-cover";
import type { APIRoute } from "astro";

export async function getStaticPaths() {
	const unique = new Map<string, Thumbnail>();
	for (const post of await getSortedPosts()) {
		for (const thumb of (await homeCover(post)).thumbs)
			unique.set(thumb.id, thumb);
	}
	return [...unique.values()].map((thumb) => ({
		params: { id: thumb.id },
		props: { thumb },
	}));
}

export const GET: APIRoute<{ thumb: Thumbnail }> = async ({ props }) => {
	const webp = await renderThumbnail(props.thumb);
	return new Response(new Uint8Array(webp), {
		headers: { "Content-Type": "image/webp" },
	});
};
