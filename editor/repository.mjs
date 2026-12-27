import { promisify } from "node:util";
import { execFile } from "node:child_process";
import path from "node:path";
import fs from "node:fs";
import { check, digest, prefix, imageExt, refs, atomic, inside, pictureRefs } from "./library.mjs";
import { ImageArchive } from "./archive.mjs";
const exec = promisify(execFile);

export class Repository {
	constructor(lib, archive = new ImageArchive(lib)) {
		this.lib = lib;
		this.archive = archive;
	}
	async run(cmd, args, opts = {}) {
		try {
			const { stdout } = await exec(cmd, args, {
				cwd: this.lib.root,
				windowsHide: true,
				timeout: 90000,
				maxBuffer: 8e6,
				env: {
					...process.env,
					GIT_TERMINAL_PROMPT: "0",
					GIT_LITERAL_PATHSPECS: "1",
					GCM_INTERACTIVE: "never",
				},
				...opts,
			});
			return stdout.trimEnd();
		} catch (e) {
			throw new Error(
				String(e.stderr || e.stdout || e.message)
					.replace(/https?:\/\/[^/\s]+@/g, "https://***@")
					.slice(-1800),
			);
		}
	}
	git(...args) {
		return this.run("git", ["-c", "core.quotepath=false", ...args]);
	}
	async status() {
		const branch = await this.git("symbolic-ref", "--short", "HEAD");
		const head = await this.git("rev-parse", "HEAD");
		const [remote, target, upstream] = (
			await this.git(
				"for-each-ref",
				"--format=%(upstream:remotename)%00%(upstream:remoteref)%00%(upstream:short)",
				"refs/heads/" + branch,
			)
		).split("\0");
		const remoteHead = upstream ? await this.git("rev-parse", "--verify", "@{u}").catch(() => "") : "";
		const outgoing = remoteHead ? await this.git("log", "--format=%h %s", "@{u}..HEAD") : "";
		const behind = remoteHead ? Number(await this.git("rev-list", "--count", "HEAD..@{u}")) : 0;
		const raw = await this.git("status", "--porcelain=v1", "-z", "--no-renames", "-uall");
		const files = raw
			.split("\0")
			.filter(Boolean)
			.map((s) => ({ status: s.slice(0, 2), file: s.slice(3) }));
		return {
			branch,
			head,
			remote,
			target,
			upstream,
			remoteHead,
			behind,
			outgoing,
			files,
			identity: await this.git("config", "user.name").catch(() => ""),
		};
	}
	async ready() {
		const s = await this.status();
		check(!s.files.some((f) => /U|AA|DD/.test(f.status)), "请先解决 Git 冲突");
		for (const name of [
			"MERGE_HEAD",
			"CHERRY_PICK_HEAD",
			"REVERT_HEAD",
			"rebase-merge",
			"rebase-apply",
			"sequencer",
		]) {
			const f = await this.git("rev-parse", "--git-path", name);
			check(!fs.existsSync(path.resolve(this.lib.root, f)), "Git 操作未完成，请先在终端处理");
		}
		return s;
	}
	async sync(action, expected) {
		const s = await this.ready();
		check(
			s.head === expected.head &&
				s.branch === expected.branch &&
				s.remoteHead === expected.remoteHead &&
				s.upstream === expected.upstream,
			"分支状态有变化，请刷新后确认",
			409,
		);
		check(
			s.remote && s.remote !== "." && s.target?.startsWith("refs/heads/"),
			"请先为当前分支配置远程上游",
		);
		if (action === "push") {
			check(s.remoteHead && !s.behind && s.outgoing, "请刷新远端并处理落后状态，或检查是否有待推送提交");
			await this.git("push", "--", s.remote, s.head + ":" + s.target);
		} else {
			await this.git("fetch", "--", s.remote);
			if (action === "pull") {
				const next = await this.ready();
				check(
					!next.files.some((f) => f.status !== "??") &&
						!next.outgoing &&
						next.head === s.head &&
						next.branch === s.branch,
					"工作区存在修改或本地分支有独立提交，暂停拉取",
				);
				check(next.remoteHead, "未找到上游分支");
				await this.git("merge", "--ff-only", next.remoteHead);
			}
		}
		return this.status();
	}
	async plan(p) {
		const lib = this.lib;
		const s = await this.ready();
		const disk = p.trash ? lib.list().find((x) => x.id === p.id && x.trash) : lib.assert(p);
		check(disk && !disk.error, "请先修复文章属性");
		const paths = new Set([disk.path, ...(lib.index.previous[p.id] || [])]);
		if (!disk.trash) {
			lib.unique(disk.path, disk.id, disk.slug);
			for (const rel of refs(disk)) {
				check(imageExt.test(rel) && fs.existsSync(lib.file(rel)), "本地图片不存在或格式不支持 " + rel);
				paths.add(rel);
			}
		}
		const files = [];
		for (const rel of paths) {
			const file = prefix + rel,
				change = s.files.find((f) => f.file === file);
			if (!change) continue;
			const local = lib.file(rel),
				exists = fs.existsSync(local);
			if (rel !== disk.path && !refs(disk).includes(rel) && exists) continue;
			if (disk.trash && exists) continue;
			check(!exists || fs.statSync(local).isFile(), "仅可提交文章和图片");
			const hash = exists ? digest(fs.readFileSync(local)) : "deleted";
			const diff = imageExt.test(rel)
				? "图片文件"
				: change.status === "??"
					? fs.readFileSync(local, "utf8")
					: await this.git("diff", "--no-ext-diff", "--no-textconv", "HEAD", "--", file);
			files.push({ file, status: change.status, hash, diff });
		}
		for (const file of this.archive.files(disk)) {
			const change = s.files.find((f) => f.file === file);
			if (!change) continue;
			const data = fs.readFileSync(inside(lib.root, file));
			files.push({
				file,
				status: change.status,
				hash: digest(data),
				diff: imageExt.test(file) ? "归档图片 · " + data.length + " B" : data.toString("utf8"),
			});
		}
		return {
			files,
			pictures: disk.trash ? 0 : pictureRefs(disk).length,
			branch: s.branch,
			head: s.head,
			remoteHead: s.remoteHead,
			upstream: s.upstream,
			outgoing: s.outgoing,
			behind: s.behind,
			stamp: digest(JSON.stringify([s, files])),
		};
	}
	async publish({ post, stamp, message, release, build, push }) {
		const lib = this.lib,
			plan = await this.plan(post);
		check(plan.stamp === stamp, "文件或分支已变化，请重新核对", 409);
		check(typeof message === "string" && message.trim(), "请填写提交信息");
		check(!push || (plan.remoteHead && !plan.behind), "请先设置上游、刷新远端并处理落后状态");
		const files = plan.files.map((f) => f.file);
		const original = post.trash ? null : lib.assert(post);
		let next = original,
			raw;
		const intent = plan.files.filter((f) => f.status === "??").map((f) => f.file);
		const rollback = [];
		try {
			if (original) {
				lib.snapshot(original);
				if (release && original.draft) {
					raw = fs.readFileSync(lib.md(original.path), "utf8");
					next = lib.save({ ...original, draft: false }, { auto: false });
					if (!files.includes(prefix + original.path)) files.push(prefix + original.path);
					const report = await this.archive.sync({ pid: next.id, rollback });
					check(!report.errors.length, "发布前归档失败，已保留草稿。" + (report.errors[0]?.message || ""));
					const resources = new Set(this.archive.files(next));
					for (const item of (await this.plan(next)).files) {
						if (resources.has(item.file)) {
							files.push(item.file);
							if (item.status === "??") intent.push(item.file);
							plan.files.push(item);
						}
					}
				}
			}
			check(files.length, "当前文章没有需要提交的改动");
			if (build) {
				check(process.env.npm_execpath, "构建检查需要通过 pnpm editor 启动");
				await this.run(process.execPath, [process.env.npm_execpath, "run", "build"], {
					timeout: 300000,
				});
			}
			const current = await this.plan(next || post);
			check(next !== original || current.stamp === plan.stamp, "构建期间文件发生变化，请重新确认", 409);
			check(
				current.head === plan.head &&
					current.branch === plan.branch &&
					current.files.length === files.length &&
					current.files.every(
						(f) =>
							files.includes(f.file) &&
							(f.file === prefix + post.path ||
								plan.files.some((old) => old.file === f.file && old.hash === f.hash)),
					),
				"提交清单已变化，请重新核对",
				409,
			);
			if (intent.length) await this.git("add", "-N", "--", ...intent);
			await this.git("commit", "--only", "-m", message, "--", ...files);
		} catch (err) {
			if ((await this.git("rev-parse", "HEAD")) === plan.head) {
				if (intent.length) await this.git("restore", "--staged", "--", ...intent).catch(() => {});
				if (raw && next !== original) {
					for (const undo of rollback.reverse()) undo();
					atomic(lib.md(original.path), raw, next.version);
				}
			}
			throw err;
		}
		delete lib.index.previous[post.id];
		lib.persist();
		const result = { post: next, head: await this.git("rev-parse", "HEAD") };
		if (push)
			try {
				const now = await this.status();
				check(
					now.head === result.head &&
						now.branch === plan.branch &&
						now.upstream === plan.upstream &&
						now.remoteHead === plan.remoteHead &&
						(await this.git("rev-parse", "HEAD^")) === plan.head,
					"分支已变化，请核对后单独推送",
				);
				await this.sync("push", now);
				result.pushed = true;
			} catch (e) {
				result.pushError = e.message;
			}
		return result;
	}
}
