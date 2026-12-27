import { isHomePath } from "../../utils/url-utils";

// Swup keeps the navbar and header mounted while it swaps the page content.
function markCurrentPage() {
	const path = location.pathname;
	for (const id of ["nav-menu-panel", "search-panel"]) {
		document.getElementById(id)?.classList.add("float-panel-closed");
	}
	for (const link of document.querySelectorAll<HTMLAnchorElement>(
		".blog-links a",
	)) {
		const active =
			link.pathname === path || (isHomePath(link.pathname) && isHomePath(path));
		if (active) link.setAttribute("aria-current", "page");
		else link.removeAttribute("aria-current");
	}
}

function initLetter(button: HTMLButtonElement) {
	const root = document.documentElement;
	const scene = button.querySelector<SVGSVGElement>("#letter-scene")!;
	const mail = button.querySelector<SVGGElement>("#letter-mail")!;
	const flap = button.querySelector<SVGGElement>("#letter-flap")!;
	const note = button.querySelector<SVGGElement>("#letter-note")!;
	const seal = button.querySelector<SVGGElement>("#letter-heart")!;
	const decor = button.querySelector<SVGGElement>("#letter-decor")!;
	const confetti = button.querySelector<SVGGElement>("#letter-confetti")!;
	// The phone composition puts the stickers above and below the envelope.
	const smallScreen = matchMedia("(max-aspect-ratio: 4/5)");
	const reduced = matchMedia("(prefers-reduced-motion: reduce)");
	let frame = 0;

	function finish() {
		cancelAnimationFrame(frame);
		frame = 0;
		root.classList.remove("opening-letter");
		root.style.removeProperty("--letter-reveal");
		button.style.removeProperty("transform");
		mail.insertBefore(flap, note);
		flap.setAttribute("transform", "translate(0 -268) scale(1 -1)");
		mail.removeAttribute("style");
		note.removeAttribute("style");
		decor.removeAttribute("style");
		confetti.replaceChildren();
		seal.removeAttribute("style");
	}

	function openLetter() {
		if (frame) return finish();
		if (reduced.matches) return;
		const box = button.getBoundingClientRect();
		if (!box.width) return;
		const dx = innerWidth / 2 - box.left - box.width / 2;
		const portrait = smallScreen.matches;
		const dy = innerHeight * (portrait ? 0.52 : 0.5) - box.top - box.height / 2;
		// Measure the illustration itself: the phone header enlarges the SVG.
		const portraitWidth = Math.min(innerWidth * 1.5, innerHeight * 1.08);
		const scale = portrait
			? portraitWidth / scene.getBoundingClientRect().width
			: Math.min(
					innerWidth * (innerWidth < 640 ? 1.39 : 1.02),
					innerHeight * 1.32,
				) / box.width;
		// SVG units in the 1000-wide viewBox. Start below the fold on tall phones.
		const entryOffset = portrait
			? 175 + (480 * innerHeight) / portraitWidth
			: 460;
		root.classList.add("opening-letter");
		const scraps = Array.from({ length: portrait ? 20 : 28 }, (_, i) => {
			const piece = document.createElementNS(
				"http://www.w3.org/2000/svg",
				"rect",
			);
			piece.setAttribute("width", "9");
			piece.setAttribute("height", i % 3 ? "18" : "9");
			piece.setAttribute("rx", i % 3 ? "1" : "5");
			piece.setAttribute(
				"fill",
				["#ea5e53", "#68a9c9", "#ffbe44", "#f78497"][i % 4],
			);
			confetti.append(piece);
			return piece;
		});
		const start = performance.now();
		function draw(now: number) {
			const t = Math.max(0, now - start);
			const progress = (from: number, to: number) =>
				Math.min(1, Math.max(0, (t - from) / (to - from)));
			const ease = (p: number) => p * p * (3 - 2 * p);
			const pop = (p: number) => 1 + 2.5 * (p - 1) ** 3 + 1.5 * (p - 1) ** 2;
			const enter = pop(progress(0, 560));
			const open = ease(progress(450, 990));
			const lift = pop(progress(875, 1580));
			const stickers = pop(progress(685, 1450));
			const settle = 1 - ease(progress(1920, 2740));
			// Shrink before drifting right so the envelope stays inside the screen.
			const horizontal = portrait ? 1 - (1 - settle) ** 2 : settle;
			button.style.transform = `translate(${dx * horizontal}px,${dy * settle}px) scale(${1 + (scale - 1) * settle})`;
			mail.style.transform = `translateY(${62 * open + (1 - enter) * entryOffset}px) rotate(${9 * (1 - enter) - 5}deg) scale(${0.76 + 0.24 * enter})`;
			if (open < 0.5 && flap.nextElementSibling !== seal)
				mail.insertBefore(flap, seal);
			if (open >= 0.5 && flap.nextElementSibling !== note)
				mail.insertBefore(flap, note);
			flap.setAttribute(
				"transform",
				`translate(0 -134) scale(1 ${Math.cos(Math.PI * open)}) translate(0 134)`,
			);
			note.style.transform = `translateY(${-176 * lift}px) rotate(${5 * lift}deg)`;
			seal.style.transform = `translateY(14px) rotate(-14deg) scale(${1 - ease(progress(380, 620)) + pop(progress(1060, 1460))})`;
			if (portrait) {
				// Let the stickers pop into place around the note, clear of the text.
				decor.style.opacity = String(ease(progress(720, 980)));
				decor.style.transform = `scale(${0.87 + stickers * 0.13})`;
				decor.style.setProperty("--spread", String(settle));
			} else {
				decor.style.transform = `scale(${stickers}) rotate(${(stickers - 1) * 30}deg)`;
			}
			const burst = 1 - (1 - progress(620, 2160)) ** 3;
			scraps.forEach((piece, i) => {
				const r = (320 + ((i * 31) % 245)) * burst;
				const x = r * Math.cos(i * 2.4) * (portrait ? 0.66 : 1.08);
				const y =
					r * Math.sin(i * 2.4) * (portrait ? 1.06 : 0.78) +
					100 * progress(780, 2300) -
					64;
				piece.setAttribute(
					"transform",
					`translate(${x} ${y}) rotate(${i * 43 + t * 0.24}) scale(${burst * settle})`,
				);
			});
			root.style.setProperty(
				"--letter-reveal",
				String(ease(progress(portrait ? 2210 : 1930, 2650))),
			);
			if (t >= 2740) finish();
			else frame = requestAnimationFrame(draw);
		}
		draw(start);
	}

	button.addEventListener("click", openLetter);
	window.addEventListener("resize", () => {
		if (frame) finish();
	});
	window.addEventListener("keydown", () => {
		if (frame) finish();
	});
	window.addEventListener("pointerdown", (event) => {
		if (frame && !button.contains(event.target as Node)) finish();
	});
	window.addEventListener(
		"scroll",
		() => {
			if (frame) finish();
		},
		{ passive: true },
	);
	if (
		button.dataset.autoplay === "true" &&
		!location.hash &&
		window === window.top &&
		!reduced.matches
	) {
		try {
			if (!sessionStorage.getItem("bianco-letter-opened")) {
				sessionStorage.setItem("bianco-letter-opened", "1");
				openLetter();
			}
		} catch {
			// Storage may be disabled. Keep the static header and manual replay.
		}
	}
}

const button = document.querySelector<HTMLButtonElement>("#letter-art");
if (button) {
	initLetter(button);
	markCurrentPage();
	document.addEventListener("swup:page:view", markCurrentPage);
}
