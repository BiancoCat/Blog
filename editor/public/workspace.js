const session = $("meta[name=session]").content;
let repo,
	gitInfo,
	plan,
	currentRevision = [],
	imageRef,
	connected = true;
const timers = new Map(),
	writing = new Map(),
	uploads = new Set();
const blankPrefs = {
	theme: "light",
	mode: "live",
	tools: false,
	filter: "all",
	sort: "date",
	view: "inbox",
	query: "",
	cat: "",
	tag: "",
	page: 1,
	locations: {},
	tabs: [],
	delay: 1000,
	auto: true,
	size: 16,
	width: 826,
	reduce: false,
	build: false,
	sync: true,
};
async function api(action, data = {}) {
	const response = await fetch("/api/" + action, {
		method: "POST",
		headers: { "Content-Type": "application/json", "X-Bianco": session },
		body: JSON.stringify(data),
	});
	const value = await response.json();
	if (!response.ok) throw Object.assign(Error(value.error), { status: response.status });
	return value;
}
async function run(task) {
	try {
		await task;
	} catch (e) {
		modal("操作未完成", "<pre>" + esc(e.message) + "</pre>");
	}
}
function hydrate() {
	const clean = JSON.parse(localStorage.getItem(dbkey) || "{}");
	const posts = repo.posts;
	const backup = JSON.parse(localStorage.getItem(dbkey + ":recovery") || "[]");
	for (const copy of backup) {
		const i = posts.findIndex((p) => p.id === copy.id);
		if (i < 0 || posts[i].trash) {
			if (copy.path) {
				copy.lost = copy.path;
				copy.id = crypto.getRandomValues(new Uint32Array(1))[0];
				copy.path = "";
				copy.title += "（恢复副本）";
				copy.draft = true;
			}
			posts.unshift(copy);
		} else if (copy.version === posts[i].version) posts[i] = copy;
		else {
			copy.conflict = true;
			posts[i] = copy;
		}
	}
	for (const p of posts) {
		p.fav = clean.favs?.includes(p.id) || false;
		p.pending = (clean.pending?.[p.id] || []).filter((ref) => p.body.includes(ref) || p.cover === ref);
	}
	state = { ...blankPrefs, ...clean, posts };
	if (["#album", "#desk", "#inbox"].includes(location.hash)) state.view = location.hash.slice(1);
	const ordered = [...posts].sort((a, b) => (b.updated || b.date).localeCompare(a.updated || a.date));
	for (const [i, p] of ordered.entries()) p.stamp = i % 9;
	state.tabs = state.tabs.filter((id) => post(id) && !post(id).trash);
	if (!post() || post().trash) state.current = alive().sort(byDate)[0]?.id;
	if (state.cat && !cats().includes(state.cat)) state.cat = "";
	if (state.tag && !alltags().includes(state.tag)) state.tag = "";
	applyLayout();
}
function applyLayout() {
	for (const [name, value] of Object.entries({
		size: state.size,
		width: state.width,
		railSize: state.rail,
	})) {
		if (value) document.documentElement.style.setProperty("--" + name, value + "px");
	}
	document.documentElement.classList.toggle("quiet", state.reduce);
}
function persist() {
	if (!state) return;
	const { posts, ...prefs } = state;
	prefs.favs = posts.filter((p) => p.fav).map((p) => p.id);
	prefs.pending = Object.fromEntries(posts.filter((p) => p.pending?.length).map((p) => [p.id, p.pending]));
	try {
		localStorage.setItem(dbkey, JSON.stringify(prefs));
		localStorage.setItem(
			dbkey + ":recovery",
			JSON.stringify(posts.filter((p) => !p.trash && (p.dirty || (!p.path && (p.body || p.title))))),
		);
	} catch {
		notify("本地恢复区存储不足，请手动保存或导出", "CircleAlert");
	}
}
function updateStatus(p) {
	const el = $("#saved");
	if (!el || post() !== p) return;
	const error = p.error || p.failure || p.conflict || !connected;
	el.innerHTML =
		ico(error ? "CircleAlert" : p.dirty ? "Clock3" : "CloudCheck", 16) +
		(p.error
			? "修复 YAML"
			: p.conflict
				? "版本冲突 · 对比"
				: !connected
					? "连接断开"
					: p.failure
						? "保存失败 · 查看"
						: !p.title.trim()
							? "待命名 · 本地恢复区"
							: p.dirty
								? "保存中…"
								: p.path
									? "已保存"
									: "待保存");
	el.title = p.failure || p.error || p.path || "保存文章";
	el.classList.toggle("issue", !!error);
}
function modified(p = post()) {
	if (p.pending) p.pending = p.pending.filter((ref) => p.body.includes(ref) || p.cover === ref);
	if (p.id === temporary) {
		temporary = null;
		if ($("#tabs")) tabs();
	}
	p.dirty = true;
	p.serial = (p.serial || 0) + 1;
	p.changed = Date.now();
	delete p.failure;
	clearTimeout(timers.get(p.id));
	persist();
	updateStatus(p);
	if ($("#wordcount") && post() === p) $("#wordcount").textContent = count(p);
	if (!p.conflict && !p.error && p.title.trim())
		timers.set(
			p.id,
			setTimeout(() => flushLater(p), state.delay),
		);
}
function flushLater(p) {
	if (p?.dirty && !p.error && !p.conflict && p.title.trim())
		flush(p).catch((e) => notify(e.message, "CircleAlert"));
}
async function flush(p, manual = false, force = false) {
	if (!p || p.trash) return;
	clearTimeout(timers.get(p.id));
	if (writing.has(p.id)) await writing.get(p.id);
	if (p.conflict) throw Error("磁盘版本已变化，请先点击书桌底部的版本冲突提示");
	if (p.error && !manual) throw Error("请先修复文章属性");
	if (!p.title.trim() && !manual) throw Error("请先填写文章标题");
	if (!p.dirty && !manual) return;
	const serial = p.serial;
	const job = (async () => {
		try {
			const saved = await api("save", { post: p, manual, force, auto: state.auto && !p.manualDate });
			if (serial === p.serial) {
				Object.assign(p, saved, { dirty: false, error: null, conflict: false, failure: null });
				if (state.current === p.id && $("#meta")) {
					meta();
					deskRows();
				}
			} else {
				Object.assign(p, { path: saved.path, version: saved.version, slug: saved.slug, yaml: saved.yaml });
				if (!p.manualDate) p.updated = saved.updated;
			}
			connected = true;
			persist();
		} catch (e) {
			p.failure = e.message;
			if (p.path && e.status === 409) p.conflict = true;
			persist();
			throw e;
		} finally {
			writing.delete(p.id);
			updateStatus(p);
		}
	})();
	writing.set(p.id, job);
	await job;
	if (p.dirty && p.serial !== serial && p.title.trim()) return flush(p);
}
async function refresh() {
	const disk = await api("list");
	const newer = disk.map((p) => {
		const live = post(p.id);
		if (live?.dirty && !p.trash) {
			if (live.version !== p.version) live.conflict = true;
			return live;
		}
		return { ...p, fav: live?.fav, pending: live?.pending, stamp: live?.stamp ?? p.stamp };
	});
	for (const p of alive()) if (!newer.some((n) => n.id === p.id) && (!p.path || p.dirty)) newer.push(p);
	state.posts = newer;
	album.load(await api("album"));
	state.tabs = state.tabs.filter((id) => post(id) && !post(id).trash);
	chosen.clear();
	render();
	refreshGit();
}
function difference(a, b) {
	const first = a.split("\n"),
		next = b.split("\n");
	let n = 0;
	while (n < first.length && n < next.length && first[n] === next[n]) n++;
	let end = first.length,
		k = next.length;
	while (end > n && k > n && first[end - 1] === next[k - 1]) {
		end--;
		k--;
	}
	return end === n && k === n
		? "<p>正文与标题一致</p>"
		: `<small>从第 ${n + 1} 行开始</small><pre class="minus">${esc(first.slice(n, end).join("\n"))}</pre><pre class="plus">${esc(next.slice(n, k).join("\n"))}</pre>`;
}
async function conflict(p) {
	const fresh = await api("list"),
		disk = fresh.find((x) => x.id === p.id && !x.trash);
	modal(
		"版本冲突",
		disk
			? "<p>磁盘版与当前编辑版的差异</p>" + difference(disk.yaml + "\n" + disk.body, p.yaml + "\n" + p.body)
			: "<p>原文件已移动或被删除。</p>",
		btn("export", "Download", "导出") +
			btn("rescue", "Copy", "另存草稿", "box") +
			(disk ? btn("reload:" + p.id, "RefreshCw", "采用磁盘版", "primary") : ""),
	);
}
async function historyList(p) {
	if (!p.path) {
		$("#drawer .outlines").textContent = "首次保存后可查看历史版本";
		return;
	}
	await flush(p);
	currentRevision = await api("history", { id: p.id });
	if (drawer !== "history" || p !== post()) return;
	$("#drawer .outlines").innerHTML =
		currentRevision
			.map((r, i) => btn("revision:" + i, "Clock3", esc(r.time)))
			.reverse()
			.join("") || "暂时没有更早的版本";
}
function branchLabel() {
	if (!gitInfo) return "Git";
	const count = gitInfo.outgoing ? gitInfo.outgoing.split("\n").length : 0;
	return (
		esc(gitInfo.branch) +
		(count ? " ↑" + count : "") +
		(gitInfo.behind ? " ↓" + gitInfo.behind : "") +
		(gitInfo.files?.length ? " •" : ' <i class="green"></i>')
	);
}
async function refreshGit() {
	try {
		gitInfo = await api("status");
	} catch {
		gitInfo = null;
	}
	if ($(".branch")) $(".branch").innerHTML = ico("GitBranch") + branchLabel();
}
function imageUrl(ref, p) {
	if (!ref || !p) return "";
	if (/^https?:\/\//i.test(ref)) return esc(ref);
	try {
		const url = new URL(ref, "https://local.invalid/" + (p.path || "index.md"));
		if (url.hostname !== "local.invalid") return "";
		return (
			"/picture?path=" +
			encodeURIComponent(decodeURIComponent(url.pathname.slice(ref.startsWith("/") ? 0 : 1)))
		);
	} catch {
		return "";
	}
}
function renderMarkdown(s) {
	const html = marked.parse(s, { renderer, gfm: true });
	if (!/[$]|:::|&gt;|> \[!/.test(s)) return html;
	const tmp = document.createElement("template");
	tmp.innerHTML = html;
	for (const node of $$("p,blockquote", tmp.content)) {
		if (
			node.tagName === "BLOCKQUOTE" &&
			/^\s*\[!(NOTE|IMPORTANT|TIP|CAUTION|WARNING)\]/i.test(node.textContent)
		)
			node.classList.add("admonition");
		if (node.tagName === "P" && /^:::+/.test(node.textContent)) node.classList.add("admonition");
		if (node.tagName !== "P") continue;
		for (const text of [...node.childNodes].filter(
			(n) => n.nodeType === 3 && n.textContent.includes("$"),
		)) {
			const fragment = document.createDocumentFragment(),
				str = text.textContent;
			let from = 0;
			for (const m of str.matchAll(/(\${1,2})([^\$]+?)\1/g)) {
				fragment.append(str.slice(from, m.index));
				const el = document.createElement("span");
				try {
					katex.render(m[2], el, {
						displayMode: m[1].length === 2,
						throwOnError: true,
						trust: false,
						maxExpand: 200,
					});
					fragment.append(el);
				} catch {
					fragment.append(m[0]);
				}
				from = m.index + m[0].length;
			}
			fragment.append(str.slice(from));
			text.replaceWith(fragment);
		}
	}
	return tmp.innerHTML;
}
function locateMatch(p) {
	if (!state.query || !$("#writer")) return;
	const pos = p.body.toLowerCase().indexOf(state.query.toLowerCase());
	if (pos < 0) return;
	if (state.mode === "live") {
		const match = $$("[data-start]").find((x) => +x.dataset.start <= pos && +x.dataset.end >= pos);
		if (match) {
			match.scrollIntoView({ block: "center" });
			match.classList.add("found");
		}
	} else {
		onAction("jump:" + pos);
		active().setSelectionRange(pos, pos + state.query.length);
	}
}
function setupSplit() {
	const split = $("#split");
	if (!split) return;
	const writer = $("#writer"),
		src = $(".sourcePane");
	const bar = document.createElement("div");
	bar.className = "divider";
	writer.insertBefore(bar, split);
	const resize = (x) => writer.style.setProperty("--ratio", Math.max(25, Math.min(75, x)) + "%");
	resize(state.ratio || 50);
	bar.onpointerdown = (e) => {
		bar.setPointerCapture(e.pointerId);
	};
	bar.onpointermove = (e) => {
		if (bar.hasPointerCapture(e.pointerId)) {
			const r = writer.getBoundingClientRect();
			state.ratio = ((e.clientX - r.left) * 100) / r.width;
			resize(state.ratio);
		}
	};
	bar.onpointerup = () => persist();
	split.onclick = (e) => {
		const tokens = marked.lexer(post().body);
		let loc = 0;
		const positions = tokens
			.map((t) => {
				const start = loc;
				loc += t.raw.length;
				return [start, t.type];
			})
			.filter((a) => a[1] !== "space");
		if (e.target.closest("button,img")) return;
		let el = e.target;
		while (el && el.parentElement !== split) el = el.parentElement;
		const i = [...split.children].indexOf(el),
			offset = positions[i]?.[0];
		if (offset != null) {
			active().focus({ preventScroll: true });
			active().setSelectionRange(offset, offset);
			rememberRange();
		}
	};
	if (!state.sync) {
		writer.classList.add("independent");
		src.tabIndex = 0;
	}
}
function moreMenu(p, el, xy) {
	const id = p.id;
	menu(
		el,
		p.trash
			? [
					["restore:" + id, "ArchiveRestore", "恢复文章"],
					["publishId:" + id, "GitBranch", "提交删除"],
					["purge:" + id, "Trash2", "永久删除"],
				]
			: [
					["tab:" + id, "BookOpen", "在书桌打开"],
					["duplicate:" + id, "Copy", "复制为草稿"],
					["fav:" + id, "Star", p.fav ? "取消收藏" : "加入收藏"],
					["copyUrl:" + id, "Link", "复制博客链接"],
					["path:" + id, "FileText", "复制路径"],
					["folder:" + id, "FolderOpen", "在文件管理器中显示"],
					["rename:" + id, "PenLine", "修改文件名"],
					...(!p.draft ? [["draft:" + id, "Archive", "移入草稿箱"]] : []),
					["trash:" + id, "Trash2", "移入回收站"],
				],
		xy,
	);
}

function settings() {
	const c = repo.config;
	modal(
		"偏好设置",
		`<h4>外观</h4><div class="togglebar">${[
			["light", "Sun", "浅色"],
			["dark", "Moon", "深色"],
			["auto", "SunMoon", "跟随系统"],
		]
			.map(([k, i, t]) => btn("theme:" + k, i, t, state.theme === k ? "on" : ""))
			.join("")}</div>
 <label class="toggle">常驻格式工具栏<input type="checkbox" id="pinSetup" ${state.tools ? "checked" : ""}></label>
 <label class="toggle">减少动效<input id="reduce" type="checkbox" ${state.reduce ? "checked" : ""}></label>
 <div class="pair"><label>正文字号<input type="number" id="size" min="13" max="24" value="${state.size}"></label><label>正文宽度<input id="width" type="number" min="480" max="1400" value="${state.width}"></label></div>
 <label class="toggle">双栏同步滚动<input id="sync" type="checkbox" ${state.sync ? "checked" : ""}></label>
 <label class="toggle">自动更新已发布文章日期<input id="auto" type="checkbox" ${state.auto ? "checked" : ""}></label>
 <label class="toggle">发布前完整构建<input id="buildPref" type="checkbox" ${state.build ? "checked" : ""}></label>
 <div class="pair"><label>自动保存间隔（秒）<input id="delay" type="number" value="${state.delay / 1000}"></label><label>保留历史（天）<input id="days" type="number" value="${c.days}"></label></div>
 <h4>图片存储</h4>
 <label>存储方式<select id="store"><option value="picsur">Picsur</option><option value="local" ${c.store === "local" ? "selected" : ""}>仅本地</option></select></label>
 <p class="notice">选择 Picsur 并保存密钥后，草稿内新插入的图片也会上传。未配置时只保存在本地。</p>
 <label>图床地址<input id="host" value="${esc(c.url)}"></label>
 <label>API Key<input autocomplete="new-password" id="secret" type="password" placeholder="${c.connected ? "已配置，留空保留原密钥" : "未配置"}"></label>
 <label class="toggle">清除已保存密钥<input type="checkbox" id="clearKey"></label>
 <label class="toggle">自动压缩并转换 WebP<input id="webp" type="checkbox" ${c.webp ? "checked" : ""}></label>
 <div class="pair"><label>WebP 质量<input id="quality" type="number" value="${c.quality}"></label><label>最大宽度<input id="maxWidth" type="number" value="${c.width}"></label></div>
 <small>本机设置与历史目录<br>${esc(repo.home)}<br>密钥明文保存在本机 settings.json，请勿共享此目录。</small>`,
		btn("testConfig", null, "保存并测试连接", "box") + btn("configure", "Check", "保存设置", "primary"),
	);
}
async function configure(test) {
	repo.config = await api("settings", {
		store: $("#store").value,
		url: $("#host").value,
		key: $("#secret").value,
		clear: $("#clearKey").checked,
		quality: $("#quality").value,
		width: $("#maxWidth").value,
		webp: $("#webp").checked,
		days: $("#days").value,
	});
	state.delay = Math.max(500, Math.min(30000, Number($("#delay").value) * 1000 || 1000));
	state.size = Math.max(13, Math.min(24, +$("#size").value || 16));
	state.width = Math.max(480, Math.min(1400, +$("#width").value || 826));
	for (const k of ["auto", "reduce", "sync"]) state[k] = $("#" + k).checked;
	state.build = $("#buildPref").checked;
	dialogs.close();
	applyLayout();
	render();
	if (test) await api("connect");
	notify(test ? "图床地址可访问，未上传测试文件" : "设置已保存");
}
async function showPreview(p) {
	await flush(p);
	modal("文章预览", "<p>正在启动本机 Astro 预览…</p>");
	const { url, theme } = await api("preview", { post: p });
	if (!dialogs.open || p !== post()) return;
	modal(
		"文章预览 · " + (theme === "letter" ? "猫窝来信" : theme),
		`<div class="previewtools">${btn("desktop", "Monitor", "桌面", "on")}${btn("phone", "Smartphone", "手机")}${btn("simulate", "CloudOff", "模拟外链故障", "", "", "aria-pressed=false")}<a href="${esc(url)}" target="_blank" rel="noopener">在新标签页查看</a></div><div class="mock"><iframe title="博客实际预览" src="${esc(url)}" sandbox="allow-scripts allow-same-origin allow-popups"></iframe></div>`,
		"",
		"preview",
	);
}
const outgoing = (s) =>
	s.outgoing ? `<div class="notice">推送将包括以下已有提交</div><pre>${esc(s.outgoing)}</pre>` : "";
function headInfo(s) {
	return `<div class="path">${ico("GitBranch", 16)}${esc(s.branch)} → ${esc(s.upstream || "未设置上游")} · 落后 ${s.behind} 个提交</div>${outgoing(s)}`;
}
async function gitPanel() {
	const s = (gitInfo = await api("status"));
	modal(
		"Git 同步",
		headInfo(s) +
			`<div class="linebuttons">${btn("fetch", "RefreshCw", "刷新远端") + btn("askPull", "CloudDownload", "快进拉取")}</div>
 <p>Git 身份　${esc(s.identity || "未配置")}<br>上游信息来自本地记录，可刷新远端。</p><h4>工作区变更 · ${s.files.length}</h4>
 ${
		s.files
			.map((f) => {
				const p = state.posts.find((o) => "src/content/posts/" + o.path === f.file);
				return `<div class="gitrow"><code>${esc(f.status)}</code> ${esc(f.file)} ${p ? btn("publishId:" + p.id, null, "查看并提交", "textlink") : ""}</div>`;
			})
			.join("") || "工作区干净"
 }`,
		s.outgoing ? btn("askPush", "Send", "推送已有提交", "primary") : "",
	);
}
async function preparePublish(p) {
	if (!p.trash) await flush(p);
	if (p.pending?.length || uploads.has(p.id)) throw Error("请在文章属性中重试上传或选择保存在本地");
	modal("发布文章", "<p>正在检查文件和分支状态…</p>");
	const s = await api("plan", { post: p });
	if (!p.trash && !p.draft) album.load(await api("album"));
	if (!dialogs.open) return;
	plan = { ...s, post: structuredClone(p) };
	modal(
		p.trash ? "提交删除" : "发布文章",
		headInfo(s) +
			`<h3>${esc(name(p))}</h3>
 ${p.trash ? '<p class="notice">提交删除并部署后，文章将从博客下线。</p>' : ""}
 ${p.draft && s.pictures ? `<p class="notice">确认发布后会核对本文的 ${s.pictures} 处图片引用，归档缺失图片，随文章提交索引和备份。保留草稿时跳过公开归档。</p>` : ""}
 ${s.files.map((f) => `<details><summary>${esc(f.status)}　${esc(f.file)}</summary><pre>${esc(f.diff)}</pre></details>`).join("") || "<p>没有其他工作区改动</p>"}
 <p>仅提交以上文章变更及必要资源。点击文件名可看差异。</p>
 <label>提交信息<input id="message" value="${p.trash ? "delete" : p.draft ? "post" : "update"}: ${esc(name(p))}"></label>
 ${p.draft && !p.trash ? '<label class="toggle">取消草稿状态，写入 draft: false<input type="checkbox" id="undraft" checked></label><small>保留草稿并推送时，文章内容在仓库中可见。</small>' : ""}
 <label class="toggle">推送到 ${esc(s.upstream || "未设置上游")}<input id="push" type="checkbox" ${s.remoteHead && !s.behind ? "checked" : "disabled"}></label>
 ${s.outgoing ? '<label class="toggle">确认包含上面列出的已有提交<input id="agreeHistory" type="checkbox"></label>' : ""}
 <label class="toggle">检查整个工作区 · pnpm build<input id="fullBuild" type="checkbox" ${state.build ? "checked" : ""}></label>`,
		btn("send", "Send", "确认提交", "primary"),
		"publish",
	);
}
async function publish() {
	const p = post(plan.post.id);
	const push = $("#push").checked;
	if (push && $("#agreeHistory") && !$("#agreeHistory").checked) {
		$("#agreeHistory").focus();
		$("#agreeHistory").setCustomValidity("请确认已有提交也会被推送");
		$("#agreeHistory").reportValidity();
		return;
	}
	const payload = {
		post: plan.post,
		stamp: plan.stamp,
		release: !!$("#undraft")?.checked,
		message: $("#message").value,
		push,
		build: $("#fullBuild").checked,
	};
	modal("正在提交", "<p>正在复核改动并执行 Git 操作，请稍候…</p>");
	const r = await api("publish", payload);
	if (r.post) Object.assign(p, r.post);
	album.load(await api("album"));
	dialogs.close();
	render();
	refreshGit();
	if (r.pushError)
		modal(
			"已提交，推送失败",
			`<p>提交 ${esc(r.head.slice(0, 8))} 已保留，请从 Git 面板重试推送。</p><pre>${esc(r.pushError)}</pre>`,
			btn("git", "GitBranch", "查看 Git", "primary"),
		);
	else notify((r.pushed ? "已推送，等待部署" : "已本地提交") + " · " + r.head.slice(0, 8), "Mail");
}
async function pushOrPull(action) {
	if (action === "pull" && alive().some((p) => p.dirty)) throw Error("还有未保存内容，请先保存");
	const expected = gitInfo;
	modal("Git 同步", "<p>正在与远端同步…</p>");
	gitInfo = await api(action, {
		head: expected.head,
		branch: expected.branch,
		remoteHead: expected.remoteHead,
		upstream: expected.upstream,
	});
	if (action === "pull") await refresh();
	topbar();
	await gitPanel();
}
function pendingMenu(p) {
	return (p.pending || [])
		.map(
			(ref, i) =>
				`<div><p>待上传 · ${esc(ref)}</p>${btn("retry:" + i, "RefreshCw", "重试上传", "box")} ${btn("keep:" + i, "HardDrive", "仅本地", "box")}</div>`,
		)
		.join("");
}
function pictureMenu(el) {
	imageRef = el.dataset.ref;
	menu(el, [
		["makeCover", "Image", "设为封面"],
		["alt", "PenLine", "图片描述"],
		["copyImage", "Copy", "复制图片地址"],
		["replaceImage", "ImagePlus", "替换图片"],
		["deleteImage", "Trash2", "删除引用"],
	]);
}
const imagePattern = /!\[([^\]\n]*)\]\(([^)\n]+)\)/g;
function replacePicture(p, ref, repl) {
	if (p === post()) record();
	p.body = p.body.replace(imagePattern, (m, alt, url) => (url === ref ? repl(alt) : m));
	modified(p);
	if (p === post() && $("#writer")) {
		paintBody();
		if (drawer === "properties") draw();
	}
}
async function upload(p, ref) {
	if (uploads.has(p.id)) return;
	uploads.add(p.id);
	try {
		await flush(p);
		const link = await api("upload", { post: p, ref });
		if (p.cover === ref) p.cover = link;
		p.pending = p.pending.filter((x) => x !== ref);
		replacePicture(p, ref, (alt) => "![" + alt + "](" + link + ")");
		await flush(p);
		notify("已上传至 Picsur");
	} catch (e) {
		notify("上传未完成，已保留本地图片。文章属性中可重试", "Info");
	} finally {
		uploads.delete(p.id);
		persist();
		if (drawer === "properties" && post() === p) draw();
	}
}
async function media(files, target) {
	const p = post();
	let cursor = range[0],
		stop = range[1],
		replace = imageRef;
	if (!p || state.view !== "desk") return;
	await flush(p);
	const queue = [];
	for (const file of files) {
		if (file.size > 24 * 1024 * 1024) throw Error("图片上限为 24 MB");
		const data = await new Promise((resolve, reject) => {
			const r = new FileReader();
			r.onload = () => resolve(r.result.split(",")[1]);
			r.onerror = reject;
			r.readAsDataURL(file);
		});
		const { ref, upload: send } = await api("import", { post: p, data, original: target === "original" });
		if (send) {
			p.pending = [...new Set([...(p.pending || []), ref])];
			queue.push(ref);
		}
		if (target === "cover") {
			p.cover = ref;
			modified(p);
			if (post() === p && $("#writer")) {
				draw();
				$(".postage .stamp").outerHTML = stamp(p);
			}
			break;
		}
		if (target === "replace") {
			replacePicture(p, replace, (alt) => "![" + alt + "](" + ref + ")");
			break;
		}
		const text = "\n\n![图片](" + ref + ")\n\n";
		if (p === post() && $("#writer")) insert(text, cursor, stop);
		else {
			p.body += text;
			modified(p);
		}
		cursor += text.length;
		stop = cursor;
	}
	await flush(p);
	if (!queue.length) notify("图片已保存在本地，RSS 会忽略相对路径图片", "Image");
	for (const ref of new Set(queue)) await upload(p, ref);
}

const extraActions = new Set(
	"local settings configure testConfig preview publish publishId send git fetch askPull askPush pull push copyUrl path folder duplicate rename draft remove restore restoreGroup purge purgeConfirmed assign groupTags revision recover reload rescue export yaml applyYaml excerpt coverURL noCover chooseCover useImage makeCover alt copyImage deleteImage replaceImage keep retry original".split(
		" ",
	),
);
async function extraAction(op, id, el) {
	const p = post(),
		item = post(id);
	const group = () => (item ? [item] : [...chosen].map((i) => post(i)));
	switch (op) {
		case "codeOptions":
			return codeOptions(el);
		case "codeSave": {
			const value = [$("#lang").value, $("#params").value].filter(Boolean).join(" ");
			dialogs.close();
			insert(value, ...codeRange);
			return;
		}
		case "find":
			return findPanel();
		case "findNext":
		case "replaceAll":
			return findOrReplace(op === "replaceAll");
		case "local": {
			if (!p || state.view !== "desk") return persist();
			if (p.conflict) return conflict(p);
			if (p.error) return extraAction("yaml");
			await flush(p, false, true);
			notify("已保存 " + p.path);
			return;
		}
		case "settings":
			return settings();
		case "testConfig":
		case "configure":
			return configure(op === "testConfig");
		case "preview":
			return showPreview(p);
		case "publishId":
		case "publish":
			return preparePublish(item || p);
		case "send":
			return publish();
		case "git":
			return gitPanel();
		case "askPull":
			return confirmAct(
				"快进拉取",
				"将刷新远端并更新当前分支。若有本地改动或分叉会停止。",
				"pull",
				"确认拉取",
			);
		case "askPush":
			return confirmAct("确认推送", headInfo(gitInfo), "push", "推送上述提交");
		case "pull":
		case "push":
		case "fetch":
			return pushOrPull(op);
		case "folder":
		case "path":
		case "copyUrl": {
			await flush(item);
			if (op === "folder") return api("folder", { post: item });
			const base = new URL(repo.site.base, repo.site.url);
			await navigator.clipboard.writeText(
				op === "path" ? "src/content/posts/" + item.path : new URL("posts/" + item.slug + "/", base).href,
			);
			notify(op === "copyUrl" && item.draft ? "已复制，草稿尚未发布" : "已复制");
			return;
		}
		case "duplicate":
		case "rename": {
			await flush(item);
			const copy = op === "duplicate",
				parts = item.path.split("/");
			const old = parts.at(-1) === "index.md" ? parts.at(-2) : parts.at(-1).replace(/\.md$/, "");
			const value = prompt(
				copy ? "新草稿标题" : "修改文件或目录名会影响原有文章链接。原路径 " + item.path,
				copy ? name(item) + "（副本）" : old,
			);
			if (!value?.trim() || (!copy && value === old)) return;
			const result = await api("move", { post: item, copy, name: value });
			if (copy) {
				state.posts.unshift(result);
				go("desk", result.id);
			} else {
				Object.assign(item, result);
				render();
				notify("已改名 " + result.path);
			}
			return;
		}
		case "draft":
			if (confirm("下次提交并部署该变更会使文章下线，确定要移入草稿箱吗？")) {
				item.draft = true;
				modified(item);
				await flush(item);
				render();
			}
			return;
		case "remove":
		case "restore":
		case "restoreGroup":
		case "assign":
		case "groupTags": {
			dialogs.close();
			const errors = [];
			const tag = op === "groupTags" ? prompt("添加一个标签，或在标签前加 - 移除它") : "";
			if (op === "groupTags" && !tag) return;
			if (["assign", "groupTags"].includes(op) && !confirm("确认修改选中的 " + chosen.size + " 篇文章？"))
				return;
			const cat = op === "assign" ? cats()[id] : null;
			const items = op === "assign" || op === "groupTags" ? [...chosen].map((i) => post(i)) : group();
			for (const o of items) {
				try {
					if (op === "remove") {
						if (!o.path) {
							state.posts = state.posts.filter((x) => x !== o);
							clearTimeout(timers.get(o.id));
							continue;
						}
						if (o.dirty) await flush(o);
						await api("trash", { post: o });
						o.trash = true;
					} else if (o.trash) {
						try {
							await api("restore", { id: o.id });
						} catch (e) {
							if (e.status !== 409) throw e;
							const rename = prompt("原路径冲突，请填写新文件名");
							if (rename) await api("restore", { id: o.id, name: rename });
							else throw e;
						}
					} else {
						if (cat) o.cat = cat === "未分类" ? "" : cat;
						if (tag)
							o.tags = tag.startsWith("-")
								? o.tags.filter((t) => t !== tag.slice(1))
								: [...new Set([...o.tags, tag])];
						modified(o);
						await flush(o);
					}
				} catch (e) {
					errors.push(name(o) + " · " + e.message);
				}
			}
			await refresh();
			if (errors.length) throw Error(errors.join("\n"));
			return;
		}
		case "purge":
			return confirmAct(
				"永久删除",
				"将清除《" + esc(name(item)) + "》在回收站中的副本。",
				"purgeConfirmed:" + id,
				"永久删除",
			);
		case "purgeConfirmed":
			await api("purge", { id });
			dialogs.close();
			return refresh();
		case "revision": {
			const r = currentRevision[id];
			return modal(
				"版本 · " + r.time,
				difference(p.yaml + "\n" + p.body, r.yaml + "\n" + r.body),
				btn("recover:" + id, "RotateCcw", "恢复此版本", "primary"),
			);
		}
		case "recover": {
			const r = currentRevision[id];
			await flush(p);
			await api("snapshot", { post: p });
			record();
			const tmp = { ...p, yaml: r.yaml, body: r.body };
			Object.assign(p, await api("save", { post: tmp, manual: true, force: true }));
			dialogs.close();
			render();
			return;
		}
		case "reload":
			dialogs.close();
			Object.assign(item, await api("read", { path: item.path }), {
				dirty: false,
				conflict: false,
				failure: "",
			});
			return render();
		case "rescue": {
			dialogs.close();
			const old = structuredClone(p);
			p.dirty = false;
			await refresh();
			createNew();
			const q = post();
			Object.assign(q, {
				body: old.body,
				title: old.title + "（恢复副本）",
				cat: old.cat,
				tags: old.tags,
				desc: old.desc,
			});
			modified(q);
			render();
			return;
		}
		case "export": {
			const file = new Blob([(p.yaml ? "---\n" + p.yaml + "\n---\n" : "") + p.body], {
				type: "text/markdown",
			});
			const a = document.createElement("a");
			a.href = URL.createObjectURL(file);
			a.download = name(p) + ".md";
			a.click();
			setTimeout(() => URL.revokeObjectURL(a.href), 1000);
			return;
		}
		case "yaml": {
			if (!p.error) await flush(p);
			modal(
				"原始 YAML",
				`<small>${esc(p.error || "仅编辑两个 --- 之间的内容，保存前会验证字段。")}</small><textarea id="yaml" rows="14" spellcheck="false">${esc(p.yaml || "title: " + JSON.stringify(name(p)) + "\npublished: " + today() + "\ndraft: true")}</textarea><small id="yamlError"></small>`,
				btn("applyYaml", null, "验证并保存", "primary"),
			);
			return;
		}
		case "applyYaml": {
			try {
				const result = await api("save", {
					post: { ...p, yaml: $("#yaml").value },
					manual: true,
					force: true,
				});
				delete p.error;
				Object.assign(p, result, { dirty: false });
				dialogs.close();
				render();
			} catch (e) {
				$("#yamlError").textContent = e.message;
			}
			return;
		}
		case "excerpt": {
			const value = prompt(
				"确认摘要",
				p.body
					.replace(/^#+ .+$/gm, "")
					.replace(/[#*>\x60]/g, "")
					.trim()
					.split("\n")[0]
					.slice(0, 150),
			);
			if (value !== null) {
				p.desc = value;
				draw();
				modified();
			}
			return;
		}
		case "chooseCover": {
			const images = [...p.body.matchAll(imagePattern)];
			if (!images.length) return notify("正文暂时没有图片", "Info");
			return modal(
				"选择封面",
				images
					.map((m, i) =>
						btn(
							"useImage:" + i,
							null,
							`<img width="90" src="${imageUrl(m[2], p)}">${esc(m[1])}`,
							"photoChoice",
						),
					)
					.join(""),
			);
		}
		case "noCover":
		case "makeCover":
		case "coverURL":
		case "useImage": {
			let ref =
				op === "noCover"
					? ""
					: op === "makeCover"
						? imageRef
						: op === "useImage"
							? [...p.body.matchAll(imagePattern)][id][2]
							: prompt("图片 URL 或相对路径", p.cover);
			if (ref === null) return;
			if (ref && !imageUrl(ref, p)) throw Error("无效地址");
			p.cover = ref;
			dialogs.close();
			modified();
			render();
			return;
		}
		case "copyImage":
			await navigator.clipboard.writeText(imageRef);
			return notify("已复制图片地址");
		case "alt": {
			const text = prompt("输入图片描述");
			if (text !== null)
				replacePicture(p, imageRef, () => "![" + text.replaceAll("]", "") + "](" + imageRef + ")");
			return;
		}
		case "deleteImage":
			if (confirm("移除正文中此图片的引用？不会删除文件。")) replacePicture(p, imageRef, () => "");
			return;
		case "original":
		case "replaceImage":
			photoTarget = op === "original" ? "original" : "replace";
			$("#pick").click();
			return;
		case "retry":
			return upload(p, p.pending[id]);
		case "keep":
			p.pending.splice(id, 1);
			modified();
			draw();
			return;
	}
}
function installRail() {
	const handle = document.createElement("div");
	handle.id = "resizeRail";
	document.body.appendChild(handle);
	handle.onpointerdown = (e) => handle.setPointerCapture(e.pointerId);
	handle.onpointermove = (e) => {
		if (!handle.hasPointerCapture(e.pointerId)) return;
		state.rail = Math.min(430, Math.max(210, e.clientX));
		applyLayout();
		fit($("#title"));
		fit(active());
	};
	handle.onpointerup = persist;
}
let polling = false;
async function poll() {
	if (!state || polling || document.hidden || dialogs.open || writing.size) return;
	polling = true;
	try {
		const latest = await api("list");
		connected = true;
		const activeDisk = latest.find((p) => p.id === state.current);
		let change =
			latest.some(
				(f) => !post(f.id) || post(f.id).version !== f.version || !!post(f.id).trash !== !!f.trash,
			) || state.posts.some((p) => p.path && !latest.some((f) => p.id === f.id));
		if (change && !writing.size) {
			for (const p of alive()) {
				const file = latest.find((f) => p.id === f.id && !f.trash);
				if (p.path && p.dirty && (!file || p.version !== file.version)) {
					p.conflict = true;
					clearTimeout(timers.get(p.id));
					updateStatus(p);
				}
			}
			if (!alive().some((p) => p.dirty) && !document.activeElement?.matches("textarea,input")) {
				if (state.view === "desk" && post()?.path && (!activeDisk || activeDisk.trash))
					notify("当前文章已被移动或删除", "Info");
				await refresh();
			}
		}
	} catch {
		connected = false;
	} finally {
		polling = false;
		if (post()) updateStatus(post());
	}
}
async function init() {
	repo = await api("init");
	dbkey = "bianco.workspace." + repo.repo;
	hydrate();
	album.load(repo.album);
	render();
	installRail();
	refreshGit();
	for (const p of alive())
		if (p.dirty && !p.conflict && p.path) notify("已恢复未保存内容，请确认后按 Ctrl + S 保存", "Info");
	window.addEventListener("beforeunload", (e) => {
		persist();
		if (writing.size || uploads.size || alive().some((p) => p.dirty && p.path)) {
			e.preventDefault();
			e.returnValue = true;
		}
	});
	window.addEventListener("focus", poll);
	setInterval(poll, 5000);
	setInterval(() => {
		if (!document.hidden && !dialogs.open) refreshGit();
	}, 30000);
}
document.addEventListener(
	"error",
	(e) => {
		if (e.target.matches?.(".teeth img") && !window.biancoImages.retried(e)) e.target.remove();
	},
	true,
);
for (const key of ["codeOptions", "codeSave", "find", "findNext", "replaceAll"]) extraActions.add(key);
run(init());
