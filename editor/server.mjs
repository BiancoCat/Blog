import http from "node:http";
import { fork, spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { fileURLToPath, pathToFileURL } from "node:url";
import path from "node:path";
import fs from "node:fs";
import { Library, check, inside, imageExt } from "./library.mjs";
import { Repository } from "./repository.mjs";
import { ImageArchive } from "./archive.mjs";
import { illustrations } from "../src/utils/illustrations.mjs";
import { configure, settings, importImage, uploadImage } from "./images.mjs";

const folder = fileURLToPath(new URL(".", import.meta.url));
const site = path.dirname(folder);
const types = {
	html: "text/html; charset=utf-8",
	js: "text/javascript; charset=utf-8",
	css: "text/css; charset=utf-8",
	png: "image/png",
	webp: "image/webp",
	avif: "image/avif",
	jpg: "image/jpeg",
	jpeg: "image/jpeg",
	gif: "image/gif",
	svg: "image/svg+xml",
	woff2: "font/woff2",
};
const type = (file) => types[path.extname(file).slice(1).toLowerCase()] || "application/octet-stream";
const allowed =
	/^\/(?:app\.js|tools\.js|workspace\.js|album\.js|album\.css|paper\.css|editor\.css|assets\/(?:shapes\.js|marked\.js|bianco\.svg|seal\.svg|postcat\.png|photocat\.png|landscapes\.png))$/;
function show(url, file = false) {
	const win = process.platform === "win32",
		mac = process.platform === "darwin";
	const [cmd, args] = win
		? file
			? ["explorer.exe", ["/select,", url]]
			: ["rundll32.exe", ["url.dll,FileProtocolHandler", url]]
		: mac
			? ["open", file ? ["-R", url] : [url]]
			: ["xdg-open", [file ? path.dirname(url) : url]];
	const child = spawn(cmd, args, { detached: true, stdio: "ignore", windowsHide: true });
	child.on("error", () => console.log("请手动打开", url));
	child.unref();
}
function siteInfo(root) {
	const read = (f) =>
		fs.existsSync(path.join(root, f)) ? fs.readFileSync(path.join(root, f), "utf8") : "";
	const config = read("astro.config.mjs"),
		theme = read("src/config.ts").match(/\btheme:\s*["']([^"']+)/)?.[1] || "letter";
	return {
		theme,
		base: config.match(/^\s*base:\s*["']([^"']+)/m)?.[1] || "/",
		url: config.match(/^\s*site:\s*["']([^"']+)/m)?.[1] || "",
	};
}
export async function start({ root = site, home, port = 4322, open = false, request } = {}) {
	const lib = new Library(root, home),
		archive = new ImageArchive(lib, request),
		git = new Repository(lib, archive);
	const token = randomBytes(32).toString("hex");
	const html = fs
		.readFileSync(path.join(folder, "public/index.html"), "utf8")
		.replace("SESSION_TOKEN", token);
	let worker,
		preview,
		origin,
		queue = Promise.resolve();
	function launchPreview() {
		if (!preview) {
			preview = new Promise((resolve, reject) => {
				const proc = (worker = fork(path.join(folder, "preview.mjs"), [], {
					cwd: root,
					execArgv: [],
					windowsHide: true,
					env: { ...process.env, ASTRO_TELEMETRY_DISABLED: "1" },
				}));
				const timer = setTimeout(() => {
					proc.kill();
					reject(Error("预览启动超时，请检查终端"));
				}, 60000);
				proc.once("message", (msg) => {
					clearTimeout(timer);
					if (msg.error) reject(Error(msg.error));
					else resolve(msg.port);
				});
				proc.once("error", reject);
				proc.once("exit", () => {
					clearTimeout(timer);
					preview = null;
					worker = null;
					reject(Error("预览服务已退出"));
				});
			});
		}
		return preview;
	}
	async function call(a, d) {
		switch (a) {
			case "init":
				return {
					posts: lib.list(),
					illustrations,
					repo: lib.repo,
					config: settings(lib),
					site: siteInfo(root),
					home: lib.home,
					album: await archive.catalog(),
				};
			case "album":
				return archive.catalog();
			case "archive": {
				const report = await archive.sync({
					key: d.key,
					verify: d.verify === true,
					replace: d.replace,
				});
				return { report, album: await archive.catalog() };
			}
			case "list":
				return lib.list();
			case "save":
				return lib.save(d.post, { manual: d.manual, auto: d.auto, force: d.force });
			case "read":
				return lib.read(d.path);
			case "history":
				return lib.history(d.id);
			case "snapshot":
				lib.snapshot(lib.assert(d.post));
				return true;
			case "move":
				return lib.move(d.post, d.name, d.copy);
			case "trash":
				lib.remove(d.post);
				return true;
			case "restore":
				return lib.restore(d.id, d.name);
			case "purge":
				lib.purge(d.id);
				return true;
			case "folder":
				show(lib.md(lib.assert(d.post).path), true);
				return true;
			case "settings":
				return configure(lib, d);
			case "connect": {
				const r = await fetch(lib.config.url, {
					method: "GET",
					redirect: "manual",
					signal: AbortSignal.timeout(10000),
				});
				await r.body?.cancel();
				check(r.status < 400, "连接失败 HTTP " + r.status);
				return true;
			}
			case "import":
				return importImage(lib, d);
			case "upload":
				return uploadImage(lib, d, fetch, archive);
			case "status":
				return git.status();
			case "plan": {
				if (!d.post.trash && !lib.assert(d.post).draft) {
					const report = await archive.sync({ pid: d.post.id });
					check(
						!report.errors.length,
						"图片归档未完成，请检查相册后重试。" + (report.errors[0]?.message || ""),
					);
				}
				return git.plan(d.post);
			}
			case "publish":
				return git.publish(d);
			case "push":
			case "fetch":
			case "pull":
				return git.sync(a, d);
			case "preview": {
				const p = lib.assert(d.post),
					info = siteInfo(root);
				check(!p.error, "请先修复文章 YAML");
				const url =
					"http://127.0.0.1:" +
					(await launchPreview()) +
					info.base.replace(/\/?$/, "/") +
					"posts/" +
					p.slug.split("/").map(encodeURIComponent).join("/") +
					"/";
				return { url, theme: info.theme };
			}
			default:
				check(false, "无此操作", 404);
		}
	}
	const server = http.createServer(async (req, res) => {
		const send = (value, content = "application/json; charset=utf-8") => {
			res.setHeader("Content-Type", content);
			res.end(Buffer.isBuffer(value) || content.startsWith("text/") ? value : JSON.stringify(value));
		};
		res.setHeader("Cache-Control", "no-store");
		res.setHeader("X-Content-Type-Options", "nosniff");
		res.setHeader("Cross-Origin-Resource-Policy", "same-origin");
		res.setHeader("Referrer-Policy", "no-referrer");
		res.setHeader(
			"Content-Security-Policy",
			"default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' https: data: blob:; font-src 'self'; frame-src http://127.0.0.1:*; connect-src 'self'; object-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
		);
		try {
			check(
				"http://" + req.headers.host === origin && req.url.startsWith("/") && !req.url.startsWith("//"),
				"仅限本地访问",
				403,
			);
			const { pathname: q, searchParams: params } = new URL(req.url, origin);
			if (req.method === "GET") {
				if (q === "/" || q === "/index.html") return send(html, types.html);
				let file;
				if (allowed.test(q)) file = inside(path.join(folder, "public"), q.slice(1));
				if (q === "/image-fallback.js") file = path.join(site, "public/image-fallback.js");
				if (q === "/avatar.png") file = path.join(site, "public/favicon/favicon-light-128.png");
				if (q === "/picture") {
					const rel = params.get("path");
					check(imageExt.test(rel), "图片格式有误");
					file = rel.startsWith("/") ? inside(path.join(root, "public"), rel.slice(1)) : lib.file(rel);
				}
				if (q === "/katex.js") file = path.join(site, "node_modules/katex/dist/katex.min.js");
				if (q === "/katex.css") file = path.join(site, "node_modules/katex/dist/katex.min.css");
				if (/^\/fonts\/KaTeX_[\w-]+\.woff2$/.test(q)) file = path.join(site, "node_modules/katex/dist", q);
				check(file && fs.existsSync(file), "未找到文件", 404);
				return send(fs.readFileSync(file), type(file));
			}
			check(
				req.method === "POST" &&
					q.startsWith("/api/") &&
					req.headers.origin === origin &&
					req.headers["x-bianco"] === token &&
					req.headers["content-type"] === "application/json",
				"会话已过期，请保留内容并刷新",
				403,
			);
			let body = "",
				size = 0;
			req.setEncoding("utf8");
			for await (const part of req) {
				size += Buffer.byteLength(part);
				check(size <= 36 * 1024 * 1024, "请求过大", 413);
				body += part;
			}
			const data = JSON.parse(body),
				action = q.slice(5);
			const invoke = () => call(action, data);
			if (["upload", "preview", "connect", "status"].includes(action)) return send(await invoke());
			const result = queue.then(invoke);
			queue = result.catch(() => {});
			send(await result);
		} catch (err) {
			res.statusCode = err.status || 400;
			send({ error: err.message });
		}
	});
	for (;;) {
		try {
			await new Promise((resolve, reject) => {
				server.once("error", reject);
				server.listen(port, "127.0.0.1", () => {
					server.off("error", reject);
					resolve();
				});
			});
			break;
		} catch (e) {
			if (e.code !== "EADDRINUSE") throw e;
			port = 0;
		}
	}
	origin = "http://127.0.0.1:" + server.address().port;
	server.on("close", () => worker?.kill());
	if (open) show(origin);
	return { server, origin, lib };
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
	const { server, origin } = await start({
		open: !process.argv.includes("--no-open") && !process.env.BIANCO_NO_OPEN,
		port: Number(process.env.BIANCO_PORT || 4322),
	});
	console.log("\n  Bianco Editor   " + origin + "/\n  Ctrl+C 停止服务\n");
	for (const sig of ["SIGINT", "SIGTERM"])
		process.once(sig, () => {
			server.close();
			server.closeIdleConnections();
		});
}
