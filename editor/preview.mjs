import { dev } from "astro";
process.on("disconnect", () => process.exit());
try {
	const server = await dev({ server: { host: "127.0.0.1", port: 4321, open: false } });
	process.send({ port: server.address.port });
} catch (e) {
	process.send({ error: e.message });
	process.exitCode = 1;
	process.disconnect();
}
