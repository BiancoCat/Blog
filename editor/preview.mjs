import { dev } from "astro";
process.on("disconnect", () => process.exit());
try {
	const server = await dev({
		server: { host: "127.0.0.1", port: 4321, open: false },
		// A separate dev server or build can invalidate the preview's prebundled Svelte runtime.
		vite: {
			cacheDir: "node_modules/.vite-bianco-editor",
			// Swup injects these imports at runtime. Bundle them before hydration
			// so the initial page doesn't mix two versions of Vite's shared chunks.
			optimizeDeps: {
				include: [
					"@iconify/svelte",
					"overlayscrollbars",
					"photoswipe",
					"photoswipe/lightbox",
					"@swup/astro/serialise",
					"@swup/astro/idle",
					"@swup/astro/client/Swup",
					"@swup/astro/client/SwupA11yPlugin",
					"@swup/astro/client/SwupPreloadPlugin",
					"@swup/astro/client/SwupScrollPlugin",
					"@swup/astro/client/SwupHeadPlugin",
					"@swup/astro/client/SwupScriptsPlugin",
				],
			},
		},
	});
	process.send({ port: server.address.port });
} catch (e) {
	process.send({ error: e.message });
	process.exitCode = 1;
	process.disconnect();
}
