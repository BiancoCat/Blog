import rss from "@astrojs/rss";
import { getSortedPosts } from "@utils/content-utils";
import { url } from "@utils/url-utils";
import { archivedUrl } from "@utils/image-archive";
import type { APIContext } from "astro";
import MarkdownIt from "markdown-it";
import sanitizeHtml from "sanitize-html";
import { siteConfig } from "@/config";

const parser = new MarkdownIt();

function stripInvalidXmlChars(str: string): string {
	return str.replace(
		// biome-ignore lint/suspicious/noControlCharactersInRegex: https://www.w3.org/TR/xml/#charsets
		/[\x00-\x08\x0B\x0C\x0E-\x1F\x7F-\x9F\uFDD0-\uFDEF\uFFFE\uFFFF]/g,
		"",
	);
}

export async function GET(context: APIContext) {
	const blog = await getSortedPosts();

	return rss({
		title: siteConfig.title,
		description: siteConfig.subtitle || "No description",
		site: context.site ?? context.url.origin,
		items: blog.map((post) => {
			const content =
				typeof post.body === "string" ? post.body : String(post.body || "");
			const cleanedContent = stripInvalidXmlChars(content);
			return {
				title: post.data.title,
				pubDate: post.data.published,
				description: post.data.description || "",
				link: url(`/posts/${post.slug}/`),
				content: sanitizeHtml(parser.render(cleanedContent), {
					allowedTags: sanitizeHtml.defaults.allowedTags.concat(["img"]),
					transformTags: {
						img: (tagName, attribs) => {
							const backup = archivedUrl(attribs.src || "");
							if (backup) attribs.src = new URL(backup, context.site ?? context.url.origin).href;
							return { tagName, attribs };
						},
					},
					// 相对路径的图片在订阅源里无法解析，直接去掉，避免坏图
					exclusiveFilter: (frame) =>
						frame.tag === "img" &&
						!/^(https?:)?\/\//i.test(frame.attribs.src || ""),
				}),
			};
		}),
		customData: `<language>${siteConfig.lang}</language>`,
	});
}
