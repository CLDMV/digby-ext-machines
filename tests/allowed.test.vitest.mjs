/* What may be written plainly, and what is an intent's: digby#22. */

import { describe, expect, it } from "vitest";

describe("what may be written", () => {
	it("row 49: this package writes the shape, anybody else a note and showing again, and only changes count", async () => {
		const { allowed } = await import("../src/lib/allowed.mjs");
		const machine = {
			typed: null,
			hidden: true,
			aliases: [{ name: "files", overlay: false, turns: false }],
			apart: [],
			note: "",
			devices: [{ driver: "unifi", id: "c-1", mac: "00:00:5e:00:53:01" }],
			name: { held: "nas", since: null, wish: null, extra: [] },
			open: []
		};
		const network = { network: "n1", names: null, purpose: "home" };
		const policy = { key: "policy", zone: null, views: { lan: "lan", overlay: "tailnet" }, keep: { days: 7 } };
		const refused = (use) => ({ code: "use-intent", use });
		const write = (type, fields, current, own, op = "update") => allowed(type, { op, fields }, current, own);

		// this package
		for (const op of ["create", "update", "delete"]) {
			expect(write("machine", { typed: "den", name: machine.name }, machine, true, op)).toEqual({
				fields: { typed: "den", name: machine.name }
			});
		}
		expect(write("machine-network", { purpose: "guest" }, network, true)).toEqual({ fields: { purpose: "guest" } });
		expect(write("machine", { other: 1 }, machine, true)).toEqual(refused(null));
		for (const op of ["create", "update", "delete"]) {
			expect(write("machine-network", { names: true }, network, true, op)).toEqual({ fields: { names: true } });
			expect(write("machine-policy", { zone: "lan.example.com." }, policy, true, op)).toEqual({
				fields: { zone: "lan.example.com." }
			});
		}
		for (const op of ["move", "upsert"]) expect(write("machine", {}, machine, true, op)).toEqual(refused(null));

		// anybody else; an empty or missing writer is anybody else
		for (const own of [false, "", null, undefined]) {
			expect(write("machine", { typed: "den" }, machine, own)).toEqual(refused("rename"));
			expect(write("machine", { note: "upstairs", hidden: false }, machine, own)).toEqual({
				fields: { note: "upstairs", hidden: false }
			});
		}
		expect(write("machine", { hidden: true }, { ...machine, hidden: false }, false)).toEqual(refused("hide"));
		// no value is not hidden, so this shows the device again
		expect(write("machine", { hidden: null }, machine, false)).toEqual({ fields: { hidden: null } });
		expect(write("machine", { aliases: [] }, machine, false)).toEqual(refused("aliases"));
		expect(write("machine", { apart: [{ driver: "unifi", id: "c-2", mac: null }] }, machine, false)).toEqual(refused("same"));
		expect(write("machine", { note: "x", other: 1 }, machine, false).code).toBe("use-intent");
		// what every object has is no listed field
		for (const field of ["constructor", "toString", "valueOf"]) {
			expect(write("machine", { [field]: "x" }, machine, false)).toEqual(refused(null));
		}
		expect(write("machine-network", { names: false }, network, false)).toEqual(refused("names"));
		expect(write("machine-policy", { zone: "lan.example.com." }, policy, false)).toEqual(refused("change"));

		// every other op, also one that changes nothing
		expect(write("machine", machine, machine, false, "delete")).toEqual(refused("remove"));
		for (const op of ["create", "move", "upsert"]) expect(write("machine", machine, machine, false, op).code).toBe("use-intent");
		for (const op of ["create", "delete", "move"]) {
			expect(write("machine-network", network, network, false, op)).toEqual(refused("names"));
			expect(write("machine-policy", policy, policy, false, op)).toEqual(refused("change"));
		}

		// a field sent as it is stored is dropped
		expect(write("machine", { ...machine, note: "upstairs" }, machine, false)).toEqual({ fields: { note: "upstairs" } });
		expect(write("machine", structuredClone(machine), machine, false)).toEqual({ fields: {} });
		expect(write("machine", { typed: null, hidden: false, apart: [], note: "" }, {}, false)).toEqual({ fields: {} });
		expect(write("machine-network", structuredClone(network), network, false)).toEqual({ fields: {} });
		expect(write("machine-policy", structuredClone(policy), policy, false)).toEqual({ fields: {} });
	});
});
