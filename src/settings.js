// @ts-check
// Plugin config (plugins.entries.l402.config) to l402-bridge options.

import { join } from "node:path";

export const PLUGIN_ID = "l402";
export const PROVIDER_ID = "l402";
export const DEFAULT_SELLER = "https://lampo.run/v1";
export const DEFAULT_PORT = 8402;

/** SettingsError is a plugin setting the bridge cannot start with. */
export class SettingsError extends Error {
	/** @param {string} message */
	constructor(message) {
		super(message);
		this.name = "SettingsError";
	}
}

/**
 * pluginConfigOf returns this plugin's config from a full OpenClaw config.
 *
 * @param {any} config
 * @returns {Record<string, unknown>}
 */
export function pluginConfigOf(config) {
	const entry = config?.plugins?.entries?.[PLUGIN_ID]?.config;
	return entry && typeof entry === "object" ? entry : {};
}

/**
 * @param {Record<string, unknown>} cfg
 * @param {string} key
 */
function optionalNumber(cfg, key) {
	const v = cfg[key];
	if (v === undefined || v === null || v === "") {
		return undefined;
	}
	if (typeof v !== "number") {
		throw new SettingsError(`${key} must be a number, got ${JSON.stringify(v)}`);
	}
	return v;
}

/**
 * sellerOf returns the seller's OpenAI base URL and origin. It never throws:
 * a bad URL falls back to the default, and the bridge reports it at start.
 *
 * @param {Record<string, unknown>} cfg
 */
export function sellerOf(cfg) {
	const raw = typeof cfg.seller === "string" && cfg.seller.trim() ? cfg.seller.trim() : DEFAULT_SELLER;
	const base = raw.replace(/\/+$/, "");
	try {
		return { base, origin: new URL(base).origin };
	} catch {
		return { base, origin: "" };
	}
}

/**
 * portOf returns the local port the bridge listens on.
 *
 * @param {Record<string, unknown>} cfg
 */
export function portOf(cfg) {
	const v = cfg.port;
	return typeof v === "number" && Number.isInteger(v) && v > 0 && v <= 65_535 ? v : DEFAULT_PORT;
}

/**
 * walletUrlOf finds the wallet connection string: the plugin's nwcUrl
 * setting (normally a SecretRef that OpenClaw resolves before the plugin
 * sees it), or else the NWC_URL environment variable the bridge command uses.
 *
 * @param {Record<string, unknown>} cfg
 * @param {NodeJS.ProcessEnv} env
 */
export function walletUrlOf(cfg, env) {
	const v = cfg.nwcUrl;
	if (typeof v === "string" && v.trim()) {
		return v.trim();
	}
	if (v && typeof v === "object") {
		throw new SettingsError(
			"OpenClaw could not resolve the nwcUrl secret reference; check that the env var, file or secret store it names holds your wallet connection string",
		);
	}
	if (env.NWC_URL?.trim()) {
		return env.NWC_URL.trim();
	}
	throw new SettingsError(
		'no wallet: set plugins.entries.l402.config.nwcUrl to a secret reference holding your Nostr Wallet Connect string (for example { source: "env", provider: "default", id: "NWC_URL" }), or set NWC_URL for the Gateway',
	);
}

/**
 * bridgeOptions turns the plugin config into l402-bridge start options.
 *
 * @param {Record<string, unknown>} cfg
 * @param {{ env: NodeJS.ProcessEnv, stateDir: string }} host
 */
export function bridgeOptions(cfg, host) {
	const seller = sellerOf(cfg);
	return {
		walletUrl: walletUrlOf(cfg, host.env),
		sellerBase: seller.base,
		maxSatsPerPayment: optionalNumber(cfg, "maxSatsPerPayment"),
		maxSatsPerDay: optionalNumber(cfg, "maxSatsPerDay"),
		port: portOf(cfg),
		host: "127.0.0.1",
		dataDir: typeof cfg.dataDir === "string" && cfg.dataDir.trim() ? cfg.dataDir.trim() : join(host.stateDir, "plugins", PLUGIN_ID),
		receipts: cfg.receipts !== false,
		// OpenClaw shows its own generic text for 402 and 502 answers; with 400
		// the chat shows the bridge's reason (limit reached, no route, ...).
		paymentErrorStatus: 400,
		limitHints: {
			perPayment: (/** @type {number} */ sats) =>
				`To allow it, set plugins.entries.${PLUGIN_ID}.config.maxSatsPerPayment to ${sats} or more, or pick a cheaper model.`,
			perDay: () => `Raise plugins.entries.${PLUGIN_ID}.config.maxSatsPerDay, or wait until tomorrow.`,
		},
	};
}
