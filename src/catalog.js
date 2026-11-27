// @ts-check
// The models the plugin offers in OpenClaw, read from the seller's rate file
// (<origin>/pi402.json, the same file pi-402 reads). The file is free to
// fetch, so listing models never spends sats.

import { readBounded } from "l402-bridge";

const MAX_BYTES = 256 * 1024;
const WIRE_ID = /^[A-Za-z0-9][A-Za-z0-9._:/-]{0,199}$/;
const INPUTS = new Set(["text", "image"]);

/**
 * @param {unknown} v
 * @param {number} fallback
 * @param {number} [max]
 */
function count(v, fallback, max = 1e9) {
	return typeof v === "number" && Number.isInteger(v) && v > 0 && v <= max ? v : fallback;
}

/** @param {unknown} v */
function usd(v) {
	return typeof v === "number" && Number.isFinite(v) && v >= 0 && v < 1e4 ? v : 0;
}

/**
 * modelsFromRateFile turns a pi402.json body into OpenClaw model entries, or
 * returns an empty list when the file is not usable.
 *
 * @param {unknown} body
 */
export function modelsFromRateFile(body) {
	const file = /** @type {{ version?: unknown, models?: unknown } | null} */ (body);
	if (!file || typeof file !== "object" || file.version !== 1) {
		return [];
	}
	const entries = file.models;
	if (!entries || typeof entries !== "object" || Array.isArray(entries)) {
		return [];
	}
	const models = [];
	for (const [id, raw] of Object.entries(entries)) {
		if (!WIRE_ID.test(id) || !raw || typeof raw !== "object") {
			continue;
		}
		const e = /** @type {Record<string, unknown>} */ (raw);
		const input = Array.isArray(e.input) ? e.input.filter((x) => typeof x === "string" && INPUTS.has(x)) : [];
		const contextWindow = count(e.contextTokens, 128_000, 10_000_000);
		const name = typeof e.name === "string" && e.name.trim() ? e.name.trim().slice(0, 80) : id;
		models.push({
			id,
			name: `${name} (sats)`,
			api: /** @type {const} */ ("openai-completions"),
			reasoning: e.reasoning === true,
			input: input.length ? input : ["text"],
			// Prices in USD per million tokens, as the seller publishes them,
			// so OpenClaw's usage view shows what a turn costs.
			cost: {
				input: usd(e.inputUsdPerMtok),
				output: usd(e.outputUsdPerMtok),
				cacheRead: usd(e.cachedInputUsdPerMtok),
				cacheWrite: 0,
			},
			contextWindow,
			maxTokens: Math.min(count(e.maxTokens, 8_192, 1_000_000), contextWindow),
		});
	}
	return models;
}

/**
 * fetchRateFile reads the seller's pi402.json without credentials, bounded
 * in time and size. It resolves to null on any failure.
 *
 * @param {string} sellerOrigin
 * @param {typeof fetch} [fetchFn]
 * @param {number} [timeoutMs]
 */
export async function fetchRateFile(sellerOrigin, fetchFn = fetch, timeoutMs = 10_000) {
	try {
		const res = await fetchFn(`${sellerOrigin}/pi402.json`, {
			signal: AbortSignal.timeout(timeoutMs),
			headers: { accept: "application/json" },
			redirect: "error",
		});
		if (!res.ok) {
			return null;
		}
		// Bounded read: the plugin runs inside the Gateway, so a seller must
		// not be able to make it buffer an unbounded body.
		const text = await readBounded(res, MAX_BYTES);
		return text === null ? null : JSON.parse(text);
	} catch {
		return null;
	}
}
