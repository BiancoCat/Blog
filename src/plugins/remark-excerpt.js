// biome-ignore lint/suspicious/noShadowRestrictedNames: <toString from mdast-util-to-string>
import { toString } from "mdast-util-to-string";
import { EXIT, visit } from "unist-util-visit";

// Search snippets use prose, separately from the longer visible card excerpt.
function searchSummary(tree, title) {
	const paragraphs = [];
	visit(tree, "paragraph", (node, _, parent) => {
		// Skip lists of commands or settings, but allow introductory quotes.
		if (parent.type !== "root" && parent.type !== "blockquote") return;
		const text = toString(node, { includeImageAlt: false, includeHtml: false })
			.replace(/[\u200B\uFEFF]/g, "")
			.replace(/https?:\/\/[^\s，。；]+/g, "")
			.replace(/\s+/g, " ")
			.trim();
		if (!text || text === title || /[:：]$/.test(text)) return;
		paragraphs.push(text);
		if (text.length >= 36 || paragraphs.length === 4) return EXIT;
	});
	const intro = paragraphs.find((p) => p.length >= 36) || paragraphs.join(" ");
	// Prefer an explicit summary when a longer anecdote precedes it.
	const prose =
		intro.match(/(?:^|[。！？])((?:本文|这篇文章|本篇|本教程).{28,})$/u)?.[1] ||
		intro;
	if (prose.length <= 150) return prose;
	const lead = Array.from(prose).slice(0, 150).join("");
	const stop = Math.max(
		lead.lastIndexOf("。"),
		lead.lastIndexOf("！"),
		lead.lastIndexOf("？"),
	);
	return stop >= 40 ? lead.slice(0, stop + 1) : `${lead.trimEnd()}…`;
}

export function remarkSearchSummary() {
	return (tree, { data }) => {
		const frontmatter = data.astro.frontmatter;
		if (!frontmatter.description?.trim()) {
			frontmatter.seoDescription = searchSummary(tree, frontmatter.title);
		}
	};
}

export function remarkExcerpt() {
	return (tree, { data }) => {
		let excerpt = "";
		// 遍历文章的所有根节点
		for (const node of tree.children) {
			// 1. 跳过不想提取的节点类型
			// heading: 标题 (#, ##)
			// html: HTML 标签
			// code: 代码块 (```) - 通常摘要不放代码，如果需要也可以去掉这个排除
			if (node.type === "heading" || node.type === "html") {
				continue;
			}

			// 2. 使用 toString 获取节点文本
			// mdast-util-to-string 能够递归提取 blockquote (>) 里面的文本
			const text = toString(node).trim();

			// 3. 拼接摘要
			if (text) {
				excerpt += `${text} `;
				// 如果摘要够长了（例如 300 字符），就停止提取
				if (excerpt.length > 300) {
					break;
				}
			}
		}
		data.astro.frontmatter.excerpt = excerpt.trim();
	};
}
