// @ts-check
// OpenClaw plugin: models paid in sats over L402. It runs l402-bridge inside
// the Gateway and registers its models as the "l402" provider, so there is no
// separate process to start and no provider block to write by hand. All the
// payment logic (limits, never paying twice, receipts) stays in l402-bridge.

import { CUSTOM_LOCAL_AUTH_MARKER } from "openclaw/plugin-sdk/provider-auth";
import { definePluginEntry } from "openclaw/plugin-sdk/plugin-entry";
import { ConfigError, startBridge } from "l402-bridge";
import { fetchRateFile, modelsFromRateFile } from "./src/catalog.js";
import { bridgeOptions, PLUGIN_ID, PROVIDER_ID, pluginConfigOf, portOf, sellerOf, SettingsError } from "./src/settings.js";
import { startStandIn } from "./src/standin.js";

/** @param {unknown} err */
const reason = (err) => (err instanceof Error ? err.message : String(err));

export default definePluginEntry({
	id: PLUGIN_ID,
	name: "L402 (pay in sats)",
	description: "Models paid per bundle in sats over Lightning (L402), from your Nostr Wallet Connect wallet, within your limits.",
	register(api) {
		api.registerProvider({
			id: PROVIDER_ID,
			label: "L402 (sats)",
			docsPath: "https://github.com/lamporun/openclaw-l402",
			envVars: ["NWC_URL"],
			// The bridge pays the seller; OpenClaw needs no API key.
			auth: [],
			resolveSyntheticAuth: () => ({
				apiKey: CUSTOM_LOCAL_AUTH_MARKER,
				source: "l402 plugin (the local bridge pays; no API key)",
				mode: "api-key",
			}),
			catalog: {
				order: "simple",
				run: async (ctx) => {
					const cfg = { ...api.pluginConfig, ...pluginConfigOf(ctx.config) };
					const seller = sellerOf(cfg);
					if (!seller.origin) {
						return null;
					}
					const models = modelsFromRateFile(await fetchRateFile(seller.origin));
					if (!models.length) {
						api.logger.warn(`l402: no models listed at ${seller.origin}/pi402.json`);
						return null;
					}
					return {
						provider: {
							baseUrl: `http://127.0.0.1:${portOf(cfg)}/v1`,
							apiKey: CUSTOM_LOCAL_AUTH_MARKER,
							api: "openai-completions",
							models,
						},
					};
				},
			},
		});

		/** @type {{ close: () => Promise<void> } | null} */
		let running = null;
		api.registerService({
			id: "l402-bridge",
			reload: { configPrefixes: [`plugins.entries.${PLUGIN_ID}.config`] },
			async start(ctx) {
				const cfg = { ...api.pluginConfig, ...pluginConfigOf(ctx.config) };
				const port = portOf(cfg);
				try {
					const bridge = await startBridge({
						...bridgeOptions(cfg, { env: process.env, stateDir: ctx.stateDir }),
						log: (line) => ctx.logger.info(`l402: ${line.trim()}`),
						chatter: (line) => ctx.logger.debug?.(`l402: ${line.trim()}`),
					});
					running = bridge;
					ctx.serviceHealth?.clearFailure();
					ctx.logger.info(
						`l402: bridge ready on ${bridge.url} for ${bridge.sellerBase}, wallet ${bridge.walletLabel}, ` +
							`limits ${bridge.maxSatsPerPayment} sats per payment and ${bridge.maxSatsPerDay} per day`,
					);
				} catch (err) {
					const problem =
						err instanceof SettingsError || err instanceof ConfigError
							? reason(err)
							: /cannot listen/.test(reason(err))
								? `port ${port} is busy; stop the other program using it (is the l402-bridge command still running?) or set plugins.entries.${PLUGIN_ID}.config.port`
								: reason(err);
					ctx.logger.error(`l402: the bridge did not start: ${problem}`);
					ctx.serviceHealth?.reportFailure(new Error(problem));
					try {
						running = await startStandIn({ port, problem });
					} catch {
						// The port is taken by something else; nothing more to do.
					}
				}
			},
			async stop() {
				const r = running;
				running = null;
				await r?.close();
			},
		});
	},
});
