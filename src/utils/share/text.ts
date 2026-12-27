import { createRequire } from "node:module";
import { type Font, openSync } from "fontkit";

// Outlines make the build independent of the fonts on the CI host.
const resolve = createRequire(import.meta.url).resolve;
const latin = openSync(
	resolve("@fontsource/roboto/files/roboto-latin-700-normal.woff"),
) as Font;
const chinese = openSync(
	resolve(
		"@fontsource/noto-sans-sc/files/noto-sans-sc-chinese-simplified-800-normal.woff",
	),
) as Font;

function glyphFor(char: string) {
	const code = char.codePointAt(0) ?? 32;
	const font = latin.hasGlyphForCodePoint(code) ? latin : chinese;
	const glyph = font.glyphForCodePoint(code);
	return {
		glyph,
		units: font.unitsPerEm,
		advance: glyph.advanceWidth / font.unitsPerEm - 0.022,
	};
}

export function measure(text: string, size: number) {
	return Array.from(text).reduce(
		(w, char) => w + glyphFor(char).advance * size,
		0,
	);
}

export function label(
	text: string,
	startX: number,
	baseline: number,
	size: number,
	color: string,
	maxWidth = Number.POSITIVE_INFINITY,
) {
	let x = startX;
	const px = Math.min(size, maxWidth / measure(text, 1));
	const paths = Array.from(text, (char) => {
		const { glyph, units, advance } = glyphFor(char);
		const scale = px / units;
		const path =
			char === " "
				? ""
				: `<path transform="translate(${x} ${baseline}) scale(${scale} ${-scale})" d="${glyph.path.toSVG()}"/>`;
		x += advance * px;
		return path;
	});
	return `<g fill="${color}">${paths.join("")}</g>`;
}

const segmenter = new Intl.Segmenter("zh", { granularity: "word" });
const column = 598;
const singleHan = /^\p{Script=Han}$/u;

// Prefer whitespace or word boundaries, and balance line lengths without
// splitting product names. Long URLs/identifiers can break at a glyph.
function wrap(title: string, size: number) {
	const tokens: string[] = [];
	for (const { segment } of segmenter.segment(title)) {
		if (measure(segment, size) > column) tokens.push(...segment);
		else if (tokens.length && /^[，。：；、！？）)]$/.test(segment))
			tokens[tokens.length - 1] += segment;
		else tokens.push(segment);
	}
	const best = new Map<number, { cost: number; lines: string[] }>();
	best.set(tokens.length, { cost: 0, lines: [] });
	for (let i = tokens.length - 1; i >= 0; i--) {
		let line = "";
		for (let j = i; j < tokens.length; j++) {
			line += tokens[j];
			const width = measure(line.trim(), size);
			if (width > column) break;
			if (!width || tokens[j + 1] === " ") continue;
			const rest = best.get(j + 1);
			if (!rest) continue;
			const split =
				/[ ：，。、]$/u.test(line) || j === tokens.length - 1
					? 0
					: singleHan.test(tokens[j]) && singleHan.test(tokens[j + 1])
						? 2.4
						: 0.09;
			const cost = rest.cost + 1 + (1 - width / column) ** 2 + split;
			if (cost < (best.get(i)?.cost ?? Number.POSITIVE_INFINITY))
				best.set(i, { cost, lines: [line.trim(), ...rest.lines] });
		}
	}
	return best.get(0)?.lines ?? [title];
}

function accent(line: string) {
	const latinTerm = line.match(/[A-Za-z0-9][A-Za-z0-9.-]*$/)?.[0];
	if (latinTerm) return latinTerm;
	let end = "";
	for (const { segment } of Array.from(segmenter.segment(line)).reverse()) {
		if (!/^\p{Script=Han}+$/u.test(segment) || end.length + segment.length > 5)
			break;
		end = segment + end;
		if (end.length >= 4) break;
	}
	return end || line;
}

export function headline(title: string) {
	const text = title.trim().replace(/\s+/g, " ");
	let size = 66;
	let lines = wrap(text, size);
	while (lines.length > 3 && size > 42) {
		size -= 3;
		lines = wrap(text, size);
	}
	if (lines.length === 1) size = Math.min(78, column / measure(text, 1));
	if (lines.length > 4) {
		lines = lines.slice(0, 4);
		lines[3] = `${Array.from(lines[3]).slice(0, -1).join("")}…`;
	}
	const gap = size * 1.32;
	return lines
		.map((line, i) => {
			const y = 300 + (i - (lines.length - 1) / 2) * gap + size * 0.37;
			const ink = "#3b2925";
			if (i !== lines.length - 1) return label(line, 70, y, size, ink, column);
			const word = accent(line);
			const prefix = line.slice(0, -word.length);
			const px = Math.min(size, column / measure(line, 1));
			const x = 70 + measure(prefix, px);
			const width = measure(word, px);
			return (
				label(prefix, 70, y, px, ink) +
				label(word, x, y, px, "#c64337") +
				`<path d="M3 16Q90-5 307 5C226 6 102 10 33 20L90 10 7 19Z" fill="#ed7463" transform="translate(${x - 3} ${y + px * 0.21}) scale(${(width + 9) / 310} .55)"/>`
			);
		})
		.join("");
}
