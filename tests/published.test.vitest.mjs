import { describe, expect, it } from "vitest";
import { codes } from "../src/lib/claim.mjs";
import {
	NOW,
	codesOf,
	edit,
	held,
	hide,
	lan,
	mac,
	of,
	overlay,
	round,
	rows,
	type,
	view
} from "./helpers/machines-fixtures.mjs";

const IP = "10.0.10.31";
const device = (extra = {}) => lan("c-1", { mac: mac(1), reported: "nas", ip: IP, ...extra });
const ROW = { name: "nas", place: "lan", address: IP };
const named = () => round([device()]).machines;

describe("which rows are answered", () => {
	it("row 24: a network without names and a guest: no row, and the name stays reserved", () => {
		const machines = named();
		for (const [extra, code] of [
			[{ network: "n3" }, "network-off"],
			[{ guest: true }, "guest"]
		]) {
			const result = view(machines, "c-1", [device(extra)], { before: [ROW] });
			expect(result.rows).toEqual([]);
			expect(codesOf(result.why)).toEqual([code]);
			const newcomer = lan("c-2", { mac: mac(2), reported: "nas" });
			expect(held(round([device(extra), newcomer], machines).machines, "c-2")).toBe("nas-2");
		}
	});

	it("row 25: the network can't be told: what is there stays, nothing is new", () => {
		const machines = named();
		const unknown = [
			[device(), { known: false }],
			[{ ...device(), addresses: [{ value: IP }] }, { known: true, names: { n1: true } }],
			[device({ network: "n9" }), { known: true, names: { n1: true } }]
		];
		for (const [row, networks] of unknown) {
			const stays = view(machines, "c-1", [row], { networks, before: [ROW] });
			expect(stays.rows).toEqual([ROW]);
			const other = view(machines, "c-1", [row], { networks, before: [{ ...ROW, address: "10.0.10.99" }] });
			expect(other.rows).toEqual([]);
			expect(codesOf(other.why)).toEqual(["network-unknown"]);
			expect(rows(machines, "c-1", [row], { networks })).toEqual([]);
		}
	});

	it("row 26: an address in no known network loses its row", () => {
		const result = view(named(), "c-1", [device({ network: null })], { before: [ROW] });
		expect(result.rows).toEqual([]);
		expect(codesOf(result.why)).toEqual(["network-none"]);
	});

	it("row 27: an address another device has now goes at once", () => {
		const machines = named();
		const away = device({ missing: { since: NOW, days: 1 } });
		const taken = { [IP]: { driver: "unifi", id: "c-7" } };
		const result = view(machines, "c-1", [away], { taken, before: [ROW] });
		expect(result.rows).toEqual([]);
		expect(codesOf(result.why)).toEqual(["address-moved"]);
		expect(rows(machines, "c-1", [away], { taken: { [IP]: { driver: "unifi", id: "c-1" } } })).toEqual([ROW]);
	});

	it("row 28: a missing device keeps its rows for the days, and its name for good", () => {
		const machines = named();
		const away = (days) => device({ missing: { since: NOW, days } });
		expect(rows(machines, "c-1", [away(7)])).toEqual([ROW]);
		const gone = view(machines, "c-1", [away(8)]);
		expect(gone.rows).toEqual([]);
		expect(codesOf(gone.why)).toEqual(["gone"]);
		const newcomer = lan("c-2", { mac: mac(2), reported: "nas" });
		const meanwhile = round([away(8), newcomer], machines);
		expect(held(meanwhile.machines, "c-2")).toBe("nas-2");
		const back = round([device(), newcomer], meanwhile.machines);
		expect(held(back.machines, "c-1")).toBe("nas");
	});

	it("row 29: aliases come and go with the name", () => {
		const aliased = edit(named(), "c-1", (machine) => (machine.aliases = ["files", "quack.example.net"]));
		const { machines } = round([device()], aliased);
		expect(rows(machines, "c-1", [device()]).map((row) => row.name)).toEqual(["files", "nas", "quack.example.net"]);
		expect(rows(hide(machines, "c-1"), "c-1", [device()])).toEqual([]);
		const waiting = edit(machines, "c-1", (machine) => machine.same.open.push({ driver: "unifi", id: "x", mac: mac(9), because: "hidden" }));
		expect(rows(waiting, "c-1", [device()])).toEqual([]);
		const nameless = edit(machines, "c-1", (machine) => (machine.name.held = null));
		expect(rows(nameless, "c-1", [device()])).toEqual([]);
	});

	it("row 42: renamed while the networks can't be told: the new name at the old address", () => {
		const machines = round([device()], type(named(), "c-1", "files")).machines;
		const result = view(machines, "c-1", [device()], { networks: { known: false }, before: [ROW] });
		expect(result.rows).toEqual([{ ...ROW, name: "files" }]);
	});

	it("extra: an overlay address doesn't look at networks, and every reason is in the list", () => {
		const node = overlay("o-1", { reported: "roam", ip: "100.64.0.7" });
		const { machines } = round([node]);
		expect(rows(machines, "o-1", [node], { networks: { known: false } })).toHaveLength(1);
		expect(Object.isFrozen(codes)).toBe(true);
		const said = [
			view(named(), "c-1", [device({ guest: true })]),
			view(named(), "c-1", [device({ network: "n3" })]),
			view(hide(named(), "c-1"), "c-1", [device()])
		].flatMap((result) => codesOf(result.why));
		expect(said).toEqual(["guest", "network-off", "hidden"]);
		for (const code of said) expect(codes).toContain(code);
		expect(of(machines, "o-1").devices[0].mac).toBeNull();
	});
});
