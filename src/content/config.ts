import { defineCollection, z } from "astro:content";
import { illustrations } from "../utils/illustrations.mjs";

const postsCollection = defineCollection({
	schema: z.object({
		title: z.string(),
		published: z.date(),
		updated: z.date().optional(),
		draft: z.boolean().optional().default(false),
		description: z.string().optional().default(""),
		image: z.string().trim().nullish().transform((value) => value ?? ""),
		autoCover: z.number().int().min(1).max(illustrations.length).optional(),
		shareCrop: z.object({
			zoom: z.number().min(1).max(3).default(1),
			y: z.number().min(0).max(1).default(0.5),
		}).optional(),
		tags: z.array(z.string()).optional().default([]),
		category: z.string().optional().nullable().default(""),
		lang: z.string().optional().default(""),

		/* For internal use */
		prevTitle: z.string().default(""),
		prevSlug: z.string().default(""),
		nextTitle: z.string().default(""),
		nextSlug: z.string().default(""),
	}),
});
const specCollection = defineCollection({
	schema: z.object({}),
});
export const collections = {
	posts: postsCollection,
	spec: specCollection,
};
