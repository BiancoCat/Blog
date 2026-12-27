import type { CollectionEntry } from "astro:content";
import sharp from "sharp";
import { siteConfig } from "../../config";
import { formatDateToYYYYMMDD } from "../date-utils";
import template from "./art.svg.txt?raw";
import { stampArt } from "./cover";
import { headline, label, measure } from "./text";

// Trace the perforations clockwise. Each arc cuts into the stamp.
function stampEdge() {
	let d = "M0 0";
	for (const [x, y, count] of [
		[383, 0, 24],
		[0, 297, 19],
		[-383, 0, 24],
		[0, -297, 19],
	]) {
		const dx = x / count;
		const dy = y / count;
		d +=
			`l${dx * 0.2} ${dy * 0.2}a4.9 4.9 0 0 0 ${dx * 0.6} ${dy * 0.6}l${dx * 0.2} ${dy * 0.2}`.repeat(
				count,
			);
	}
	return `${d}Z`;
}

function footer(
	{ category, tags, published }: CollectionEntry<"posts">["data"],
	domain: string,
) {
	const group = category || "未分类";
	const tag = tags[0] ? `#  ${tags[0]}` : "";
	const badgeWidth = Math.min(170, measure(group, 23)) + 30;
	const tagWidth = Math.min(275, measure(tag, 25));
	const dateX = 72 + badgeWidth + (tag ? tagWidth + 50 : 25);
	const hostX = 1128 - Math.min(260, measure(domain, 31));
	return `<rect x="72" y="528" width="${badgeWidth}" height="41" rx="9" fill="#ffe0ce"/>
		${label(group, 87, 557, 23, "#b44339", 170)}
		${label(tag, 97 + badgeWidth, 557, 25, "#3d6887", 275)}
		<path d="M${dateX} 539v21" stroke="#d3b399" stroke-width="2"/>
		${label(formatDateToYYYYMMDD(published).replaceAll("-", "."), dateX + 25, 557, 25, "#805e4d")}
		<use xlink:href="#letter-paw" color="#e07b64" transform="translate(${hostX - 29} 548) rotate(-16) scale(.54)"/>
		${label(domain, hostX, 558, 31, "#614238", 260)}`;
}

export async function renderCard(
	post: CollectionEntry<"posts">,
	domain: string,
) {
	const text =
		label(siteConfig.title, 159, 99, 36, "#412924", 243) +
		headline(post.data.title) +
		footer(post.data, domain);
	const svg = template
		.replace("STAMP_PATH", stampEdge())
		.replace("SEAL_NAME", label("BIANCO", -19, 24, 10, "#c54335"))
		.replace("CARD_TEXT", text)
		.replace("PHOTO_ART", await stampArt(post));
	return sharp(Buffer.from(svg), { density: 144 })
		.resize(1200, 630)
		.png()
		.toBuffer();
}
