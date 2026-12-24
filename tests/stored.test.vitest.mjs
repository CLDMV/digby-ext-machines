/* What of a record is a person's, two records becoming one, and which networks give names: digby#22. */

import { describe, expect, it } from "vitest";
import { box, createWorld, mac, net, on, overlay } from "./helpers/house.mjs";

const stored = (world) =>
	Object.fromEntries(world.records.networks.map((record) => [record.network, [record.names, record.purpose]]));
const on_ = (n, name) => box(n, name, `10.0.10.${20 + n}`, { addresses: [{ value: `10.0.10.${20 + n}`, network: `n${n}` }] });
const names = (world) =>
	Object.keys(world.answers())
		.map((key) => key.split(".")[0])
		.sort();

describe("networks and people's fields", () => {
	it("row 8: a new network gets its record, and it gives names by the source's word until a person says", async () => {
		const { gives } = await import("../src/lib/stored.mjs");
		expect([
			gives({ names: null, purpose: "home" }),
			gives({ names: null, purpose: "guest" }),
			gives({ names: null, purpose: "other" }),
			gives({ names: null, purpose: null }),
			gives({ names: true, purpose: null }),
			gives({ names: false, purpose: "home" })
		]).toEqual([true, false, false, false, true, false]);

		const world = await createWorld();
		world.devices = ["one", "two", "three", "four", "five"].map((name, i) => on_(i + 1, name));
		await world.sync();
		expect(stored(world)).toEqual({
			n1: [null, "home"],
			n2: [null, "home"],
			n3: [null, "guest"],
			n4: [null, null],
			n5: [null, "other"]
		});
		expect(names(world)).toEqual(["one", "two"]);

		await world.sync((house) => {
			net(house, "n4").names = true;
			net(house, "n1").names = false;
		});
		expect(names(world)).toEqual(["four", "two"]);
		const again = await world.sync();
		expect(again.networks.save).toEqual([]);
		expect(stored(world)).toMatchObject({ n1: [false, "home"], n2: [null, "home"], n4: [true, null] });
		expect(names(world)).toEqual(["four", "two"]);
	});

	it("row 9: a network the source later calls a guest network loses its names unless a person said yes", async () => {
		const world = await createWorld();
		world.devices = [on_(1, "one"), on_(2, "two")];
		await world.sync();
		await world.sync((house) => (net(house, "n2").names = true));
		expect(names(world)).toEqual(["one", "two"]);
		world.list = world.list.map((network) => (["n1", "n2"].includes(network.id) ? { ...network, purpose: "guest" } : network));
		await world.sync();
		expect(names(world)).toEqual(["two"]);
		expect(stored(world)).toMatchObject({ n1: [null, "guest"], n2: [true, "guest"] });
	});

	it("row 44: when the sync joins two stored machines, the person's fields of both are at the one left", async () => {
		const { joined } = await import("../src/lib/stored.mjs");
		const files = { name: "files", overlay: false, turns: false };
		expect(
			joined(
				{ aliases: [files], note: "" },
				{ aliases: [{ name: "FILES", overlay: true }, { name: "x.example.net" }], typed: "den", hidden: true }
			)
		).toEqual({ typed: "den", hidden: true, aliases: [files, { name: "x.example.net" }], apart: [], note: "" });

		const world = await createWorld();
		const other = (hints) => overlay("o-1", { reported: "laptop", ip: "100.64.0.7", hints });
		world.devices = [box(1, "laptop", "10.0.10.31"), other([])];
		await world.sync();
		const gone = { driver: "unifi", id: "gone", mac: mac(9) };
		await world.sync((house) => {
			on(house, "c-1").note = "lan note";
			on(house, "o-1").note = "overlay note";
			on(house, "o-1").apart = [gone];
		});
		const [stays, goes] = [world.record("c-1").id, world.record("o-1").id];
		expect(stays).not.toBe(goes);
		world.devices = [box(1, "laptop", "10.0.10.31"), other(["10.0.10.31"])];
		const result = await world.sync();
		expect(result.machines.remove).toEqual([goes]);
		expect(world.records.machines).toHaveLength(1);
		expect(world.record("o-1")).toMatchObject({ id: stays, note: "lan note\noverlay note", apart: [gone] });
	});
});
