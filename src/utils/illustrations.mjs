import { createHash, randomInt } from "node:crypto";

// The number in front matter is permanent. Add new artwork at the end.
export const illustrations = Array.from(
	{ length: 25 },
	(_, i) => "/illustrations/" + String(i + 1).padStart(2, "0") + ".webp",
);

export function pickIllustration(used = []) {
	const numbers = illustrations.map((_, i) => i + 1).filter((n) => !used.includes(n));
	return numbers.length ? numbers[randomInt(numbers.length)] : randomInt(1, illustrations.length + 1);
}

// Unmarked Markdown written outside the editor must also render consistently.
// Derive its choice without writing to the content tree during a build.
export function defaultIllustration(id) {
	const key = id.replaceAll("\\", "/").normalize("NFC");
	const seed = createHash("sha256").update(key).digest().readUInt32BE();
	return (seed % illustrations.length) + 1;
}

export function postCover(id, { image, autoCover }) {
	if (image?.trim()) return image;
	const number = autoCover || defaultIllustration(id);
	return illustrations[number - 1];
}
