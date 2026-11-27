// @ts-check
import assert from "node:assert/strict";
import { test } from "node:test";
import { bridgeOptions, pluginConfigOf, portOf, sellerOf, SettingsError, walletUrlOf } from "../src/settings.js";

const WALLET = `nostr+walletconnect://${"a".repeat(64)}?relay=wss://relay.example&secret=${"b".repeat(64)}`;

test("defaults: Lampo, port 8402, data under the OpenClaw state directory", () => {
	const o = bridgeOptions({ nwcUrl: WALLET }, { env: {}, stateDir: "/state" });
	assert.equal(o.walletUrl, WALLET);
	assert.equal(o.sellerBase, "https://lampo.run/v1");
	assert.equal(o.port, 8402);
	assert.equal(o.host, "127.0.0.1");
	assert.equal(o.dataDir, "/state/plugins/l402");
	assert.equal(o.receipts, true);
	assert.equal(o.maxSatsPerPayment, undefined, "the bridge fills in its own defaults");
	assert.equal(o.paymentErrorStatus, 400);
	assert.match(o.limitHints.perPayment(1000), /plugins\.entries\.l402\.config\.maxSatsPerPayment to 1000/);
	assert.match(o.limitHints.perDay(), /maxSatsPerDay/);
});

test("the plugin's settings are passed through", () => {
	const o = bridgeOptions(
		{ nwcUrl: WALLET, seller: "https://seller.example/v1/", maxSatsPerPayment: 3000, maxSatsPerDay: 9000, port: 9402, dataDir: "/data", receipts: false },
		{ env: {}, stateDir: "/state" },
	);
	assert.deepEqual(
		{ ...o, limitHints: undefined },
		{
			walletUrl: WALLET,
			sellerBase: "https://seller.example/v1",
			maxSatsPerPayment: 3000,
			maxSatsPerDay: 9000,
			port: 9402,
			host: "127.0.0.1",
			dataDir: "/data",
			receipts: false,
			paymentErrorStatus: 400,
			limitHints: undefined,
		},
	);
	assert.throws(() => bridgeOptions({ nwcUrl: WALLET, maxSatsPerDay: "lots" }, { env: {}, stateDir: "/s" }), SettingsError);
});

test("the wallet comes from the resolved secret, else NWC_URL, else a clear error", () => {
	assert.equal(walletUrlOf({ nwcUrl: ` ${WALLET} ` }, { NWC_URL: "other" }), WALLET);
	assert.equal(walletUrlOf({}, { NWC_URL: WALLET }), WALLET);
	assert.throws(() => walletUrlOf({}, {}), /no wallet: set plugins\.entries\.l402\.config\.nwcUrl/);
	// A SecretRef OpenClaw could not resolve arrives as the object itself.
	assert.throws(() => walletUrlOf({ nwcUrl: { source: "env", provider: "default", id: "NWC_URL" } }, { NWC_URL: WALLET }), /could not resolve/);
});

test("small helpers", () => {
	assert.deepEqual(pluginConfigOf({ plugins: { entries: { l402: { config: { port: 1 } } } } }), { port: 1 });
	assert.deepEqual(pluginConfigOf({}), {});
	assert.equal(portOf({ port: 0 }), 8402);
	assert.equal(portOf({ port: 70000 }), 8402);
	assert.deepEqual(sellerOf({ seller: "not a url" }), { base: "not a url", origin: "" });
});
