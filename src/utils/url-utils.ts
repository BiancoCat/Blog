import I18nKey from "@i18n/i18nKey";
import { i18n } from "@i18n/translation";

export function canonicalUrl(page: URL, site?: URL) {
	return new URL(page.pathname, site ?? page).href;
}

// 主页及其分页（/、/2/、/3/ …）都算作“主页”
export function isHomePath(path: string) {
	let pathname = path.replace(/[?#].*$/, "");
	if (!pathname.endsWith("/")) pathname += "/";
	const base = url("/"); // 始终以 / 开头和结尾，例如 "/" 或 "/blog/"
	if (!pathname.startsWith(base)) return false; // 站点 base 范围之外
	return /^(\d+\/)?$/.test(pathname.slice(base.length));
}

function joinUrl(...parts: string[]): string {
	const joined = parts.join("/");
	return joined.replace(/\/+/g, "/");
}

export function getPostUrlBySlug(slug: string): string {
	return url(`/posts/${slug}/`);
}

export function getTagUrl(tag: string): string {
	if (!tag) return url("/archive/");
	return url(`/archive/?tag=${encodeURIComponent(tag.trim())}`);
}

export function getCategoryUrl(category: string | null): string {
	if (
		!category ||
		category.trim() === "" ||
		category.trim().toLowerCase() === i18n(I18nKey.uncategorized).toLowerCase()
	)
		return url("/archive/?uncategorized=true");
	return url(`/archive/?category=${encodeURIComponent(category.trim())}`);
}

export function getDir(path: string): string {
	const lastSlashIndex = path.lastIndexOf("/");
	if (lastSlashIndex < 0) {
		return "/";
	}
	return path.substring(0, lastSlashIndex + 1);
}

export function url(path: string) {
	return joinUrl("", import.meta.env.BASE_URL, path);
}
