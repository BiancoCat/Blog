import { lookup } from "node:dns/promises";
import { get } from "node:https";
import { isIP, BlockList } from "node:net";
import { check } from "./library.mjs";

export const maxBytes = 24 * 1024 * 1024;

// Resolve once per hop, then use exactly that address for the TLS connection.
// Never send the configured Picsur upload key, cookies or referrer to a source.
const reserved = new BlockList();
for (const [net, bits] of [
	["0.0.0.0", 8],
	["10.0.0.0", 8],
	["100.64.0.0", 10],
	["127.0.0.0", 8],
	["169.254.0.0", 16],
	["172.16.0.0", 12],
	["192.0.0.0", 24],
	["192.0.2.0", 24],
	["192.88.99.0", 24],
	["192.168.0.0", 16],
	["198.18.0.0", 15],
	["198.51.100.0", 24],
	["203.0.113.0", 24],
	["224.0.0.0", 3],
])
	reserved.addSubnet(net, bits);
const v6 = new BlockList();
v6.addSubnet("2000::", 3, "ipv6");
for (const [net, bits] of [
	["2001::", 23],
	["2001:db8::", 32],
	["2002::", 16],
	["3fff::", 20],
]) {
	reserved.addSubnet(net, bits, "ipv6");
}
export function publicIP(ip) {
	if (isIP(ip) === 4) return !reserved.check(ip);
	return isIP(ip) === 6 && v6.check(ip, "ipv6") && !reserved.check(ip, "ipv6");
}

export async function download(source) {
	const signal = AbortSignal.timeout(18000);
	let url = new URL(source);
	for (let hop = 0; hop <= 3; hop++) {
		check(url.protocol === "https:" && !url.username && !url.password && !url.port, "仅归档公开 HTTPS 图片");
		const host = url.hostname.replace(/^\[|\]$/g, "");
		const addresses = await lookup(host, { all: true, order: "ipv4first" });
		check(addresses.length && addresses.every((a) => publicIP(a.address)), "不允许访问非公网图片地址");
		const { address, family } = addresses.find((a) => a.family === 4) || addresses[0];
		const response = await new Promise((resolve, reject) => {
			get(
				url,
				{
					signal,
					agent: false,
					family,
					autoSelectFamily: false,
					lookup: (_name, _options, cb) => cb(null, address, family),
					headers: { Accept: "image/webp,image/avif,image/png,image/jpeg,image/gif,image/*;q=0.8" },
				},
				resolve,
			).once("error", reject);
		});
		try {
			const status = response.statusCode;
			if ([301, 302, 303, 307, 308].includes(status) && response.headers.location) {
				url = new URL(response.headers.location, url);
				continue;
			}
			check(status === 200, "HTTP " + status);
			check(
				/^(image\/|application\/octet-stream)/i.test(response.headers["content-type"] || ""),
				"来源未返回图片",
			);
			check(!(Number(response.headers["content-length"]) > maxBytes), "图片超过 24 MB");
			let size = 0;
			const parts = [];
			for await (const part of response) {
				size += part.length;
				check(size <= maxBytes, "图片超过 24 MB");
				parts.push(part);
			}
			return Buffer.concat(parts);
		} finally {
			response.destroy();
		}
	}
	throw Error("图片重定向次数过多");
}
