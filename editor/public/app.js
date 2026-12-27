const $ = (s, root = document) => root.querySelector(s);
const $$ = (s, root = document) => [...root.querySelectorAll(s)];
const esc = (v = "") =>
	String(v).replace(
		/[&<>"']/g,
		(k) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[k],
	);
const ico = (key, w = 18) =>
	`<svg aria-hidden="true" viewBox="0 0 24 24" width="${w}" height="${w}" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round">${shapes[key] || ""}</svg>`;
const btn = (a, i, label = "", cl = "", tip = "", attr = "") =>
	`<button type="button" class="${cl}" data-act="${a}" ${tip ? `title="${esc(tip)}" aria-label="${esc(tip)}"` : ""} ${attr}>${i ? ico(i) : ""}${label}</button>`;
const icon = (a, i, tip, cls = "") => btn(a, i, "", "icon " + cls, tip);
const sep = '<span class="sep"></span>';
const dialogs = $("dialog"),
	main = $("main"),
	rail = $("#rail"),
	pop = $("#palette");
let dbkey, state;
let chosen = new Set(),
	drawer = "",
	focusMode = false,
	fold = false,
	tagOpen = false,
	catOpen = true,
	toastID,
	saveID,
	temporary = null,
	photoTarget = "body",
	range = [0, 0],
	selectTimer;
const post = (id = state.current) => state.posts.find((p) => p.id === +id);
const alive = () => state.posts.filter((p) => !p.trash);
const cats = () => [...new Set(["随记", "笔记", "折腾", "脚本", ...alive().map((p) => p.cat || "未分类")])];
const name = (p) => p.title.trim() || "无标题文章";
const today = () =>
	new Date(Date.now() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 10);
function notify(msg, i = "CircleCheck") {
	const box = $("#toast");
	clearTimeout(toastID);
	box.innerHTML = ico(i) + esc(msg);
	box.hidden = false;
	toastID = setTimeout(() => (box.hidden = true), 3100);
}
function count(p) {
	const n = (p.body.match(/[\u3400-\u9fff]|[a-zA-Z0-9_]+/g) || []).length;
	return `${n.toLocaleString()} 字　·　约 ${Math.max(1, Math.ceil(n / 340))} 分钟`;
}
function stamp(p) {
	const illustration = imageUrl(repo.illustrations[coverNumber(p) - 1], p);
	const photo = imageUrl(p.cover.trim(), p);
	return `<span class="stamp"><span class="teeth"><span class="land" style="background-image:url('${illustration}')"></span>${photo ? `<img alt="" src="${photo}">` : ""}</span></span>`;
}
function coverNumber(p) {
	return p.autoCover || p.illustration || (p.id % repo.illustrations.length) + 1;
}
function catMark(c) {
	return `<span class="category c${cats().indexOf(c || "未分类") % 5}">${esc(c || "未分类")}</span>`;
}
function byDate(a, b) {
	return (b.changed || Date.parse(b.updated || b.date)) - (a.changed || Date.parse(a.updated || a.date));
}
function list(filter = state.filter, q = state.query, category = state.cat, tag = state.tag) {
	let rows = state.posts
		.filter(
			(p) =>
				(filter === "trash" ? p.trash : !p.trash) &&
				(filter !== "draft" || p.draft) &&
				(filter !== "fav" || p.fav) &&
				(filter !== "published" || !p.draft),
		)
		.sort(byDate);
	if (filter === "changed")
		rows = rows.filter(
			(p) => p.dirty || !p.path || gitInfo?.files.some((f) => f.file === "src/content/posts/" + p.path),
		);
	if (filter === "recent") rows = rows.slice(0, 6);
	rows = rows.filter(
		(p) =>
			(!category || (p.cat || "未分类") === category) &&
			(!tag || p.tags.includes(tag)) &&
			[p.title, p.body, p.cat, p.tags.join(" "), p.path]
				.join(" ")
				.toLowerCase()
				.includes(q.trim().toLowerCase()),
	);
	if (state.sort === "title") rows.sort((a, b) => name(a).localeCompare(name(b), "zh"));
	if (state.sort === "old") rows.reverse();
	if (state.sort === "pub") rows.sort((a, b) => b.date.localeCompare(a.date));
	return rows;
}
const filters = {
	changed: ["GitBranch", "本地改动"],
	all: ["Inbox", "全部文章"],
	draft: ["FilePenLine", "草稿箱"],
	recent: ["Clock3", "最近编辑"],
	fav: ["Star", "我的收藏"],
	trash: ["Trash2", "回收站"],
	published: ["CircleCheck", "已发布"],
};
const sorts = { date: "最近编辑", pub: "发布日期", old: "最早编辑", title: "文章标题" };
const modes = {
	live: ["PenLine", "即时渲染"],
	source: ["CodeXml", "源码模式"],
	split: ["Columns2", "双栏预览"],
};
const dark = () =>
	state.theme === "dark" || (state.theme === "auto" && matchMedia("(prefers-color-scheme: dark)").matches);
function topbar() {
	document.documentElement.classList.toggle("dark", dark());
	$("#mast").innerHTML =
		`<div class="brandgroup">${icon("side", "Menu", "打开侧栏", "hamb")}<button class="brand" data-act="inbox"><img src="assets/bianco.svg" alt=""><span>Bianco <em>Editor</em></span></button></div>
    <nav>${btn("inbox", "Mailbox", "信箱", state.view === "inbox" ? "selected" : "")}${btn("desk", "NotebookPen", "书桌", state.view === "desk" ? "selected" : "")}${btn("album", "Images", "相册", state.view === "album" ? "selected" : "")}</nav>
    <div class="topright">${btn("git", "GitBranch", branchLabel(), "branch", "Git 状态")}${sep}${icon("night", dark() ? "Sun" : "Moon", dark() ? "浅色模式" : "深色模式")}${icon("settings", "Settings", "偏好设置")}<img class="avatar" alt="Bianco" title="Bianco" src="/avatar.png"></div>`;
}
function render() {
	hidePop();
	if (!post() || post().trash) {
		state.current = alive()[0]?.id;
		if (!post() && state.view !== "album") state.view = "inbox";
	}
	document.body.className = state.view + (focusMode ? " focus" : "") + (fold ? " folded" : "");
	document.title =
		(state.view === "inbox" ? "信箱" : state.view === "album" ? "相册" : name(post())) + " · Bianco Editor";
	topbar();
	if (state.view === "album") {
		album.mount();
		persist();
		return;
	}
	rail.innerHTML = btn("new", "SquarePen", "新建文章", "new primary") + `<div id="sidebody"></div>`;
	if (state.view === "inbox") {
		inboxSide();
		inboxPage();
	} else {
		deskSide();
		deskPage();
	}
	persist();
}
function inboxSide() {
	$("#sidebody").innerHTML =
		`<div class="navlist">${["all", "draft", "recent", "fav", "changed", "trash"].map((f) => btn("f:" + f, filters[f][0], filters[f][1] + `<small>${f === "recent" ? "" : list(f, "", "", "").length}</small>`, f === state.filter && !state.cat && !state.tag ? "active" : "")).join("")}</div>
  <section>${btn("cats", null, "文章分类" + ico(catOpen ? "ChevronDown" : "ChevronRight", 15), "overline")}
  ${
		catOpen
			? cats()
					.map((c, i) =>
						btn(
							"category:" + i,
							"Folder",
							esc(c) + `<small>${alive().filter((p) => (p.cat || "未分类") === c).length}</small>`,
							`folder c${i % 5} ${state.cat === c ? "active" : ""}`,
						),
					)
					.join("")
			: ""
	}</section>
  <section>${btn("tags", null, "文章标签" + ico(tagOpen ? "ChevronDown" : "ChevronRight", 15), "overline")}${
		tagOpen
			? `<div class="taglist">${alltags()
					.map((t, i) => btn("tag:" + i, null, "# " + esc(t), state.tag === t ? "active" : ""))
					.join("")}</div>`
			: ""
	}</section>
  <div class="art"><img src="assets/postcat.png" alt=""></div>`;
}
const alltags = () => [...new Set(alive().flatMap((p) => p.tags))];
function searchBar(desk) {
	return `<label class="search">${ico("Search", 17)}<input id="search" type="search" autocomplete="off" placeholder="${desk ? "搜索文章" : "搜索文章、标签或正文…"}" value="${esc(desk ? state.find || "" : state.query)}" aria-label="搜索文章">${desk ? "" : "<kbd>Ctrl K</kbd>"}</label>`;
}
function inboxPage() {
	main.innerHTML = `<div id="inbox">
  <div class="heading"><div class="headingname"><h1>${esc(state.cat || (state.tag ? "# " + state.tag : filters[state.filter][1]))}</h1><span id="total"></span></div>
  <div class="tools">${searchBar(false)}${btn("sort", "ArrowDownWideNarrow", sorts[state.sort] + ico("ChevronDown", 14), "box sort")}${icon("filters", "SlidersHorizontal", "筛选文章", "box " + (state.tag || state.cat || state.filter !== "all" ? "on" : ""))}</div></div>
  <div class="sheet"><div id="colhead"></div><div id="rows"></div><div id="pagination"></div></div></div>`;
	rows();
}
function pageSize() {
	const reserved = matchMedia("(max-width:710px)").matches ? 84 : 104;
	return Math.min(12, Math.max(4, Math.floor(($(".sheet").clientHeight - reserved) / 75)));
}
function rows() {
	const total = list(),
		n = pageSize(),
		max = Math.ceil(total.length / n) || 1;
	state.page = Math.min(max, Math.max(state.page, 1));
	const start = (state.page - 1) * n,
		show = total.slice(start, start + n);
	$("#total").textContent = total.length + " 篇";
	$("#colhead").innerHTML =
		`<div class="row headings"><input type="checkbox" data-act="checkAll" aria-label="选择本页" ${show.length && show.every((p) => chosen.has(p.id)) ? "checked" : ""}>
  ${
		chosen.size
			? `<div class="batch">已选 ${chosen.size} 篇 ${state.filter === "trash" ? btn("restoreGroup", "ArchiveRestore", "恢复") : btn("groupFav", "Star", "收藏") + btn("groupCat", "Folder", "分类") + btn("groupTags", "Tags", "标签") + btn("groupTrash", "Trash2", "移入回收站")}${btn("unselect", null, "取消")}</div>`
			: `<span>文章标题</span><span class="catcol">分类</span><span class="status">状态</span><span class="date">最近编辑</span><span></span>`
	}</div>`;
	const y = $("#rows").scrollTop;
	$("#rows").innerHTML =
		show
			.map((p) => {
				let q = state.query.trim(),
					idx = p.body.toLowerCase().indexOf(q.toLowerCase());
				let sub =
					q && idx >= 0
						? esc(p.body.slice(Math.max(0, idx - 16), idx + 50))
						: p.tags.map((t) => "# " + esc(t)).join("　");
				return `<div class="row letter ${chosen.has(p.id) ? "checked" : ""}" data-id="${p.id}">
      <input type="checkbox" aria-label="选择${esc(name(p))}" data-act="check:${p.id}" ${chosen.has(p.id) ? "checked" : ""}>
      <button class="titlecell" data-act="open:${p.id}" title="${esc(name(p))}">${stamp(p)}<span class="rowtext"><b>${esc(name(p))}</b><small>${sub || "暂无标签"}</small></span></button>
      <div class="catcol">${catMark(p.cat)}</div>
      <span class="status ${p.draft ? "draft" : ""}">${p.error ? "属性错误" : p.draft ? "草稿" : "已发布"}</span><time class="date">${p.updated || p.date}</time>
      <div class="actions">${p.trash ? icon("restore:" + p.id, "ArchiveRestore", "恢复") : icon("fav:" + p.id, "Star", p.fav ? "取消收藏" : "收藏", p.fav ? "star" : "")}${icon("more:" + p.id, "Ellipsis", "更多操作")}</div></div>`;
			})
			.join("") ||
		`<div class="empty">${ico("MailOpen", 43)}<h3>${state.query ? "没有找到相关文章" : "这里还没有文章"}</h3>${btn("clear", null, "返回全部文章", "box")}</div>`;
	$("#rows").scrollTop = y;
	$("#pagination").innerHTML =
		`<span>${total.length ? `第 ${start + 1}–${start + show.length} 篇，共 ${total.length} 篇` : "共 0 篇"}</span><div>${btn("page:" + (state.page - 1), "ChevronLeft", "", "icon", "上一页", state.page === 1 ? "disabled" : "")}${Array.from({ length: max }, (_, i) => btn("page:" + (i + 1), null, i + 1, "icon " + (i + 1 === state.page ? "now" : ""))).join("")}${btn("page:" + (state.page + 1), "ChevronRight", "", "icon", "下一页", state.page === max ? "disabled" : "")}</div>`;
}

function deskSide() {
	$("#sidebody").innerHTML =
		searchBar(true) +
		`<div class="overline">最近编辑 ${icon("toInbox", "Inbox", "返回信箱")}</div><div id="deskList"></div>`;
	deskRows();
}
function deskRows() {
	const l = list("all", state.find || "", "", "");
	$("#deskList").innerHTML =
		l
			.map(
				(p) =>
					`<button data-id="${p.id}" class="note ${state.current === p.id ? "active" : ""}" title="${esc(name(p))}" data-act="open:${p.id}">${ico(p.draft ? "FilePenLine" : "FileText", 17)}<span><b>${esc(name(p))}</b><small>${p.date.slice(5)}　·　${esc(p.cat || "未分类")}${p.draft ? "　<i>草稿</i>" : ""}</small></span></button>`,
			)
			.join("") || "<small>未找到文章</small>";
}
function tabs() {
	$("#tabs").innerHTML =
		state.tabs
			.filter((id) => post(id) && !post(id).trash)
			.map(
				(id) =>
					`<div class="tab ${id === state.current ? "selected" : ""} ${temporary === id ? "temporary" : ""}">${btn("tab:" + id, post(id).draft ? "FilePenLine" : "FileText", "<span>" + esc(name(post(id))) + "</span>", "", name(post(id)))}${icon("close:" + id, "X", "关闭文章")}</div>`,
			)
			.join("") + icon("new", "Plus", "新建文章");
	$(".tab.selected")?.scrollIntoView({ block: "nearest", inline: "nearest" });
}
function deskPage() {
	const p = post();
	if (!state.tabs.includes(p.id)) state.tabs.push(p.id);
	main.innerHTML = `<div class="tabstrip">${icon("fold", fold ? "PanelLeftOpen" : "PanelLeftClose", "切换侧栏", "foldbtn")}<div id="tabs"></div>
      <div class="barbuttons">${btn("preview", "Eye", "预览", "smallbtn")}${btn("publish", "Send", "发布", "primary smallbtn")}</div></div>
   <div class="document"><div class="docbody"><div class="paper">
      <div class="docbar">
      <div class="format">${icon("undo", "Undo2", "撤销")}${icon("redo", "Redo2", "重做")}${sep}${btn("mode", modes[state.mode][0], modes[state.mode][1] + ico("ChevronDown", 14), "mode")}</div>
      <div class="format">${icon("pinTools", "Type", "显示或隐藏格式栏", state.tools ? "on" : "")}${icon("outline", "ListTree", "文章目录", drawer === "outline" ? "on" : "")}${icon("properties", "PanelRight", "文章属性", drawer === "properties" ? "on" : "")}${icon("focus", focusMode ? "Minimize" : "Maximize", "专注写作")}${icon("options", "Ellipsis", "更多操作")}</div>
      </div>
      <div id="toolbox" ${state.tools ? "" : "hidden"}>${formats()}</div>
      <div class="scroller">
      <div class="writing"><div class="letterhead">
      <div class="letterTitle"><textarea rows="1" spellcheck="false" id="title" placeholder="输入文章标题" aria-label="文章标题">${esc(p.title)}</textarea><div id="meta"></div></div>
      <button class="postage" data-act="properties" title="编辑封面" aria-label="编辑封面">${stamp(p)}<img class="seal" src="assets/seal.svg" alt=""></button>
      </div>
      <div id="writer" class="${state.mode}"></div></div>
      </div></div></div>
      <div id="drawer" hidden></div></div>
      <div class="statusbar"><span id="saved" data-act="local" title="保存状态 · 点击立即保存">${ico("CloudCheck", 16)}已保存</span><span id="wordcount">${count(p)}</span>${btn("history", "History", "历史版本")}</div>`;
	tabs();
	meta();
	fit($("#title"));
	paintBody();
	draw();
	const remember = state.locations[p.id] || {};
	range = remember.range || [0, 0];
	$(".scroller").scrollTop = remember.y || 0;
	$(".scroller").onscroll = () => {
		state.locations[p.id] = { y: $(".scroller").scrollTop, range: [...range] };
	};
	updateStatus(p);
}
function meta() {
	const p = post();
	$("#meta").innerHTML =
		btn("properties", "CalendarDays", p.date) +
		btn("properties", "Folder", esc(p.cat || "未分类")) +
		btn("properties", "Tag", p.tags.map(esc).join("、") || "添加标签") +
		btn("properties", null, p.draft ? "草稿" : "已发布", "state " + (p.draft ? "draft" : ""));
}
function updateLocation() {
	if (!$(".scroller") || state.view !== "desk") return;
	state.locations[state.current] = { y: $(".scroller").scrollTop, range: [...range] };
}
function formats() {
	return [
		["Heading2", "二级标题"],
		["Bold", "加粗"],
		["Italic", "斜体"],
		["Strikethrough", "删除线"],
		["Code", "行内代码"],
		["Link", "链接"],
		["Quote", "引用"],
		["List", "列表"],
		["SquareCode", "代码块"],
		["Image", "插入图片"],
	]
		.map(([i, t]) => icon("fmt:" + i, i, t))
		.join("");
}
function fit(el) {
	if (!el || el.closest(".sourcePane")) return;
	el.style.height = "0";
	el.style.height = el.scrollHeight + 2 + "px";
}
const renderer = new marked.Renderer();
renderer.html = (t) => esc(t.raw);
renderer.link = (t) => `<span class="link" title="${esc(t.href)}">${esc(t.text)}</span>`;
renderer.image = (t) => {
	const src = imageUrl(t.href, post());
	return src
		? `<img class="inlinepic" data-ref="${esc(t.href)}" src="${src}" alt="${esc(t.text)}" loading="lazy">`
		: esc(t.text);
};
renderer.code = (t) => {
	const lang = (t.lang || "").split(" ")[0];
	let lines = t.text
		.split("\n")
		.map((l) =>
			esc(l).replace(
				/(&quot;.*?&quot;|&#39;.*?&#39;)|\b(true|false|const|function|let|export|for|return|var|import)\b|(\s*\/\/.*$)/g,
				(m, str, kw) => `<i class="${str ? "str" : kw ? "kw" : "comment"}">${m}</i>`,
			),
		);
	const title = { ts: "TypeScript", js: "JavaScript", sh: "Shell" }[lang] || lang || "Text";
	return `<div class="codebox"><div>${btn("codeOptions", "CodeXml", esc(title) + ico("ChevronDown", 13), "", "语言、文件名和高亮行")}${icon("copyCode", "Copy", "复制代码")}</div><pre>${lines.map((l, i) => `<span><s>${i + 1}</s>${l}</span>`).join("")}</pre></div>`;
};
const md = (s) => renderMarkdown(s);
// In split view the textarea owns input, IME, selection and undo. The read-only
// layer underneath supplies color and height, with the same text and wrapping.
function highlightSource() {
	const layer = $("#sourceInk");
	if (!layer) return;
	const text = $("#source").value;
	const ink = (kind, token) => '<span class="tok-' + kind + '">' + esc(token) + "</span>";
	let fence = null;
	const inline =
		/\\.|(`+)(?!`)(.+?)\1(?!`)|!?\[[^\]\n]*\]\([^\n)]*\)|\*\*[^*]+\*\*|__[^_]+__|~~[^~]+~~|\*[^*]+\*|(?<!\w)_[^_]+_(?!\w)|https?:\/\/[^\s<>]+/g;
	function prose(line) {
		let i = 0,
			output = "";
		for (const m of line.matchAll(inline)) {
			const t = m[0];
			output += esc(line.slice(i, m.index));
			if (t.startsWith("\\")) output += esc(t);
			else if (t.startsWith("`")) output += ink("inline", t);
			else if (/^!?\[/.test(t)) {
				const end = t.indexOf("](") + 1;
				output += ink("link", t.slice(0, end)) + ink("string", t.slice(end));
			} else output += ink(t.startsWith("http") ? "link" : "em", t);
			i = m.index + t.length;
		}
		return output + esc(line.slice(i));
	}
	function lineHTML(line) {
		if (fence) {
			if (fence.close.test(line)) {
				fence = null;
				return ink("fence", line);
			}
			if (fence.lang === "markdown" || fence.lang === "md") return markdown(line);
			return code(line, fence.lang);
		}
		const start = /^ {0,3}(`{3,}|~{3,})\s*([\w.+-]*)/.exec(line);
		if (start) {
			const [, mark, lang] = start;
			fence = {
				lang: lang.toLowerCase(),
				close: new RegExp("^ {0,3}" + mark[0] + "{" + mark.length + ",}\\s*$"),
			};
			return ink("fence", line);
		}
		return markdown(line);
	}
	function markdown(line) {
		if (/^ {0,3}#{1,6}(?:\s|$)/.test(line)) return ink("heading", line);
		if (/^\s*(?:[-*_]{3,}\s*$|:::+|\|[ :|-]+\|$)/.test(line)) return ink("fence", line);
		const quote = /^(\s*(?:>\s*)+)/.exec(line);
		if (quote)
			return (
				ink("marker", quote[0]) +
				'<span class="tok-comment">' +
				prose(line.slice(quote[0].length)) +
				"</span>"
			);
		const list = /^\s*(?:[-+*]|\d+[.)])\s+(?:\[[ xX]\]\s*)?/.exec(line);
		return list ? ink("marker", list[0]) + prose(line.slice(list[0].length)) : prose(line);
	}
	function code(line, lang) {
		if (["text", "txt", "plain", "plaintext"].includes(lang)) return esc(line);
		const shell = /^(?:bash|sh|shell|shellsession|zsh|routeros|ps1|powershell)$/.test(lang);
		const tokens =
			/(["'`])(?:\\.|(?!\1)[^\\])*\1|(?:^|(?<=\s))(?:#|\/\/).*|\$\{[^}]*\}|\$[\w?@]+|(?:^|(?<=\s))--?[a-zA-Z][\w-]*|\b(?:0x[\da-fA-F]+|\d+(?:\.\d+)*)\b|[a-zA-Z_][\w-]*|[{}()[\]=:;,.|&<>+*/!-]/g;
		let out = "",
			i = 0,
			command = shell;
		for (const m of line.matchAll(tokens)) {
			const t = m[0],
				tail = line.slice(m.index + t.length);
			let kind = "";
			if (m[1]) kind = "string";
			else if (t.startsWith("#") || t.startsWith("//")) kind = "comment";
			else if (/^\d/.test(t)) kind = "number";
			else if (/^\$|^-[\w-]/.test(t)) kind = "variable";
			else if (
				/^(?:as|async|await|break|case|class|const|continue|def|default|do|done|echo|elif|else|end|enum|export|extends|false|fi|for|from|function|if|import|in|interface|let|local|new|null|of|return|set|then|throw|true|try|type|undefined|var|while|yield)$/.test(
					t,
				)
			)
				kind = "keyword";
			else if (/^\w/.test(t)) {
				if (/^\s*[:=]/.test(tail)) kind = "variable";
				else if (command || /^\s*\(/.test(tail)) kind = "function";
			} else kind = "punct";
			out += esc(line.slice(i, m.index)) + (kind ? ink(kind, t) : esc(t));
			i = m.index + t.length;
			command = shell && /^[;|&]$/.test(t);
		}
		return out + esc(line.slice(i));
	}
	layer.innerHTML = text.split("\n").map(lineHTML).join("\n");
	if (state.sync === false)
		layer.parentElement.style.setProperty("--paneHeight", layer.getBoundingClientRect().height + "px");
}
const active = () => $("#writer textarea");
let editStart = 0,
	editStop = 0;
function paintBody(at = null) {
	const w = $("#writer"),
		p = post(),
		s = p.body;
	if (state.mode !== "live") {
		editStart = 0;
		editStop = s.length;
		const source = '<textarea id="source" spellcheck="false" aria-label="Markdown 源码"></textarea>';
		w.innerHTML =
			'<div class="sourcePane"><pre id="sourceInk" aria-hidden="true"></pre>' +
			source +
			"</div>" +
			(state.mode === "split" ? '<article class="prose" id="split">' + md(s) + "</article>" : "");
		active().value = s;
		highlightSource();
		fit(active());
		setupSplit();
		return;
	}
	let pos = 0;
	const blocks = marked.lexer(s),
		collection = [];
	for (const t of blocks) {
		let len = t.raw.length;
		if (t.type !== "space") {
			const end = pos + t.raw.trimEnd().length;
			collection.push([pos, end]);
		}
		pos += len;
	}
	w.innerHTML = `<article class="prose">${collection.map(([a, b]) => `<div tabindex="0" role="button" class="block" data-start="${a}" data-end="${b}">${md(s.slice(a, b))}</div>`).join("")}<div class="writeend" data-start="${s.length}" data-end="${s.length}">${s ? "" : "开始写作，或在空行输入 / …"}</div></article>`;
	tableTools();
	if (at !== null) {
		const all = $$("[data-start]", w);
		const chosen =
			all.find((b) => +b.dataset.start <= at && +b.dataset.end >= at) ||
			all.find((b) => +b.dataset.start >= at) ||
			all.at(-1);
		startBlock(chosen, at);
	}
}
function startBlock(el, at = null) {
	const s = post().body;
	editStart = +el.dataset.start;
	editStop = +el.dataset.end;
	const txt = document.createElement("textarea");
	txt.spellcheck = false;
	txt.setAttribute("aria-label", "编辑当前段落");
	txt.rows = 1;
	txt.value = s.slice(editStart, editStop);
	if (/^## /.test(txt.value)) txt.className = "hline";
	if (/^\x60{3}/.test(txt.value)) txt.className = "codeedit";
	el.replaceWith(txt);
	fit(txt);
	txt.focus({ preventScroll: true });
	txt.setSelectionRange(
		at == null ? txt.value.length : at - editStart,
		at == null ? txt.value.length : at - editStart,
	);
	rememberRange();
}
function rememberRange() {
	const t = active();
	if (t && document.activeElement === t) {
		range = [editStart + t.selectionStart, editStart + t.selectionEnd];
		updateLocation();
	}
}
function openBlock(el, event) {
	let off = null,
		a = +el.dataset.start;
	if (event?.clientX) {
		const caret = document.caretPositionFromPoint?.(event.clientX, event.clientY);
		if (caret && el.contains(caret.offsetNode) && caret.offsetNode.nodeType === 3) {
			const sub = post().body.slice(a, +el.dataset.end).indexOf(caret.offsetNode.textContent);
			if (sub >= 0) off = a + sub + caret.offset;
		}
	}
	if (active()) {
		paintBody();
		el = $('[data-start="' + a + '"]') || $(".writeend");
	}
	startBlock(el, off);
}
function editBody(t) {
	const p = post();
	let val = t.value;
	if (editStart === editStop && editStart === p.body.length && p.body && !p.body.endsWith("\n\n") && val) {
		const prefix = p.body.endsWith("\n") ? "\n" : "\n\n";
		p.body += prefix;
		editStart += prefix.length;
		editStop = editStart;
	}
	record();
	// The next visible block still points at the old character positions.
	const delta = val.length - (editStop - editStart);
	if (delta && state.mode === "live") {
		for (let next = t.nextElementSibling; next; next = next.nextElementSibling) {
			if (!next.hasAttribute("data-start")) continue;
			next.dataset.start = +next.dataset.start + delta;
			next.dataset.end = +next.dataset.end + delta;
		}
	}
	p.body = p.body.slice(0, editStart) + val + p.body.slice(editStop);
	editStop = editStart + val.length;
	rememberRange();
	fit(t);
	highlightSource();
	if ($("#split")) $("#split").innerHTML = md(p.body);
	modified();
	temporary = null;
	if (drawer === "outline") draw();
}
const undoLog = {},
	redoLog = {};
function record() {
	const p = post(),
		stack = (undoLog[p.id] ??= []);
	if (stack.at(-1) !== p.body) stack.push(p.body);
	if (stack.length > 100) stack.shift();
	redoLog[p.id] = [];
}
function moveEdit(back) {
	const p = post(),
		to = back ? redoLog : undoLog,
		from = back ? undoLog : redoLog;
	if (!from[p.id]?.length) return notify(back ? "已是最初的内容" : "没有可重做的内容", "Info");
	(to[p.id] ??= []).push(p.body);
	p.body = from[p.id].pop();
	range = [0, 0];
	paintBody();
	modified();
}
function insert(str, start = range[0], stop = range[1], select = false) {
	record();
	const p = post();
	start = Math.min(start, p.body.length);
	p.body = p.body.slice(0, start) + str + p.body.slice(stop);
	range = [start + str.length, start + str.length];
	modified();
	paintBody(select ? start : null);
	if (active()) {
		let loc = range[0] - editStart;
		active().setSelectionRange(loc, loc);
		if (select) active().focus();
	}
}
const fmt = {
	Heading2: ["## ", "", "小节标题"],
	Bold: ["**", "**", "粗体文字"],
	Italic: ["*", "*", "斜体文字"],
	Strikethrough: ["~~", "~~", "删除线"],
	Link: ["[", "](https://)", "链接文字"],
	Quote: ["> ", "", "引用文字"],
	List: ["- ", "", "列表项目"],
	SquareCode: ["\x60\x60\x60ts\n", "\n\x60\x60\x60", "// code"],
	Code: ["\x60", "\x60", "code"],
	Minus: ["---\n", "", ""],
	Table: ["| 列一 | 列二 |\n| --- | --- |\n| 内容 | 内容 |\n", "", ""],
};
function format(type, slash = false) {
	let [a, b] = range,
		s = post().body;
	if (slash) a -= slashLength;
	if (type === "Image") {
		if (slash) insert("", a, b);
		photoTarget = "body";
		$("#pick").click();
		return;
	}
	let [before, after, placeholder] = fmt[type];
	if (
		["Heading2", "List", "Quote", "SquareCode", "Table", "Minus"].includes(type) &&
		a > 0 &&
		s[a - 1] !== "\n"
	)
		before = "\n\n" + before;
	insert(before + ((!slash && s.slice(a, b)) || placeholder) + after, a, b, true);
}
function draw() {
	const d = $("#drawer"),
		p = post();
	d.hidden = !drawer;
	for (const a of ["outline", "properties"])
		$('.docbar [data-act="' + a + '"]').classList.toggle("on", drawer === a);
	if (!drawer) {
		d.innerHTML = "";
		return;
	}
	const header = (t) => `<div class="paneltitle"><b>${t}</b>${icon("dismiss", "X", "关闭")}</div>`;
	if (drawer === "properties") {
		d.innerHTML =
			header("文章属性") +
			`<div class="fields"><label>文章封面${p.cover.trim() ? "" : " · 自动插图 " + String(coverNumber(p)).padStart(2, "0")}</label>
      <button class="cover" data-act="cover">${stamp(p)}<span>${ico("ImagePlus", 16)} 更换图片</span></button>
      <div class="linebuttons">${btn("chooseCover", null, "从正文选择")}${btn("coverURL", null, "外链")}${p.cover ? btn("noCover", null, "恢复插图") : ""}</div><label>文章摘要<textarea data-field="desc" rows="4" placeholder="写一段简单的摘要…">${esc(p.desc)}</textarea></label>
      ${btn("excerpt", null, "从正文提取", "textlink")}
      <label>分类<input data-field="cat" list="options" value="${esc(p.cat)}" placeholder="未分类"></label><datalist id="options">${cats()
				.map((c) => `<option>${esc(c)}</option>`)
				.join("")}</datalist>
      <label>标签<input data-field="tags" list="tags" value="${esc(p.tags.join(", "))}" placeholder="用逗号分隔"></label>
      <datalist id="tags">${alltags()
				.map((t) => "<option>" + esc([...new Set([...p.tags, t])].join(", ")) + "</option>")
				.join("")}</datalist>
      <label>发布日期<input type="date" data-field="date" value="${esc(p.date)}"></label>
      <label class="toggle">保存为草稿<input data-field="draft" type="checkbox" ${p.draft ? "checked" : ""}></label>
      <label>更新日期<input type="date" data-field="updated" value="${esc(p.updated)}"></label>
<label>语言<input data-field="lang" placeholder="跟随博客" value="${esc(p.lang)}"></label>
<small>${esc(p.path || name(p) + "/index.md")}</small>
<div class="linebuttons">${p.path ? btn("yaml", null, "原始 YAML") + btn("rename:" + p.id, null, "改名") + btn("folder:" + p.id, null, "位置") : ""}</div>
${pendingMenu(p)}</div>`;
	} else if (drawer === "outline") {
		d.innerHTML =
			header("文章目录") +
			`<div class="outlines">${Array.from(p.body.matchAll(/^(#{1,4}) (.+)/gm), (x) => btn("jump:" + x.index, "Hash", esc(x[2]), "lv" + x[1].length)).join("") || "添加标题后自动生成目录"}</div>`;
	} else {
		d.innerHTML = header("历史版本") + '<div class="outlines">正在读取…</div>';
		run(historyList(p));
	}
}
function hidePop() {
	pop.hidden = true;
	pop.innerHTML = "";
	pop.className = "";
}
function place(el, style = "", xy = null) {
	const r = el.getBoundingClientRect();
	pop.hidden = false;
	pop.className = style;
	let x = xy?.[0] ?? r.right - pop.offsetWidth,
		y = xy?.[1] ?? r.bottom + 7;
	pop.style.left = Math.max(8, Math.min(x, innerWidth - pop.offsetWidth - 8)) + "px";
	pop.style.top = Math.max(7, Math.min(y, innerHeight - pop.offsetHeight - 8)) + "px";
}
function menu(el, items, xy) {
	pop.innerHTML = items
		.map((it) =>
			typeof it === "string"
				? `<small>${it}</small>`
				: btn(it[0], it[1], esc(it[2]) + (it[3] ? ico("Check", 15) : ""), it[3] ? "on" : ""),
		)
		.join("");
	place(el, "menu", xy);
}
function modal(title, body, actions = "", cls = "") {
	dialogs.className = cls;
	dialogs.innerHTML = `<div class="paneltitle"><b>${esc(title)}</b>${icon("cancel", "X", "关闭")}</div><div class="modalbody">${body}</div>${actions ? `<div class="modalfoot">${btn("cancel", null, "取消", "box")}${actions}</div>` : ""}`;
	dialogs.showModal();
}
function confirmAct(title, text, a, label) {
	modal(title, "<p>" + text + "</p>", btn(a, null, label, "primary"));
}
function clearFilter() {
	state.filter = "all";
	state.cat = state.tag = state.query = "";
	state.page = 1;
	chosen.clear();
}
function go(view, id = state.current, fixed = true) {
	if (state.view === "desk" && post()) flushLater(post());
	if (view === "desk" && id == null) return createNew();
	if (view === "desk") {
		if (!fixed && temporary != null && id !== temporary && !state.tabs.includes(id))
			state.tabs = state.tabs.filter((t) => t !== temporary);
		temporary = fixed || state.tabs.includes(id) ? null : id;
		state.current = id;
		if (!state.tabs.includes(id)) state.tabs.push(id);
	}
	if (view === "inbox") {
		state.find = "";
		fold = false;
	}
	focusMode = false;
	drawer = "";
	state.view = view;
	chosen.clear();
	if (location.hash || view === "album") history.replaceState(null, "", "#" + view);
	render();
}
function createNew() {
	const id = crypto.getRandomValues(new Uint32Array(1))[0];
	const used = new Set(alive().filter((p) => !p.cover).map(coverNumber));
	const unused = repo.illustrations.map((_, i) => i + 1).filter((n) => !used.has(n));
	const obj = {
		id,
		title: "",
		cat: "",
		desc: "",
		tags: [],
		body: "",
		cover: "",
		updated: "",
		lang: "",
		autoCover: unused.length ? unused[id % unused.length] : (id % repo.illustrations.length) + 1,
		fav: false,
		draft: true,
		date: today(),
		changed: Date.now(),
	};
	state.posts.unshift(obj);
	state.find = "";
	go("desk", id);
	$("#title").focus();
}
function onAction(a, el, xy) {
	hidePop();
	const [op, v] = a.split(":"),
		id = Number(v),
		p = post(),
		item = post(id);
	if (op.startsWith("album-")) return run(album.action(op.slice(6), v, el));
	if (extraActions.has(op)) return run(extraAction(op, id, el, v));
	switch (op) {
		case "album":
			return run(album.open());
		case "simulate": {
			const frame = $(".mock iframe"),
				target = new URL(frame.src);
			if (target.searchParams.has("biancoOffline")) target.searchParams.delete("biancoOffline");
			else target.searchParams.set("biancoOffline", "1");
			el.setAttribute("aria-pressed", String(target.searchParams.has("biancoOffline")));
			frame.src = target.href;
			return;
		}
		case "side":
			document.body.classList.toggle("mobileOpen");
			return;
		case "dismissSide":
			document.body.classList.remove("mobileOpen");
			return;
		case "inbox":
		case "toInbox":
		case "desk":
			return go(op === "desk" ? "desk" : "inbox");
		case "fold":
			fold = !fold;
			return render();
		case "new":
			return createNew();
		case "night":
			state.theme = dark() ? "light" : "dark";
			topbar();
			persist();
			return;
		case "theme":
			state.theme = v;
			topbar();
			persist();
			return settings();
		case "page":
			state.page = id;
			$("#rows").scrollTop = 0;
			rows();
			return persist();
		case "cats":
			catOpen = !catOpen;
			return inboxSide();
		case "tags":
			tagOpen = !tagOpen;
			return inboxSide();
		case "clear":
		case "f":
		case "category":
		case "tag": {
			const prev = state.cat,
				pt = state.tag;
			clearFilter();
			if (op === "f") state.filter = v;
			if (op === "category" && prev !== cats()[id]) state.cat = cats()[id];
			if (op === "tag" && pt !== alltags()[id]) state.tag = alltags()[id];
			break;
		}
		case "sort":
			return menu(
				el,
				Object.entries(sorts).map(([k, t]) => ["order:" + k, "", t, state.sort === k]),
			);
		case "order":
			state.sort = v;
			state.page = 1;
			break;
		case "filters":
			return menu(el, [
				"文章状态",
				...["all", "draft", "published"].map((k) => [
					"filter:" + k,
					filters[k][0],
					filters[k][1],
					state.filter === k,
				]),
				"分类",
				...cats().map((c, i) => ["filtercat:" + i, "Folder", c, c === state.cat]),
				["clear", "RotateCcw", "清除筛选"],
			]);
		case "filter":
			state.filter = v;
			state.page = 1;
			chosen.clear();
			break;
		case "filtercat":
			state.cat = state.cat === cats()[id] ? "" : cats()[id];
			state.page = 1;
			chosen.clear();
			break;
		case "open":
		case "tab":
			if (item.trash) return onAction("more:" + v, el);
			go("desk", id, op === "tab");
			locateMatch(item);
			return;
		case "close": {
			if (p.id === id) flushLater(p);
			state.tabs = state.tabs.filter((x) => x !== id);
			if (!item.path && !item.title && !item.body && !item.desc && !item.cat)
				state.posts = state.posts.filter((o) => o.id !== id);
			return state.tabs.length ? go("desk", p.id === id ? state.tabs.at(-1) : p.id) : go("inbox");
		}
		case "fav":
			item.fav = !item.fav;
			persist();
			inboxSide();
			rows();
			return;
		case "check":
			if (chosen.has(id)) chosen.delete(id);
			else chosen.add(id);
			return rows();
		case "unselect":
			chosen.clear();
			return rows();
		case "checkAll":
			$$("#rows [data-id]").forEach((r) =>
				el.checked ? chosen.add(+r.dataset.id) : chosen.delete(+r.dataset.id),
			);
			return rows();
		case "groupFav":
			chosen.forEach((i) => (post(i).fav = true));
			chosen.clear();
			break;
		case "groupCat":
			return menu(
				el,
				cats().map((c, i) => ["assign:" + i, "Folder", c]),
			);
		case "more":
			return moreMenu(item, el, xy);
		case "trash":
		case "groupTrash":
			return confirmAct(
				"移入回收站",
				(op === "trash" ? `移除《${esc(name(item))}》？` : `移除所选的 ${chosen.size} 篇文章？`) +
					" 仅移动 Markdown 文件，保留图片。将来提交删除后，已发布的文章会下线。",
				"remove:" + v,
				"移入回收站",
			);
		case "mode":
			return menu(
				el,
				Object.entries(modes).map(([k, [i, t]]) => ["setmode:" + k, i, t, state.mode === k]),
			);
		case "setmode": {
			const caret = [...range];
			state.mode = v;
			render();
			if (v !== "live") {
				active().focus({ preventScroll: true });
				active().setSelectionRange(...caret);
			}
			return;
		}
		case "options":
			return menu(el, [
				["find", "Search", "查找与替换"],
				["history", "History", "历史版本"],
				["insertImage", "ImagePlus", "插入图片"],
				["original", "Images", "插入原图"],
				["duplicate:" + p.id, "Copy", "复制为草稿"],
				["local", "Save", "保存文章"],
				["export", "Download", "导出 Markdown"],
				["yaml", "FileCode", "原始 YAML"],
			]);
		case "pinTools":
			state.tools = !state.tools;
			$("#toolbox").hidden = !state.tools;
			el.classList.toggle("on", state.tools);
			persist();
			return;
		case "focus":
			focusMode = !focusMode;
			drawer = "";
			break;
		case "properties":
		case "outline":
		case "dismiss":
		case "history":
			drawer = drawer === op || op === "dismiss" ? "" : op;
			draw();
			fit($("#title"));
			fit(active());
			return;

		case "jump": {
			if (state.mode === "live") {
				paintBody();
				const hit = $('[data-start="' + id + '"]');
				hit?.scrollIntoView({ block: "start", behavior: "smooth" });
			} else {
				const t = active();
				t.focus();
				t.setSelectionRange(id, id);
				$(".scroller").scrollTop = t.offsetTop + (id / Math.max(1, p.body.length)) * t.scrollHeight - 150;
			}
			return;
		}
		case "undo":
		case "redo":
			return moveEdit(op === "undo");
		case "fmt":
		case "slash":
			return format(v, op === "slash");
		case "copyCode": {
			let s = $$("pre span", el.closest(".codebox"))
				.map((x) => x.textContent.slice(x.firstChild.textContent.length))
				.join("\n");
			navigator.clipboard
				?.writeText(s)
				.then(() => notify("代码已复制"))
				.catch(() => notify("浏览器未允许复制", "Info"));
			return;
		}
		case "cover":
		case "insertImage":
			photoTarget = op === "cover" ? "cover" : "body";
			return $("#pick").click();
		case "desktop":
		case "phone":
			$(".mock").classList.toggle("phone", op === "phone");
			$$(".previewtools button:not([data-act=simulate])").forEach((b) =>
				b.classList.toggle("on", b === el),
			);
			return;
		case "cancel":
			return dialogs.close();
		default:
			return;
	}
	render();
}

document.addEventListener("pointerdown", (e) => {
	if (!pop.contains(e.target)) hidePop();
	if (e.target.closest("#palette,#toolbox,.docbar") && e.target.closest("button")) e.preventDefault();
});
document.addEventListener("click", (e) => {
	const pic = e.target.closest(".inlinepic");
	if (pic && !dialogs.open) return pictureMenu(pic);
	const el = e.target.closest("[data-act]");
	if (el) return onAction(el.dataset.act, el);
	if (e.target === dialogs) {
		const r = dialogs.getBoundingClientRect();
		if (e.clientX < r.left || e.clientY < r.top || e.clientY > r.bottom || e.clientX > r.right)
			dialogs.close();
		return;
	}
	if (dialogs.open) return;
	const row = e.target.closest(".letter");
	if (row) return onAction("open:" + row.dataset.id, row);
	const block = e.target.closest("[data-start]");
	if (block) return openBlock(block, e);
	if (
		state.mode === "live" &&
		active() &&
		e.target !== active() &&
		!e.target.closest("#toolbox,.docbar,#drawer")
	)
		paintBody();
});
document.addEventListener("contextmenu", (e) => {
	const el = e.target.closest("[data-id]");
	if (!el || state.view !== "inbox") return;
	e.preventDefault();
	onAction("more:" + el.dataset.id, el, [e.clientX, e.clientY]);
});
document.addEventListener("auxclick", (e) => {
	const el = e.target.closest("[data-id]");
	if (e.button === 1 && el && !post(el.dataset.id).trash) {
		e.preventDefault();
		go("desk", +el.dataset.id);
	}
});
document.addEventListener("input", (e) => {
	const t = e.target,
		p = post();
	if (t.id === "search") {
		if (state.view === "album") return album.search(t.value);
		if (state.view === "inbox") {
			state.query = t.value;
			state.page = 1;
			chosen.clear();
			rows();
		} else {
			state.find = t.value;
			deskRows();
		}
		persist();
		return;
	}
	if (t.id === "pinSetup") {
		state.tools = t.checked;
		if (state.view === "desk") render();
		else persist();
		return;
	}
	if (t === active()) {
		editBody(t);
		hidePop();
		if (!e.isComposing) slashMenu(t);
	}
	if (t.id === "title") {
		p.title = t.value;
		fit(t);
		temporary = null;
		modified();
		tabs();
		deskRows();
	}
	const field = t.dataset.field;
	if (field) {
		if (
			field === "draft" &&
			t.checked &&
			!p.draft &&
			p.path &&
			!confirm("改为草稿后，下次发布此变更将使文章从站点下线。继续吗？")
		) {
			t.checked = false;
			return;
		}
		if (field === "updated") p.manualDate = true;
		p[field] =
			field === "draft"
				? t.checked
				: field === "tags"
					? [
							...new Set(
								t.value
									.split(/[,，]/)
									.map((s) => s.trim())
									.filter(Boolean),
							),
						]
					: t.value;
		meta();
		modified();
		deskRows();
		tabs();
	}
});
document.addEventListener("selectionchange", () => {
	const t = active();
	if (!t || document.activeElement !== t) return;
	rememberRange();
	if (state.tools) return;
	clearTimeout(selectTimer);
	if (t.selectionStart === t.selectionEnd) {
		if (pop.className === "float") hidePop();
		return;
	}
	selectTimer = setTimeout(() => {
		if (!t.isConnected || document.activeElement !== t || !pop.hidden) return;
		pop.innerHTML = formats();
		const r = t.getBoundingClientRect();
		place(t, "float", [Math.max(r.left, innerWidth / 2 - 160), Math.max(75, r.top - 50)]);
	}, 130);
});
document.addEventListener("keydown", (e) => {
	if (state?.view === "album" && !e.isComposing && album.key(e)) return;
	if (e.isComposing || dialogs.open) return;
	const t = e.target,
		k = e.key.toLowerCase(),
		cmd = e.ctrlKey || e.metaKey;
	if (k === "escape") {
		if (!pop.hidden) hidePop();
		else if (drawer) onAction("dismiss");
		else if (focusMode) onAction("focus");
		else if (document.body.classList.contains("mobileOpen")) onAction("dismissSide");
		else if (active() && state.mode === "live") paintBody();
		return;
	}
	if (cmd && ["s", "k"].includes(k)) {
		e.preventDefault();
		return k === "s" ? onAction("local") : $("#search")?.focus();
	}
	if (k === "enter" && t.id === "title") {
		e.preventDefault();
		if (state.mode === "live") paintBody(0);
		else active().focus();
		return;
	}
	if (k === "enter" && t.matches(".block")) {
		e.preventDefault();
		openBlock(t);
		return;
	}
	if (t === active()) {
		if (!pop.hidden && $('.menu [data-act^="slash:"]') && ["arrowdown", "arrowup", "enter"].includes(k)) {
			e.preventDefault();
			const items = $$("button", pop),
				pos = items.indexOf($(".on", pop));
			if (k === "enter") return onAction(items[Math.max(0, pos)].dataset.act);
			const next = (pos + (k === "arrowdown" ? 1 : -1) + items.length) % items.length;
			items.forEach((b, i) => b.classList.toggle("on", i === next));
			return;
		}
		if (cmd && (k === "b" || k === "i")) {
			e.preventDefault();
			format(k === "b" ? "Bold" : "Italic");
			return;
		}
		if (cmd && k === "z") {
			e.preventDefault();
			moveEdit(!e.shiftKey);
			return;
		}
		if (k === "tab") {
			e.preventDefault();
			insert("  ", ...range, true);
			return;
		}
		if (k === "enter" && cmd && state.mode === "live") {
			e.preventDefault();
			paintBody();
			return;
		}
		if (
			k === "enter" &&
			state.mode === "live" &&
			!e.shiftKey &&
			t.selectionStart === t.value.length &&
			t.value.endsWith("\n") &&
			t.value.trim() &&
			t.value.split("\x60\x60\x60").length % 2 === 1
		) {
			// A blank line commits the previous paragraph and starts a fresh one.
			e.preventDefault();
			const next = editStop + 1;
			insert("\n", editStop, editStop, true);
			if (editStart !== next) {
				paintBody();
				const block = $$("[data-start]").find((b) => +b.dataset.start > next);
				if (block) {
					const empty = document.createElement("div");
					empty.dataset.start = empty.dataset.end = next;
					block.before(empty);
					startBlock(empty);
				}
			}
			active()?.scrollIntoView({ block: "nearest" });
			return;
		}
		if (
			((k === "arrowdown" && t.selectionEnd === t.value.length) ||
				(k === "arrowup" && !t.selectionStart)) &&
			state.mode === "live"
		) {
			const next = k === "arrowdown" ? t.nextElementSibling : t.previousElementSibling;
			if (next) {
				e.preventDefault();
				openBlock(next);
			}
			return;
		}
	}
});
$("#pick").onchange = (e) => {
	run(media([...e.target.files], photoTarget));
	e.target.value = "";
};
document.addEventListener("paste", (e) => {
	if (e.clipboardData.files.length && state.view === "desk") {
		e.preventDefault();
		run(media(e.clipboardData.files, "body"));
	}
});
main.ondragover = (e) => {
	if (state.view === "desk") e.preventDefault();
};
main.ondrop = (e) => {
	e.preventDefault();
	if (e.dataTransfer.files.length) run(media(e.dataTransfer.files, "body"));
};
document.addEventListener(
	"scroll",
	(e) => {
		if (!pop.contains(e.target)) hidePop();
	},
	true,
);
window.addEventListener("resize", () => {
	if ($("#rows")) rows();
	else {
		fit($("#title"));
		fit(active());
	}
});
window.addEventListener("pagehide", () => {
	persist();
});
matchMedia("(prefers-color-scheme: dark)").addEventListener("change", topbar);
