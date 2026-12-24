/* Published names as records in zones: digby#22. */

import { describe, expect, it } from "vitest";
import { HOME, box, createWorld, on, overlay, quiet, zone } from "./helpers/house.mjs";

/** A laptop that is in the LAN and in Tailscale, seen under its LAN address. */
const laptop = () => [
	box(1, "laptop", "10.0.10.31"),
	overlay("o-1", { reported: "laptop", ip: "100.64.0.7", hints: ["10.0.10.31"] })
];

const record = (name, view, records) => ({ zone: HOME, name, type: 1, view, ttl: 60, records, source: "machines" });

describe("published names as records", () => {
	it("row 1: a linked device has its LAN address in lan and its Tailscale address in tailnet, one record per name and view", async () => {
		const world = await createWorld();
		const nas = {
			...box(2, "nas", "10.0.10.41"),
			addresses: [
				{ value: "10.0.10.41", network: "n1" },
				{ value: "10.0.10.40", network: "n1" }
			]
		};
		world.devices = [...laptop(), nas];
		const result = await world.sync();
		expect(result.rows.add).toEqual([
			record("laptop.lan.example.com.", "lan", ["10.0.10.31"]),
			record("laptop.lan.example.com.", "tailnet", ["100.64.0.7"]),
			record("nas.lan.example.com.", "lan", ["10.0.10.40", "10.0.10.41"])
		]);
		expect(world.records.machines).toHaveLength(2);

		// nothing to change: zones isn't asked
		const asked = world.checks.length;
		expect(quiet(await world.plan())).toBe(true);
		expect(world.checks).toHaveLength(asked);
	});

	it("row 2: both places on one view share one record with both addresses", async () => {
		const world = await createWorld();
		world.records.policy.views = { lan: "lan", overlay: "lan" };
		world.devices = laptop();
		const result = await world.sync();
		expect(result.rows.add).toEqual([record("laptop.lan.example.com.", "lan", ["10.0.10.31", "100.64.0.7"])]);
	});

	it("row 18: an extra name outside the home domain lands in its own zone, in tailnet only with overlay", async () => {
		const world = await createWorld({ zones: [zone(HOME), zone("example.net.", { lock: "private" })] });
		world.devices = laptop();
		await world.sync();
		const result = await world.sync((house) => {
			on(house, "c-1").aliases = [
				{ name: "quack.example.net", overlay: false, turns: false },
				{ name: "den.example.net", overlay: true, turns: false }
			];
		});
		expect(result.rows.add.map((row) => [row.zone, row.name, row.view, row.records])).toEqual([
			["example.net.", "den.example.net.", "lan", ["10.0.10.31"]],
			["example.net.", "den.example.net.", "tailnet", ["100.64.0.7"]],
			["example.net.", "quack.example.net.", "lan", ["10.0.10.31"]]
		]);
		expect(Object.keys(world.answers())).toContain("laptop.lan.example.com. tailnet");
	});

	it("row 51: a view that doesn't exist or that strangers can get into has no rows, and the ones there go", async () => {
		const { targets } = await import("../src/lib/rows.mjs");
		const world = await createWorld();
		expect(targets({ views: { lan: "nope", overlay: "wide" } }, world.views)).toEqual({
			lan: { code: "view-missing" },
			overlay: { code: "view-outside" }
		});
		world.devices = laptop();
		await world.sync();
		const both = world.answers();
		// `wide` is not the default view and strangers get into it all the same
		for (const [view, code] of [
			["nope", "view-missing"],
			["wide", "view-outside"]
		]) {
			world.records.policy.views.lan = "lan";
			await world.sync();
			expect(world.answers()).toEqual(both);
			world.records.policy.views.lan = view;
			const result = await world.sync();
			expect(world.answers()).toEqual({ "laptop.lan.example.com. tailnet": ["100.64.0.7"] });
			expect(result.rows.gone).toHaveLength(1);
			expect(result.left).toEqual([{ machine: world.record("c-1").id, name: "laptop.lan.example.com.", view, code }]);
		}

		// without the list of views strangers get into, every view is one
		world.records.policy.views.lan = "lan";
		await world.sync();
		expect(world.answers()).toEqual(both);
		delete world.views.outside;
		const none = await world.sync();
		expect(world.answers()).toEqual({});
		expect(none.rows.gone).toHaveLength(2);
		expect(none.rows.add).toEqual([]);
		expect(none.left.map((entry) => entry.code)).toEqual(["view-outside", "view-outside"]);
	});
});
