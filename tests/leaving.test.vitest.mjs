/* Which answers a save takes away: digby#22. */

import { describe, expect, it } from "vitest";

const ZONE = "lan.example.com.";
const answer = (name, address, view = "lan") => ({ zone: ZONE, name: `${name}.${ZONE}`, view, address });
const row = (name, records, more = {}) => ({ zone: ZONE, name: `${name}.${ZONE}`, type: 1, view: "lan", records, ...more });

describe("what a save takes away", () => {
	it("row 48: the rows of what goes, one with an old address when its name goes, none when the name stays", async () => {
		const { leaving } = await import("../src/lib/leaving.mjs");
		const rows = [row("nas", ["10.0.10.20"]), row("tv", ["10.0.10.21"])];
		const nas = answer("nas", "10.0.10.20");
		const tv = answer("tv", "10.0.10.21");

		// names off for the network of one device
		expect(leaving({ rows, before: [nas, tv], after: [tv] })).toEqual([nas]);
		// another machine and `kept` don't count
		expect(leaving({ rows, before: [nas, tv], after: [{ ...nas, machine: "other", kept: true }, tv] })).toEqual([]);
		// the address has changed since the last sync, and the name goes: the row with the old one goes too
		const moved = answer("nas", "10.0.10.30");
		expect(leaving({ rows, before: [moved, tv], after: [tv] })).toEqual([nas]);
		// it has changed and the name stays: the sync's business
		expect(leaving({ rows, before: [moved, tv], after: [moved, tv] })).toEqual([]);
		// a stray row isn't given out, so nothing is taken away
		expect(leaving({ rows: [row("nas", ["10.0.10.20"], { stray: true })], before: [nas], after: [] })).toEqual([]);
		// the other view of the same name is its own
		expect(leaving({ rows, before: [nas, tv, answer("nas", "10.0.10.20", "tailnet")], after: [tv] })).toEqual([nas]);
	});
});
