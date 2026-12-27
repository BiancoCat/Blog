let slashLength = 1,
	codeRange;
Object.assign(fmt, {
	Heading1: ["# ", "", "标题"],
	Heading3: ["### ", "", "小标题"],
	ListTodo: ["- [ ] ", "", "任务"],
	Sigma: ["$$\n", "\n$$", "a^2+b^2=c^2"],
	Lightbulb: [":::tip\n", "\n:::", "提示内容"],
	CircleAlert: ["> [!WARNING]\n> ", "", "警告内容"],
	GitBranch: ['::github{repo="', '"}', "BiancoCat/Blog"],
});
const choices = {
	Heading1: "一级标题",
	Heading2: "二级标题",
	Heading3: "三级标题",
	List: "无序列表",
	ListTodo: "任务列表",
	SquareCode: "代码块",
	Image: "图片",
	Quote: "引用",
	Table: "表格",
	Minus: "分隔线",
	Sigma: "数学公式 math",
	Lightbulb: "提示框 tip",
	CircleAlert: "警告框 warning",
	GitBranch: "GitHub 仓库卡片",
};
function slashMenu(t) {
	const text = post().body.slice(0, range[0]),
		query = /(?:^|\n)\/([\p{L}\d]*)$/u.exec(text);
	if (!query || [...text.matchAll(/^ {0,3}(?:\x60{3,}|~{3,})/gm)].length % 2) return;
	const items = Object.entries(choices).filter(([k, v]) =>
		(k + v).toLowerCase().includes(query[1].toLowerCase()),
	);
	if (!items.length) return;
	slashLength = query[1].length + 1;
	const r = t.getBoundingClientRect();
	menu(
		t,
		["插入内容", ...items.map(([k, v]) => ["slash:" + k, k, v])],
		[r.left, Math.max(80, Math.min(r.bottom + 5, innerHeight - 350))],
	);
}
function codeOptions(button) {
	const block = button.closest(".block"),
		body = post().body;
	const index = $$(".codebox", $("#writer")).indexOf(button.closest(".codebox"));
	const fences = [...body.matchAll(/^ {0,3}(\x60{3,}|~{3,})([^\n]*)/gm)];
	const m = block ? fences.find((x) => x.index === +block.dataset.start) : fences[index * 2];
	if (!m) return notify("请直接在源码中修改该代码块", "Info");
	const start = m.index + m[0].length - m[2].length;
	codeRange = [start, start + m[2].length];
	const lang = m[2].trim().split(/\s+/)[0],
		params = m[2].trim().slice(lang.length).trim();
	const langs = [
		"bash",
		"sh",
		"shellsession",
		"powershell",
		"routeros",
		"ts",
		"js",
		"python",
		"html",
		"json",
		"yaml",
		"css",
		"go",
		"java",
		"sql",
		"markdown",
		"text",
	];
	modal(
		"代码块设置",
		'<label>语言<input id="lang" list="langs" value="' +
			esc(lang) +
			'"></label><datalist id="langs">' +
			langs.map((x) => "<option>" + x + "</option>").join("") +
			'</datalist><label>Expressive Code 参数<input id="params" placeholder="title=&quot;config.ts&quot; {2-4}" value="' +
			esc(params) +
			'"></label><p>可设置文件名、高亮行和折叠区域。实际样式可在博客预览中查看。</p>',
		btn("codeSave", null, "应用", "primary"),
	);
}
function findPanel() {
	modal(
		"查找与替换",
		'<label>查找<input id="needle"></label><label>替换为<input id="replacement"></label><small>在整篇 Markdown 源码中按原文匹配，包括代码块。</small>',
		btn("findNext", null, "定位", "box") + btn("replaceAll", null, "全部替换", "primary"),
	);
	$("#needle").focus();
}
function findOrReplace(all) {
	const q = $("#needle").value,
		r = $("#replacement").value,
		s = post().body;
	if (!q || !s.includes(q)) {
		$("#needle").setCustomValidity("未找到内容");
		$("#needle").reportValidity();
		return;
	}
	dialogs.close();
	if (all) {
		const n = s.split(q).length - 1;
		if (confirm("确定替换 " + n + " 处内容吗？"))
			insert(
				s.replaceAll(q, () => r),
				0,
				s.length,
			);
	} else {
		let a = s.indexOf(q, range[1]);
		if (a < 0) a = s.indexOf(q);
		if (state.mode === "live") onAction("setmode:source");
		onAction("jump:" + a);
		active().setSelectionRange(a, a + q.length);
	}
}
function tableTools() {
	for (const table of $$(".block table")) {
		const bar = document.createElement("div");
		bar.className = "linebuttons tabletools";
		for (const name of ["加行", "加列", "删行", "删列", "对齐"]) {
			const el = document.createElement("button");
			el.textContent = name;
			el.onclick = (e) => {
				e.stopPropagation();
				const block = table.closest(".block"),
					p = post(),
					a = +block.dataset.start,
					b = +block.dataset.end;
				const raw = p.body.slice(a, b);
				if (/\\\||\x60[^\n]*\|/.test(raw)) return notify("复杂表格请在源码中编辑", "Info");
				const rows = raw.split("\n").map((l) =>
					l
						.trim()
						.replace(/^\||\|$/g, "")
						.split("|")
						.map((x) => x.trim()),
				);
				const n = rows[0].length;
				if (rows.some((r) => r.length !== n)) return notify("请在源码中补齐单元格", "Info");
				if (name === "加行") rows.push(Array(n).fill("内容"));
				if (name === "加列") rows.forEach((r, i) => r.push(i === 1 ? "---" : i ? "内容" : "标题"));
				if (name === "删行" && rows.length > 2) rows.pop();
				if (name === "删列" && n > 1) rows.forEach((r) => r.pop());
				if (name === "对齐") {
					const index = Number(prompt("选择列号，循环切换居中、右对齐、左对齐", "1")) - 1;
					if (!Number.isInteger(index) || index < 0 || index >= n) return;
					rows[1][index] = { ":---:": "---:", "---:": ":---" }[rows[1][index]] || ":---:";
				}
				insert(rows.map((r) => "| " + r.join(" | ") + " |").join("\n"), a, b);
			};
			bar.append(el);
		}
		table.after(bar);
	}
}
