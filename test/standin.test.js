// @ts-check
import assert from "node:assert/strict";
import { test } from "node:test";
import { startStandIn } from "../src/standin.js";

test("the stand-in answers model requests with the problem, as a 400 OpenClaw shows", async () => {
	const port = 20000 + Math.floor(Math.random() * 20000);
	const standIn = await startStandIn({ port, problem: "no wallet" });
	try {
		const res = await fetch(`http://127.0.0.1:${port}/v1/chat/completions`, { method: "POST", body: "{}" });
		assert.equal(res.status, 400);
		assert.deepEqual(await res.json(), { error: { message: "L402 plugin: no wallet", type: "l402_not_ready", code: "l402_not_ready" } });
		const status = await fetch(`http://127.0.0.1:${port}/l402/status`);
		assert.deepEqual(await status.json(), { ready: false, problem: "no wallet" });
	} finally {
		await standIn.close();
	}
});
