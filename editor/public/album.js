const album = (() => {
	const sources = {
		picsur: ["CloudCheck", "Picsur 图床"],
		web: ["Globe", "第三方外链"],
		local: ["HardDrive", "仓库本地"],
	};
	const statuses = {
		all: ["Images", "全部图片"],
		done: ["CircleCheck", "已归档"],
		pending: ["Clock3", "待归档"],
		lost: ["CloudOff", "原图失效"],
	};
	const orders = {
		recent: "最近收录",
		new: "最新文章",
		old: "最早文章",
		count: "图片数量",
		name: "文章标题",
	};
	const size = (n) => (n < 1048576 ? Math.ceil(n / 1024) + " KB" : (n / 1048576).toFixed(1) + " MB");
	const totalSize = (list) =>
		size([...new Map(list.map((p) => [p.path, p.bytes])).values()].reduce((a, b) => a + b, 0));
	const label = (b) => (post(b.pid) ? name(post(b.pid)) : b.title);
	const initial = () => ({
		mode: "books",
		status: "all",
		source: "",
		year: "",
		order: "recent",
		query: "",
		book: null,
		scroll: 0,
		offline: false,
	});
	let view = initial(),
		books = [],
		photos = [],
		visible = [],
		slide = [],
		at = 0,
		previous;
	const byKey = (key) => photos.find((p) => p.key === key);
	const bookById = (id) => books.find((b) => b.id === id);
	const pathUrl = (file) =>
		"/picture?path=" +
		encodeURIComponent(file.startsWith("public/") ? file.slice(6) : file.slice("src/content/posts/".length));
	function load(data) {
		books = data.books;
		photos = data.photos.map((p) => ({ ...p, book: bookById(p.bookId) }));
		for (const b of books)
			b.latest = Math.max(0, ...photos.filter((p) => p.book === b).map((p) => Date.parse(p.archivedAt) || 0));
		books.sort((a, b) => b.latest - a.latest || b.date.localeCompare(a.date));
		books.forEach((b, i) => (b.rank = i));
		const backups = Object.fromEntries(
			photos.filter((p) => !p.local && p.managed).map((p) => [p.url, pathUrl(p.path)]),
		);
		window.biancoImages.update(backups);
		if (view.book && !bookById(view.book)) view.book = null;
	}
	async function open() {
		if (state.view === "desk" && post()?.dirty && post()?.title.trim()) await flush(post());
		load(await api("album"));
		fold = false;
		go("album");
	}
	const count = (list, f) => list.filter(f).length;
	const matchesStatus = (p, s) =>
		s === "all" || (s === "done" ? p.managed : s === "pending" ? !p.managed : p.lost);
	function matches(p, ignoreBook = false) {
		if (!ignoreBook && view.book && view.book !== p.book.id) return false;
		if (view.source && p.source !== view.source) return false;
		if (!matchesStatus(p, view.status) || (view.year && !p.book.date.startsWith(view.year))) return false;
		const q = view.query.trim().toLowerCase();
		return (
			!q ||
			[label(p.book), p.book.path, p.filename, p.path, p.url, p.i ? "正文" : "封面", sources[p.source][1]]
				.join(" ")
				.toLowerCase()
				.includes(q)
		);
	}
	function mount() {
		sidebar();
		main.innerHTML = `<div id="album-page">
      <div class="heading">
        <div class="headingname" id="album-heading"></div>
        <div class="tools">
          <label class="search">${ico("Search", 17)}<input id="search" type="search" aria-label="搜索文章或图片" placeholder="搜索文章或图片…" value="${esc(view.query)}" autocomplete="off"><kbd>Ctrl K</kbd></label>
          <span id="album-order"></span><span id="album-switch"></span>
        </div>
      </div>
      <div id="album-options"></div>
      <div id="album-scroll" tabindex="-1"><div id="album-list"></div></div>
    </div>`;
		draw();
		$("#album-scroll").scrollTop = view.scroll;
		$("#album-scroll").onscroll = (e) => {
			if (e.target.isConnected) view.scroll = e.target.scrollTop;
		};
	}
	function sidebar() {
		const n = count(photos, (p) => p.managed);
		rail.innerHTML =
			btn("album-scan", "RefreshCw", "扫描归档", "new primary", "扫描图片并检查归档情况") +
			`<div id="sidebody">
      <div class="navlist">${Object.entries(statuses)
				.map(([key, [glyph, title]]) =>
					btn(
						"album-status:" + key,
						glyph,
						title + "<small>" + count(photos, (p) => matchesStatus(p, key)) + "</small>",
						view.status === key ? "active" : "",
					),
				)
				.join("")}</div>
      <section class="a-sources"><div class="overline">图片来源</div>
      ${Object.entries(sources)
				.map(([key, [glyph, title]]) =>
					btn(
						"album-source:" + key,
						glyph,
						title + "<small>" + count(photos, (p) => p.source === key) + "</small>",
						"folder a-" + key + (view.source === key ? " active" : ""),
						"",
						`aria-pressed="${view.source === key}"`,
					),
				)
				.join("")}</section>
      <section class="a-archive"><div class="overline">归档进度${btn("album-more", "Ellipsis", "", "icon", "归档选项")}</div>
        <button class="a-progress" data-act="album-scan" title="查看归档详情">
          <span><strong>${n}</strong> / ${photos.length} 张 <small>${totalSize(photos.filter((p) => p.managed))}</small></span>
          <span class="a-track"><i style="width:${(n * 100) / (photos.length || 1)}%"></i></span>
        </button>
      </section>
      <div class="art"><img src="assets/photocat.png" alt="系着红领巾的小猫举起了相机"></div>
      <button class="a-demo" data-act="album-about">${ico("Info", 13)}归档说明</button>
    </div>`;
	}
	function photo(p, large = false) {
		const local = p.local || (p.managed && (!large || view.offline || p.lost));
		const src =
			local && p.managed
				? pathUrl(p.path)
				: !local && /^https:\/\//i.test(p.url) && !view.offline
					? p.url
					: "";
		return (
			ico("Image", 28) +
			(src
				? `<img class="a-image" src="${esc(src)}" alt="" draggable="false" ${large ? "" : 'loading="lazy"'}>`
				: "")
		);
	}
	function status(list, brief = false) {
		const m = count(list, (p) => !p.managed),
			lost = list.some((p) => p.lost);
		const [cls, glyph, word] = lost
			? ["lost", "CloudOff", "原图失效"]
			: m
				? ["pending", "Clock3", (brief ? "" : m + " 张") + "待归档"]
				: ["done", "CircleCheck", "已归档"];
		return `<span class="a-state ${cls}">${ico(glyph, 14)}${word}</span>`;
	}
	function stack(book, list) {
		const title = esc(label(book)),
			cover = list[0],
			amount = list.length;
		return `<button class="a-book ${amount > 1 ? "multi" : ""}" data-act="album-book:${book.id}" title="${title}" aria-label="${title}，${amount} 张">
      <span class="a-paper"><span class="a-tape"></span><span class="a-frame">${photo(cover)}
        <span class="a-amount">${ico("Images", 15)}${amount} 张</span></span>
        <span class="a-caption"><strong>${title}</strong><span class="a-note">
          <time>${book.date.replaceAll("-", ".")}</time>${status(list)}</span></span>
      </span></button>`;
	}
	function print(p) {
		return `<button class="a-print" data-act="album-photo:${p.key}" title="${esc(label(p.book) + " · " + p.filename)}">
      <span class="a-frame">${photo(p)}${p.i ? "" : '<span class="a-cover">封面</span>'}
        <span class="a-mag">${ico("Maximize2", 19)}</span></span>
      <span class="a-print-info${view.book ? "" : " by-article"}"><span>${esc(view.book ? p.filename : label(p.book))}</span>${status([p], true)}</span>
    </button>`;
	}
	function draw() {
		const current = bookById(view.book),
			wall = view.mode === "wall";
		const groups = books
			.map((b) => ({ b, list: photos.filter((p) => p.book === b && matches(p)) }))
			.filter((g) => g.list.length);
		groups.sort(({ b: a, list: la }, { b: b, list: lb }) => {
			if (view.order === "new") return b.date.localeCompare(a.date);
			if (view.order === "old") return a.date.localeCompare(b.date);
			if (view.order === "name") return label(a).localeCompare(label(b), "zh");
			if (view.order === "count") return lb.length - la.length;
			return a.rank - b.rank;
		});
		visible = groups.flatMap((g) => g.list);
		if (wall && !current && view.order === "recent")
			visible.sort((a, b) => a.i - b.i || a.book.rank - b.book.rank);
		const subject = current ? esc(label(current)) : wall ? "图片墙" : "我的相册";
		$("#album-heading").innerHTML =
			`${current ? icon("album-back", "ArrowLeft", "返回相册", "box") : ""}<h1 title="${subject}"><span>${subject}</span></h1><span id="total">${!current && !wall ? groups.length + " 本 · " : ""}${visible.length} 张</span>`;
		$("#album-order").innerHTML = current
			? btn("album-post:" + current.pid, "NotebookPen", "打开文章", "box")
			: btn(
					"album-sort",
					"ArrowDownWideNarrow",
					"<span>" + orders[view.order] + "</span>" + ico("ChevronDown", 14),
					"box",
					"排序和年份",
				);
		$("#album-switch").innerHTML = current
			? icon("album-info", "Info", "相册详情", "box")
			: `<span class="a-switch" role="group" aria-label="浏览方式">${[
					["books", "BookOpen", "相册"],
					["wall", "LayoutGrid", "图片墙"],
				]
					.map(([m, i, t]) =>
						btn("album-view:" + m, i, t, "", t + "视图", `aria-pressed="${view.mode === m}"`),
					)
					.join("")}</span>`;
		const tags = [];
		if (view.status !== "all") tags.push(["status:all", statuses[view.status][1]]);
		if (view.source) tags.push(["source:" + view.source, sources[view.source][1]]);
		if (view.year) tags.push(["year:", "年份 " + view.year]);
		if (view.offline) tags.push(["offline", "模拟外链故障"]);
		$("#album-options").innerHTML =
			tags.map(([cmd, t]) => btn("album-" + cmd, "", t + ico("X", 14), "a-chip")).join("") +
			(tags.length > 1 ? btn("album-clear", "", "清除筛选", "a-clear") : "");
		const list = $("#album-list");
		list.className = current || wall ? "a-wall" : "a-books";
		list.innerHTML = visible.length
			? current || wall
				? visible.map(print).join("")
				: groups.map((g) => stack(g.b, g.list)).join("")
			: `<div class="a-empty">${ico("SearchX", 38)}<b>${view.status === "pending" && photos.every((p) => p.managed) ? "全部图片都已归档" : "没有符合条件的图片"}</b>${btn("album-clear", "RotateCcw", "清除筛选", "box")}</div>`;
	}
	function inspect(index) {
		at = (index + slide.length) % slide.length;
		const p = slide[at],
			b = p.book,
			title = esc(label(b)),
			backup = !p.local && (p.lost || view.offline);
		const unavailable = (p.local || backup) && !p.managed;
		const src = unavailable
			? "暂无可用备份"
			: backup
				? "正在使用站内备份"
				: p.local
					? "仓库原图"
					: "外链原图";
		const row = (label, text) =>
			`<div class="a-address"><div>${label}${text ? btn("album-copy", "Copy", "", "icon", "复制" + label) : ""}</div><code>${esc(text || "尚未归档")}</code></div>`;
		const arrows = slide.length > 1;
		const enlarged = dialogs.open && dialogs.classList.contains("enlarged") && !unavailable;
		dialogs.className = "a-reader";
		dialogs.setAttribute("aria-label", "图片预览");
		dialogs.innerHTML = `<div class="a-inspect">
      <div class="a-viewer">
        <div class="a-view-tools"><span>${at + 1} / ${slide.length}</span>
          <span>${btn("album-zoom", "Maximize2", "", "icon", "放大图片", 'aria-pressed="false" ' + (unavailable ? "disabled" : ""))}${icon("cancel", "X", "关闭预览", "a-close-mini")}</span>
        </div>
        <div class="a-stage">
        ${arrows ? icon("album-prev", "ChevronLeft", "上一张") : ""}
        ${
					unavailable
						? `<div class="a-missing">${ico("CloudOff", 45)}<b>原图加载失败</b><span>${view.offline ? "关闭故障模拟后可重试" : "请检查原图地址"}</span></div>`
						: `<button class="a-big" data-act="album-zoom" aria-label="切换图片大小" style="--ratio:${p.managed ? p.pixels.replace(" × ", "/") : 1.5}">${photo(p, true)}</button>`
				}
        ${arrows ? icon("album-next", "ChevronRight", "下一张") : ""}
        </div>
        <div class="a-preview-label">${ico(backup ? "CloudOff" : p.local ? "HardDrive" : "Image", 16)}${src}</div>
      </div>
      <div class="a-inspector">
        <div class="a-ins-title">图片信息${icon("cancel", "X", "关闭预览")}</div>
        <div class="a-ins-main">
          <h2>${esc(p.filename)}</h2>
          <div class="a-captionline">${p.i ? "正文插图 " + p.i : "文章封面"}<i></i>${status([p], true)}</div>
          <dl>${[
						["图片来源", sources[p.source][1]],
						["分辨率", p.pixels],
						["文件大小", p.bytes ? size(p.bytes) : "未知"],
					]
						.map(([t, v]) => `<div><dt>${t}</dt><dd>${v}</dd></div>`)
						.join("")}</dl>
          <div class="a-address"><div>引用文章</div>${btn("album-post:" + b.pid, "NotebookPen", "<span>" + title + "</span>" + ico("ArrowUpRight", 16), "a-post-link", "在书桌打开文章")}</div>
          ${p.local ? "" : row("原始地址", p.url)}
          ${row(p.local ? "仓库路径" : "归档路径", p.managed ? p.path : "")}
          ${!p.local && !p.lost ? `<label class="a-fault"><input type="checkbox" data-act="album-offline" ${view.offline ? "checked" : ""}>模拟外链故障</label>` : ""}
          <p class="a-hint" role="status">${p.reason ? esc(p.reason) : p.local ? "此图已在仓库中，归档只登记原路径。" : p.archivedAt ? "归档于 " + new Date(p.archivedAt).toLocaleString("zh-CN") : "尚未归档，当前显示外链原图。"}</p>
          ${p.local ? "" : btn("album-one", p.managed ? "RefreshCw" : "HardDriveDownload", p.managed ? "重新拉取" : "立即归档", p.managed ? "box" : "primary")}
        </div>
      </div>
    </div>`;
		if (enlarged) action("zoom");
		if (!dialogs.open) dialogs.showModal();
		else $(".a-view-tools button:not(:disabled)")?.focus({ preventScroll: true });
	}
	function scan() {
		const pending = photos.filter((p) => !p.indexed),
			failed = photos.filter((p) => p.lost);
		const fetchCount = count(pending, (p) => !p.local);
		modal(
			"扫描归档",
			`<div class="a-report">
      <div class="a-report-head">${ico("Images", 26)}<div><b>${books.length} 篇已发布文章 · ${photos.length} 张图片</b>
        <div>${count(photos, (p) => p.managed)} 张已有副本，${pending.length} 条记录需要同步</div></div></div>
      ${Object.entries(sources)
				.map(([id, [glyph, t]]) => {
					const rows = photos.filter((p) => p.source === id);
					return `<div class="a-tally">${ico(glyph)}${t}<span>${count(rows, (p) => p.managed)} / ${rows.length} 张</span></div>`;
				})
				.join("")}
      ${failed.length ? `<div class="a-notice">${ico("CloudOff", 16)}${failed.length} 张原图不可用，已有备份会保留。</div>` : ""}
      <p class="a-hint">只处理已发布文章的封面和正文。补齐时下载缺少的公开 HTTPS 图片，本地图片只登记位置。检查外链会重新读取全部外链，不会直接覆盖内容有变化的备份。</p>
      <p class="a-hint">归档写入仓库工作区，随对应文章发布时提交。${fetchCount ? "待处理外链 " + fetchCount + " 张。" : ""}</p></div>`,
			btn("album-verify", "RefreshCw", "检查外链并补齐", pending.length ? "box" : "primary") +
				(pending.length ? btn("album-all", "HardDriveDownload", "补齐归档", "primary") : ""),
			"a-scan",
		);
	}
	async function sync(payload) {
		const single = payload.key;
		const msg = single ? "正在核对原图…" : payload.verify ? "正在检查外链并补齐归档…" : "正在补齐归档…";
		modal(
			"图片归档",
			`<div class="a-running" role="status">${ico("RefreshCw", 22)}${msg}<small>关闭此窗口后仍会继续处理。</small></div>`,
		);
		const token = $(".a-running");
		const result = await api("archive", payload);
		const { changes, saved, errors } = result.report;
		load(result.album);
		if (state.view === "album") {
			sidebar();
			draw();
		}
		refreshGit();
		if (!dialogs.open || !token.isConnected)
			return notify("归档任务已完成，请查看相册", errors.length ? "CircleAlert" : "CircleCheck");
		if (changes.length === 1 && single) {
			const change = changes[0];
			return modal(
				"原图内容已变化",
				`<p>已保留当前备份。确认后将为新版图片保存新文件并更新引用。</p><code>${esc(change.url)}</code><p>新文件大小 ${size(change.bytes)}</p>`,
				btn("album-replace:" + change.sha256, "RefreshCw", "确认更新", "primary"),
			);
		}
		if (single && !errors.length) {
			slide = slide.map((p) => byKey(p.key)).filter(Boolean);
			const i = slide.indexOf(byKey(single));
			if (i !== -1) {
				inspect(i);
				$(".a-hint", dialogs).textContent = saved ? "归档已更新。" : "校验通过，图片与备份一致。";
				return;
			}
		}
		const rows = errors.map(({ url, message }) => `<p>${esc(url)}<br>${esc(message)}</p>`).join("");
		const pending = changes
			.map(({ url }) => `<p>${esc(url)}<br>原图内容变化，请打开图片单独拉取并确认。</p>`)
			.join("");
		modal(
			"归档结果",
			`<p>已更新 ${saved} 条记录，${errors.length} 张失败，${changes.length} 张内容有变化。</p>${rows}${pending}`,
			btn("cancel", "Check", "完成", "primary"),
		);
	}
	async function copy(el) {
		const code = el.closest(".a-address").querySelector("code"),
			hint = $(".a-hint", dialogs);
		try {
			await navigator.clipboard.writeText(code.textContent);
			hint.textContent = "已复制到剪贴板";
		} catch {
			window.getSelection().selectAllChildren(code);
			hint.textContent = "已选中地址，按 Ctrl + C 复制";
		}
	}
	async function action(op, v, el) {
		switch (op) {
			case "book":
				previous = { ...view };
				view.book = v;
				view.query = "";
				view.scroll = 0;
				break;
			case "back":
				view = { ...(previous || initial()), offline: view.offline };
				previous = null;
				mount();
				return;
			case "view":
				if (view.mode === v) return;
				view.mode = v;
				break;
			case "status":
				view.status = v;
				if (v === "all") {
					view.source = "";
					view.year = "";
					view.query = "";
				}
				view.book = null;
				previous = null;
				break;
			case "source":
				view.source = view.source === v ? "" : v;
				view.book = null;
				previous = null;
				break;
			case "clear":
				Object.assign(view, { query: "", source: "", status: "all", year: "", offline: false });
				break;
			case "sort":
				return menu(el, [
					"排序方式",
					...Object.entries(orders).map(([k, t]) => ["album-order:" + k, "", t, view.order === k]),
					"发布年份",
					...[
						"",
						...new Set(
							books
								.map((b) => b.date.slice(0, 4))
								.sort()
								.reverse(),
						),
					].map((y) => ["album-year:" + y, "", y ? y + " 年" : "全部年份", view.year === y]),
				]);
			case "year":
				view.year = v;
				break;
			case "order":
				view.order = v;
				break;
			case "info": {
				const b = bookById(view.book),
					list = photos.filter((p) => p.book === b),
					local = list.every((p) => p.local);
				const dir = local
					? [...new Set(list.map((p) => p.path.slice(0, p.path.lastIndexOf("/"))))].join("、")
					: `public/image-backup/${b.year}/${b.id}`;
				return modal(
					"相册详情",
					`<h4>${esc(label(b))}</h4><p>${list.length} 张图片 · ${totalSize(list)} · ${count(list, (p) => p.managed)} 张已归档</p>
          <div class="a-address"><div>相册 ID</div><code>${b.id}</code></div>
          <div class="a-address"><div>${local ? "原图目录" : "归档目录"}</div><code>${esc(dir)}</code></div>
          <p class="a-hint">${local ? "仓库本地图片保留原来的位置。" : "修改文章标题不会改变相册 ID 和归档目录。"}</p>`,
				);
			}
			case "more":
				return menu(el, [
					["album-scan", "RefreshCw", "扫描归档"],
					["album-offline", "CloudOff", "模拟外链故障", view.offline],
					["album-about", "Info", "归档说明"],
				]);
			case "about":
				return modal(
					"图片归档",
					"<p>按文章收录封面和正文插图。标题可改，归档目录使用独立 ID。已在仓库的图片沿用原路径，草稿在确认发布时归档。</p><p>「扫描归档」核对本地文件和索引。「检查外链并补齐」还会在线检查来源，下载缺失的图片，保留已有备份。</p><p>可在大图中或书桌的文章预览中模拟外链故障。方向键切图，Esc 返回。</p>",
				);
			case "photo":
				slide = visible.slice();
				return inspect(slide.indexOf(byKey(v)));
			case "prev":
				return inspect(at - 1);
			case "next":
				return inspect(at + 1);
			case "zoom": {
				const zoom = $(".a-reader").classList.toggle("enlarged"),
					button = $(".a-view-tools button");
				button.title = zoom ? "还原大小" : "放大图片";
				button.setAttribute("aria-pressed", zoom);
				button.setAttribute("aria-label", button.title);
				button.innerHTML = ico(zoom ? "Minimize2" : "Maximize2");
				return;
			}
			case "post":
				if (!post(+v) || post(+v).trash) {
					if (dialogs.open) return modal("文章已移至回收站", "<p>请先在信箱的回收站中恢复此文章。</p>");
					return notify("请先在信箱的回收站中恢复此文章", "Info");
				}
				dialogs.close();
				return go("desk", +v);
			case "copy":
				return copy(el);
			case "offline":
				view.offline = !view.offline;
				draw();
				if (dialogs.open) return inspect(at);
				return notify(view.offline ? "已模拟外链故障，点开图片查看回退效果" : "外链已恢复");
			case "scan":
				load(await api("album"));
				if (state.view === "album") {
					sidebar();
					draw();
					scan();
				}
				return;
			case "all":
				return sync({});
			case "verify":
				return sync({ verify: true });
			case "replace":
			case "one": {
				if (view.offline) {
					$(".a-hint", dialogs).textContent = "关闭故障模拟后可拉取原图。";
					return;
				}
				return sync({ key: slide[at].key, verify: true, replace: op === "replace" ? v : "" });
			}
			default:
				return;
		}
		document.body.classList.remove("mobileOpen");
		view.scroll = 0;
		mount();
	}
	function key(e) {
		if (dialogs.open) {
			if (!dialogs.classList.contains("a-reader")) return false;
			if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
				e.preventDefault();
				inspect(at + (e.key === "ArrowLeft" ? -1 : 1));
				return true;
			}
			if (e.key === "Escape" && dialogs.classList.contains("enlarged")) {
				e.preventDefault();
				action("zoom");
				return true;
			}
			return false;
		}
		if (e.key === "Escape" && pop.hidden && !document.body.classList.contains("mobileOpen")) {
			if (view.query) {
				$("#search").value = "";
				search("");
				return true;
			}
			if (view.book) {
				action("back");
				return true;
			}
		}
		return false;
	}
	function search(value) {
		view.query = value;
		$("#album-scroll").scrollTop = 0;
		draw();
	}
	document.addEventListener(
		"load",
		(e) => {
			if (e.target.matches?.(".a-big img") && e.target.dataset.originalSrc)
				$(".a-preview-label").textContent = "正在使用站内备份";
		},
		true,
	);
	document.addEventListener(
		"error",
		(e) => {
			if (e.target.matches?.(".a-image") && !window.biancoImages.retried(e)) {
				if (e.target.closest(".a-big")) $(".a-preview-label").textContent = "图片加载失败";
				e.target.hidden = true;
			}
		},
		true,
	);
	document.addEventListener("DOMContentLoaded", () => {
		let touch;
		dialogs.addEventListener(
			"touchstart",
			(e) => {
				touch = e.target.closest(".a-stage") && e.touches.length === 1 ? e.touches[0] : null;
			},
			{ passive: true },
		);
		dialogs.addEventListener("touchend", (e) => {
			if (!touch || !dialogs.open || slide.length < 2) return;
			const end = e.changedTouches[0],
				dx = end.clientX - touch.clientX,
				dy = end.clientY - touch.clientY;
			touch = null;
			if (Math.abs(dx) > Math.max(48, Math.abs(dy) * 1.5)) {
				if (e.cancelable) e.preventDefault();
				inspect(at + (dx < 0 ? 1 : -1));
			}
		});
		$("dialog").addEventListener("close", () => {
			dialogs.removeAttribute("aria-label");
		});
	});
	return { mount, action, search, key, load, open };
})();
