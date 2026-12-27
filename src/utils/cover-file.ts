import path from "node:path";
import { archivedFile } from "./image-archive";

// Shared by listing thumbnails and social cards. Never fetch a new URL here.
export function localCoverFile(id: string, image: string) {
	if (/^(https?:)?\/\//i.test(image)) return archivedFile(image);
	if (!image || /^data:/i.test(image)) return;

	const rooted = image.startsWith("/");
	const root = path.resolve(rooted ? "public" : "src/content/posts");
	const file = rooted
		? path.resolve(root, `.${image}`)
		: path.resolve(root, path.dirname(id), image);
	if (
		file.startsWith(root + path.sep) &&
		/\.(png|jpe?g|gif|webp|avif|svg|tiff?)$/i.test(file)
	)
		return file;
}
