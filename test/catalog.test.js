// @ts-check
import assert from "node:assert/strict";
import http from "node:http";
import { test } from "node:test";
import { gzipSync } from "node:zlib";
import { fetchRateFile, modelsFromRateFile } from "../src/catalog.js";

const RATE_FILE = {
	version: 1,
	models: {
		"deepseek-ai/DeepSeek-V4-Flash-0731": {
			name: "DeepSeek V4 Flash",
			inputUsdPerMtok: 0.156,
			outputUsdPerMtok: 0.312,
			cachedInputUsdPerMtok: 0.0336,
			contextTokens: 1048576,
			input: ["text"],
			reasoning: true,
			maxTokens: 32768,
		},
		"zai-org/GLM-5.3-Flash": { input: ["text", "image", "video"] },
		"bad id with spaces": { name: "x" },
	},
};

test("a rate file becomes OpenClaw model entries with prices", () => {
	const models = modelsFromRateFile(RATE_FILE);
	assert.equal(models.length, 2);
	assert.deepEqual(models[0], {
		id: "deepseek-ai/DeepSeek-V4-Flash-0731",
		name: "DeepSeek V4 Flash (sats)",
		api: "openai-completions",
		reasoning: true,
		input: ["text"],
		cost: { input: 0.156, output: 0.312, cacheRead: 0.0336, cacheWrite: 0 },
		contextWindow: 1048576,
		maxTokens: 32768,
	});
	// Missing fields get safe defaults; unknown input kinds are dropped.
	assert.deepEqual(models[1].input, ["text", "image"]);
	assert.equal(models[1].name, "zai-org/GLM-5.3-Flash (sats)");
	assert.equal(models[1].reasoning, false);
	assert.equal(models[1].contextWindow, 128000);
	assert.equal(models[1].maxTokens, 8192);
	assert.deepEqual(models[1].cost, { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 });
});

test("unusable files give no models", () => {
	for (const body of [null, {}, { version: 2, models: {} }, { version: 1, models: [] }, "text"]) {
		assert.deepEqual(modelsFromRateFile(body), []);
	}
});

test("the rate file is fetched without following redirects", async () => {
	const server = http.createServer((req, res) => {
		if (req.url === "/pi402.json") {
			res.writeHead(200, { "content-type": "application/json" });
			res.end(JSON.stringify(RATE_FILE));
		} else {
			res.writeHead(302, { location: "/pi402.json" });
			res.end();
		}
	});
	await new Promise((resolve) => server.listen(0, "127.0.0.1", () => resolve(undefined)));
	const address = /** @type {import("node:net").AddressInfo} */ (server.address());
	try {
		const origin = `http://127.0.0.1:${address.port}`;
		assert.deepEqual(await fetchRateFile(origin), RATE_FILE);
		assert.equal(await fetchRateFile(`${origin}/elsewhere`), null);
		assert.equal(await fetchRateFile("http://127.0.0.1:1"), null);
	} finally {
		server.close();
	}
});

test("an oversized rate file is cut off, not buffered", async () => {
	let written = 0;
	let closed = false;
	const bomb = gzipSync(Buffer.alloc(16 * 1024 * 1024, 0x20));
	const server = http.createServer((req, res) => {
		res.on("error", () => {});
		if (req.url === "/gzip/pi402.json") {
			res.writeHead(200, { "content-encoding": "gzip", "content-length": String(bomb.length) });
			res.end(bomb);
			return;
		}
		if (req.url === "/slow/pi402.json") {
			res.writeHead(200);
			const timer = setInterval(() => res.write(" "), 20);
			res.on("close", () => clearInterval(timer));
			return;
		}
		res.writeHead(200, { "content-type": "application/json" });
		res.on("close", () => (closed = true));
		const chunk = Buffer.alloc(16 * 1024, 0x20);
		const pump = () => {
			while (!closed && written < 256 * 1024 * 1024 && res.write(chunk)) written += chunk.length;
			if (!closed && written < 256 * 1024 * 1024) res.once("drain", pump);
		};
		pump();
	});
	await new Promise((resolve) => server.listen(0, "127.0.0.1", () => resolve(undefined)));
	const address = /** @type {import("node:net").AddressInfo} */ (server.address());
	const origin = `http://127.0.0.1:${address.port}`;
	try {
		assert.equal(await fetchRateFile(origin), null);
		await new Promise((resolve) => setTimeout(resolve, 100));
		assert.ok(closed, "the endless body was cancelled");
		assert.ok(written < 32 * 1024 * 1024, `the seller got to send ${written} bytes`);
		assert.equal(await fetchRateFile(`${origin}/gzip`), null, "a compressed bomb is limited by its decompressed size");
		assert.equal(await fetchRateFile(`${origin}/slow`, fetch, 300), null, "a trickling body hits the deadline");
	} finally {
		server.closeAllConnections();
		server.close();
	}
});
