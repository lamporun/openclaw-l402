// @ts-check
// When the bridge cannot start (no wallet, a bad setting), a stand-in takes
// its port and answers every model request with the reason, so the chat says
// what to fix instead of "connection refused". It never pays anything.

import http from "node:http";

/**
 * startStandIn listens on the loopback port and answers with the problem.
 *
 * @param {{ port: number, problem: string }} options
 * @returns {Promise<{ close: () => Promise<void> }>}
 */
export async function startStandIn({ port, problem }) {
	const message = `L402 plugin: ${problem}`;
	const server = http.createServer((req, res) => {
		req.resume();
		// 400, not 503: OpenClaw shows the message of a 400 in the chat, while
		// for a 503 it shows its own generic text.
		const status = req.url?.startsWith("/l402/status") ? 200 : 400;
		const body = status === 200 ? { ready: false, problem } : { error: { message, type: "l402_not_ready", code: "l402_not_ready" } };
		res.writeHead(status, { "content-type": "application/json", "cache-control": "no-store" });
		res.end(JSON.stringify(body));
	});
	await new Promise((resolve, reject) => {
		server.once("error", reject);
		server.listen(port, "127.0.0.1", () => resolve(undefined));
	});
	return {
		close: () =>
			new Promise((resolve) => {
				server.close(() => resolve(undefined));
				server.closeAllConnections();
			}),
	};
}
