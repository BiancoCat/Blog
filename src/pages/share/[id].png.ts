import type { CollectionEntry } from "astro:content";
import { getSortedPosts } from "@utils/content-utils";
import { renderCard } from "@utils/share/card";
import { cardId } from "@utils/share/id";
import type { APIRoute } from "astro";

export async function getStaticPaths() {
	return (await getSortedPosts()).map((post) => ({
		params: { id: cardId(post) },
		props: { post },
	}));
}

export const GET: APIRoute<{ post: CollectionEntry<"posts"> }> = async ({
	props,
	site,
	url,
}) => {
	const png = await renderCard(props.post, (site ?? url).hostname);
	return new Response(new Uint8Array(png), {
		headers: { "Content-Type": "image/png" },
	});
};
