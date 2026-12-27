import { fileURLToPath } from "node:url";
import { Library } from "./library.mjs";
import { ImageArchive } from "./archive.mjs";

const lib = new Library(fileURLToPath(new URL("../", import.meta.url)));
const archive = new ImageArchive(lib);
const report = await archive.sync({ verify: process.argv.includes("--check") });
const { books, photos } = await archive.catalog();
console.log(
	books.length +
		" 本相册，" +
		photos.filter((p) => p.managed).length +
		" / " +
		photos.length +
		" 张图片可用，本次归档 " +
		report.saved +
		" 张",
);
for (const e of report.errors) console.error(e.url.split("?")[0], e.message);
for (const e of report.changes) console.warn("原图内容变化，请在相册确认更新", e.url.split("?")[0]);
if (report.errors.length || report.changes.length || photos.some((p) => !p.managed)) process.exitCode = 1;
