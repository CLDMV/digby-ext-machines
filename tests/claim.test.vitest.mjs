import { describe, expect, it } from "vitest";
import { claim } from "../src/lib/claim.mjs";
import {
	NOW,
	answerNo,
	asked,
	edit,
	freeze,
	held,
	hide,
	lan,
	later,
	mac,
	made,
	of,
	overlay,
	reasons,
	round,
	rows,
	show,
	type,
	view
} from "./helpers/machines-fixtures.mjs";

const EARLY = "2026-10-01T00:00:00Z";
const LATE = "2026-11-02T00:00:00Z";
const names = (machines) => machines.map((machine) => machine.name.held).sort();

/** A hidden LAN phone: one round, then "No name". */
function hidden(device) {
	return hide(round([device]).machines, device.id);
}

describe("device names: who gets which", () => {
	it("row 3: a device can't call itself a service; typed it works", () => {
		const devices = [
			lan("c-1", { mac: mac(1), reported: "wpad", ip: "10.0.10.31" }),
			lan("c-2", { mac: mac(2), reported: "ns3", ip: "10.0.10.32" }),
			lan("c-3", { mac: mac(3), reported: "files", ip: "10.0.10.33" })
		];
		const first = round(devices, [], { refuse: ["files"] });
		for (const id of ["c-1", "c-2", "c-3"]) {
			expect(held(first.machines, id), id).toBeNull();
			expect(reasons(first, id), id).toEqual(["name-refused"]);
		}
		const second = round(devices, type(first.machines, "c-1", "wpad"), { refuse: ["files"] });
		expect(held(second.machines, "c-1")).toBe("wpad");
		expect(rows(second.machines, "c-1", devices)).toEqual([{ name: "wpad", place: "lan", address: "10.0.10.31" }]);
	});

	it("row 4: a refused given name leaves the reported one", () => {
		const result = round([lan("c-1", { mac: mac(1), given: "Router", reported: "nas" })]);
		expect(held(result.machines, "c-1")).toBe("nas");
		expect(reasons(result, "c-1")).toEqual(["name-refused"]);
	});

	it("row 6: the same MAC with a new driver id is the same machine", () => {
		const first = round([lan("c-1", { mac: mac(1), reported: "nas" })]);
		const second = round([lan("c-9", { mac: "00-00-5E-00-53-01", reported: "nas" })], first.machines);
		expect(second.machines).toHaveLength(1);
		expect(second.machines[0].id).toBe(first.machines[0].id);
		expect(second.machines[0].devices.map(({ id, mac: address }) => [id, address])).toEqual([["c-9", mac(1)]]);
		expect(second.machines[0].name.held).toBe("nas");
	});

	it("row 7: a LAN row without a MAC changes nothing and makes no machine", () => {
		const first = round([lan("c-1", { mac: mac(1), reported: "nas", ip: "10.0.10.31" })]);
		const devices = [
			lan("c-1", { mac: null, reported: "other", ip: "10.0.10.40" }),
			lan("c-2", { mac: null, reported: "new", ip: "10.0.10.41" })
		];
		const second = round(devices, first.machines);
		expect(second.machines).toEqual(first.machines);
		expect(second.why).toEqual([{ code: "no-mac", device: { driver: "unifi", id: "c-2", mac: null } }]);
		expect(rows(second.machines, "c-1", devices)).toEqual([{ name: "nas", place: "lan", address: "10.0.10.40" }]);
	});

	it("row 8: two with one name: the order of the report never matters, and the holder keeps it", () => {
		const a = lan("a", { mac: mac(1), reported: "nas" });
		const b = lan("b", { mac: mac(2), reported: "nas" });
		for (const devices of [
			[a, b],
			[b, a]
		]) {
			const { machines } = round(devices);
			expect([held(machines, "a"), held(machines, "b")]).toEqual(["nas", "nas-2"]);
		}
		const holder = lan("c-2", { mac: mac(2), reported: "nas", first: LATE });
		const newcomer = lan("c-1", { mac: mac(1), reported: "nas", first: EARLY });
		const first = round([holder]);
		const second = round([newcomer, holder], first.machines);
		expect([held(second.machines, "c-2"), held(second.machines, "c-1")]).toEqual(["nas", "nas-2"]);
	});

	it("row 9: a name from a higher step takes it, and the holder gets a number", () => {
		const holder = lan("c-1", { mac: mac(1), reported: "nas" });
		const other = lan("c-2", { mac: mac(2), reported: "box" });
		const first = round([holder, other]);
		const typedRound = round([holder, other], type(first.machines, "c-2", "nas"));
		expect([held(typedRound.machines, "c-1"), held(typedRound.machines, "c-2")]).toEqual(["nas-2", "nas"]);

		const given = lan("c-3", { mac: mac(3), given: "nas" });
		const givenRound = round([holder, given], round([holder]).machines);
		expect([held(givenRound.machines, "c-1"), held(givenRound.machines, "c-3")]).toEqual(["nas-2", "nas"]);
	});

	it("row 10: a number is never a name somebody wishes for", () => {
		const nas = lan("c-1", { mac: mac(1), reported: "nas" });
		const literal = lan("c-2", { mac: mac(2), given: "nas-2" });
		const third = lan("c-3", { mac: mac(3), reported: "nas" });
		const first = round([nas, literal]);
		expect(held(round([nas, literal, third], first.machines).machines, "c-3")).toBe("nas-3");
		// the one that wishes for nas-2 holds another number
		const numbered = edit(first.machines, "c-2", (machine) => (machine.name.held = "nas-2-2"));
		const second = round([nas, literal, third], numbered);
		expect(held(second.machines, "c-2")).toBe("nas-2-2");
		expect(held(second.machines, "c-3")).toBe("nas-3");
	});

	it("row 11: a long name is cut before its number", () => {
		const long = "a".repeat(63);
		const { machines } = round([lan("c-1", { mac: mac(1), reported: long }), lan("c-2", { mac: mac(2), reported: long })]);
		expect(held(machines, "c-1")).toBe(long);
		expect(held(machines, "c-2")).toBe(`${"a".repeat(61)}-2`);
	});

	it("row 12: a held name stays until a given one appears", () => {
		const device = (names) => [lan("c-1", { mac: mac(1), ...names })];
		let { machines } = round(device({ reported: "tablet" }));
		({ machines } = round(device({ reported: "other" }), machines));
		expect(held(machines, "c-1")).toBe("tablet");
		({ machines } = round(device({ reported: "other", given: "kitchen" }), machines));
		expect(held(machines, "c-1")).toBe("kitchen");
		({ machines } = round(device({ reported: "other" }), machines));
		expect(held(machines, "c-1")).toBe("kitchen");
	});

	it("row 13: a name stays reserved while its machine is hidden, gone or on a network without names", () => {
		const newcomer = lan("c-2", { mac: mac(2), reported: "nas" });
		const box = lan("c-1", { mac: mac(1), reported: "box" });
		const typedHidden = hide(round([box], type(round([box]).machines, "c-1", "nas")).machines, "c-1");
		expect(held(round([box, newcomer], typedHidden).machines, "c-2")).toBe("nas-2");

		const gone = round([lan("c-1", { mac: mac(1), reported: "nas" })]);
		expect(held(round([newcomer], gone.machines).machines, "c-2")).toBe("nas-2");

		const off = lan("c-1", { mac: mac(1), reported: "nas", ip: "10.0.10.31", network: "n3" });
		expect(held(round([off, newcomer], round([off]).machines).machines, "c-2")).toBe("nas-2");
	});

	/** The hidden phone as `before` shows it, then the newcomer: it has to wait. */
	function waitsFor(before, devices, id) {
		const result = round(devices, before);
		expect(held(result.machines, id)).toBeNull();
		expect(rows(result.machines, id, devices)).toEqual([]);
		expect(view(result.machines, id, devices).why).toEqual([{ code: "same-open" }]);
		expect(result.asks.filter((ask) => ask.because === "hidden").map((ask) => ask.device.id)).toEqual([id]);
		return result;
	}
	const phone = (id, address, ip, network = "n1", reported = "Anna's iPhone") => lan(id, { mac: address, reported, ip, network });

	it("row 14: a hidden phone on the other home network with a new made-up MAC waits", () => {
		waitsFor(hidden(phone("c-1", made(1), "10.0.10.31")), [phone("c-2", made(2), "10.0.20.31", "n2")], "c-2");
	});

	it("row 15: hidden with one kind of MAC, back with the other: waits", () => {
		waitsFor(hidden(phone("c-1", mac(1), "10.0.10.31")), [phone("c-2", made(2), "10.0.10.32")], "c-2");
		waitsFor(hidden(phone("c-3", made(3), "10.0.10.33")), [phone("c-4", mac(4), "10.0.10.34")], "c-4");
	});

	it("row 16: hidden in the LAN, back through the overlay without a hint: waits", () => {
		waitsFor(hidden(phone("c-1", mac(1), "10.0.10.31")), [overlay("o-1", { reported: "Anna's iPhone", ip: "100.64.0.7" })], "o-1");
	});

	it("row 17: it waits with the hidden one still in the report, too", () => {
		const old = phone("c-1", mac(1), "10.0.10.31");
		waitsFor(hidden(old), [old, phone("c-2", made(2), "10.0.20.31", "n2")], "c-2");
		const real = phone("c-3", made(3), "10.0.10.33");
		waitsFor(hidden(real), [real, phone("c-4", mac(4), "10.0.10.34")], "c-4");
	});

	it("row 18: the hidden one is held with a number: the plain name waits", () => {
		const a = phone("c-1", mac(1), "10.0.10.31", "n1", "iPhone");
		const b = phone("c-2", mac(2), "10.0.10.32", "n1", "iPhone");
		const before = hide(round([a, b]).machines, "c-2");
		expect(held(before, "c-2")).toBe("iphone-2");
		waitsFor(before, [a, b, phone("c-3", mac(3), "10.0.10.33", "n1", "iPhone")], "c-3");
	});

	it("row 19: both names of the hidden one count", () => {
		const old = lan("c-1", { mac: mac(1), given: "kitchen", reported: "esp-1234" });
		waitsFor(hidden(old), [lan("c-2", { mac: mac(2), reported: "esp-1234" })], "c-2");
	});

	it("row 20: answered no, it gets its name and isn't asked again, also with a new driver id", () => {
		const old = phone("c-1", mac(1), "10.0.10.31");
		const next = phone("c-2", mac(2), "10.0.10.32");
		const waiting = waitsFor(hidden(old), [old, next], "c-2");
		const answered = answerNo(waiting.machines, "c-1", "c-2");
		const renumbered = [
			{ ...old, id: "c-1b" },
			{ ...next, id: "c-2b" }
		];
		const result = round(renumbered, answered);
		expect(held(result.machines, "c-2b")).toBe("annas-iphone-2");
		expect(rows(result.machines, "c-2b", renumbered)).toHaveLength(1);
		expect(result.asks).toEqual([]);
		expect(round(renumbered, result.machines).asks).toEqual([]);
	});

	it("row 21: the same name as a visible device: an ordinary newcomer, one ask, nothing taken over", () => {
		const old = phone("c-1", made(1), "10.0.10.31", "n1", "laptop");
		const next = phone("c-2", made(2), "10.0.10.32", "n1", "laptop");
		const first = round([old]);
		const second = round([old, next], first.machines);
		expect(second.machines).toHaveLength(2);
		expect(of(second.machines, "c-1").devices).toEqual(first.machines[0].devices);
		expect(held(second.machines, "c-1")).toBe("laptop");
		expect(held(second.machines, "c-2")).toBe("laptop-2");
		expect(rows(second.machines, "c-2", [old, next])).toHaveLength(1);
		expect(asked(second)).toEqual([["private", "c-2", "c-1"]]);
	});

	it("row 22: linked by itself only with the hint, one candidate on each side and nothing shared", () => {
		const laptop = lan("c-1", { mac: mac(1), reported: "laptop", ip: "10.0.10.31", first: EARLY });
		const node = (extra) => overlay("o-1", { reported: "laptop", ip: "100.64.0.7", first: LATE, ...extra });
		const hint = { hints: ["10.0.10.31"] };

		const linked = round([laptop, node(hint)]);
		expect(linked.machines).toHaveLength(1);
		expect(linked.asks).toEqual([]);
		expect(rows(linked.machines, "c-1", [laptop, node(hint)])).toEqual([
			{ name: "laptop", place: "lan", address: "10.0.10.31" },
			{ name: "laptop", place: "overlay", address: "100.64.0.7" }
		]);

		const unhinted = round([laptop, node()]);
		expect(unhinted.machines).toHaveLength(2);
		expect(held(unhinted.machines, "o-1")).toBe("laptop-2");
		expect(rows(unhinted.machines, "o-1", [laptop, node()])).toHaveLength(1);
		expect(asked(unhinted)).toEqual([["link", "o-1", "c-1"]]);

		const second = lan("c-2", { mac: mac(2), reported: "laptop", ip: "10.0.10.32", first: EARLY });
		const two = round([laptop, second, node(hint)]);
		expect(two.machines).toHaveLength(3);
		expect(held(two.machines, "o-1")).toBe("laptop-3");
		expect(asked(two).filter(([because]) => because === "link")).toHaveLength(2);

		const shared = round([laptop, node({ ...hint, shared: true })]);
		expect(shared.machines).toHaveLength(2);
		expect(held(shared.machines, "o-1")).toBe("laptop-2");
		expect(shared.asks).toEqual([]);
	});

	it("row 23: linked by a certain hint to a hidden machine: hidden, nothing asked", () => {
		const laptop = lan("c-1", { mac: mac(1), reported: "laptop", ip: "10.0.10.31" });
		const node = overlay("o-1", { reported: "laptop", ip: "100.64.0.7", hints: ["10.0.10.31"] });
		const result = round([laptop, node], hidden(laptop));
		expect(result.machines).toHaveLength(1);
		expect(result.machines[0].hidden).toBe(true);
		expect(result.asks).toEqual([]);
		expect(rows(result.machines, "o-1", [laptop, node])).toEqual([]);
	});

	it("row 30: a second round on the result gives the same", () => {
		const devices = [
			lan("c-1", { mac: mac(1), reported: "nas", first: EARLY }),
			lan("c-2", { mac: mac(2), reported: "nas", first: LATE }),
			lan("c-3", { mac: made(3), reported: "iPhone", ip: "10.0.10.33" }),
			lan("c-4", { mac: made(4), reported: "iPhone", ip: "10.0.10.34" }),
			overlay("o-1", { reported: "nas" })
		];
		const first = claim({ machines: [], devices, limit: 63, now: NOW });
		const second = claim({ machines: first.machines, devices, limit: 63, now: later(5) });
		expect(second.machines).toEqual(first.machines);
		expect(second.asks).toEqual(first.asks);
		expect(second.why).toEqual(first.why);
		expect(second.merged).toEqual([]);
	});

	it("row 31: frozen input is left as it is", () => {
		const laptop = lan("c-1", { mac: mac(1), reported: "laptop", ip: "10.0.10.31" });
		const node = overlay("o-1", { reported: "laptop", ip: "100.64.0.7", first: LATE });
		const first = round([laptop, node]);
		const devices = freeze(structuredClone([laptop, { ...node, hints: { addresses: ["10.0.10.31"] } }]));
		const machines = freeze(structuredClone(first.machines));
		expect(() => claim({ machines, devices, limit: 63, now: NOW })).not.toThrow();
		expect(machines).toEqual(first.machines);
	});

	it("row 33: every device of a hidden machine counts", () => {
		const desk = lan("c-1", { mac: mac(1), reported: "workbox" });
		const node = overlay("o-1", { reported: "laptop-work" });
		const first = round([desk, node]);
		// answered "yes": one machine with both devices
		const joined = structuredClone(of(first.machines, "c-1"));
		joined.devices.push(...of(first.machines, "o-1").devices);
		joined.hidden = true;
		waitsFor([joined], [desk, node, overlay("o-2", { reported: "laptop-work" })], "o-2");
	});

	it("row 34: the waiting one goes on waiting, whatever it calls itself or is called", () => {
		const old = phone("c-1", mac(1), "10.0.10.31");
		const next = phone("c-2", mac(2), "10.0.10.32");
		const waiting = waitsFor(hidden(old), [next], "c-2");
		const again = waitsFor(waiting.machines, [next], "c-2");
		expect(again.asks).toEqual(waiting.asks);
		const renamed = [phone("c-2", mac(2), "10.0.10.32", "n1", "something-else")];
		const third = waitsFor(again.machines, renamed, "c-2");
		const fourth = round(renamed, type(third.machines, "c-2", "mine"));
		expect(rows(fourth.machines, "c-2", renamed)).toEqual([]);
		expect(view(fourth.machines, "c-2", renamed).why).toEqual([{ code: "same-open" }]);

		// a second namesake is hidden while the waiting one holds a typed name: a no for the first one isn't enough
		const other = phone("c-3", mac(3), "10.0.10.33");
		const devices = [old, other, next];
		const arrived = waitsFor(hide(round([old, other]).machines, "c-1"), devices, "c-2");
		const typed = round(devices, type(arrived.machines, "c-2", "kitchen"));
		const twice = round(devices, hide(typed.machines, "c-3"));
		const answered = round(devices, answerNo(twice.machines, "c-2", "c-1"));
		expect(rows(answered.machines, "c-2", devices)).toEqual([]);
		expect(asked(answered)).toEqual([["hidden", "c-2", "c-3"]]);

		// the typed name taken out again: it waits, so it has none
		const untyped = round(devices, type(answered.machines, "c-2", null));
		expect(held(untyped.machines, "c-2")).toBeNull();

		// one that starts to wait in this round is settled at once: a typed one takes on every hidden namesake,
		// one that was there before only what it was asked about
		const trio = [1, 2, 3].map((n) => phone(`c-${n}`, made(n), `10.0.10.3${n}`, "n1", "iPhone"));
		let { machines } = round(trio.slice(0, 1));
		({ machines } = round(trio.slice(0, 2), machines));
		({ machines } = round(trio, machines));
		({ machines } = round(trio, hide(machines, "c-3")));
		const open = (list) => of(list, "c-2").same.open.map((entry) => [entry.id, entry.because]);
		expect(open(round(trio, hide(machines, "c-1")).machines)).toEqual([["c-1", "hidden"]]);
		({ machines } = round(trio, type(machines, "c-2", "mine")));
		expect(open(round(trio, hide(machines, "c-1")).machines)).toEqual([
			["c-1", "hidden"],
			["c-3", "hidden"]
		]);
	});

	it("row 35: a private ask, then the other one is hidden: the rows go and the name stays", () => {
		const old = phone("c-1", made(1), "10.0.10.31", "n1", "iPhone");
		const next = phone("c-2", made(2), "10.0.10.32", "n1", "iPhone");
		const both = round([old, next], round([old]).machines);
		expect(rows(both.machines, "c-2", [old, next])).toHaveLength(1);
		const after = round([old, next], hide(both.machines, "c-1"));
		expect(rows(after.machines, "c-2", [old, next])).toEqual([]);
		expect(held(after.machines, "c-2")).toBe("iphone-2");
		expect(asked(after)).toEqual([["hidden", "c-2", "c-1"]]);
	});

	it("row 36: not linked after a no, nor by the last address of a missing device", () => {
		const laptop = lan("c-1", { mac: mac(1), reported: "laptop", ip: "10.0.10.31" });
		const node = overlay("o-1", { reported: "laptop", ip: "100.64.0.7", first: LATE });
		const hinting = { ...node, hints: { addresses: ["10.0.10.31"] } };
		const answered = answerNo(round([laptop, node]).machines, "c-1", "o-1");
		const refused = round([laptop, hinting], answered);
		expect(refused.machines).toHaveLength(2);
		expect(refused.asks).toEqual([]);

		const away = { ...laptop, missing: { since: NOW, days: 2 } };
		const second = round([away, hinting], round([laptop]).machines);
		expect(second.machines).toHaveLength(2);

		// two rows of one MAC, one of them missing: its last address isn't one the device has now
		const stale = lan("c-2", { mac: mac(1), reported: "laptop", ip: "10.0.10.40", missing: { since: NOW, days: 2 } });
		const at = (address) => ({ ...node, hints: { addresses: [address] } });
		expect(round([laptop, stale, at("10.0.10.40")]).machines).toHaveLength(2);
		expect(round([laptop, stale, at("10.0.10.31")]).machines).toHaveLength(1);
	});

	it("row 37: a hint joins two untouched machines; typed names on both only ask", () => {
		const laptop = lan("c-1", { mac: mac(1), reported: "laptop", ip: "10.0.10.31", first: EARLY });
		const node = overlay("o-1", { reported: "laptop", ip: "100.64.0.7", first: LATE });
		const hinting = { ...node, hints: { addresses: ["10.0.10.31"] } };
		const first = round([laptop, node]);
		expect(held(first.machines, "o-1")).toBe("laptop-2");
		const [keeps, goes] = [of(first.machines, "c-1").id, of(first.machines, "o-1").id];

		const joined = round([laptop, hinting], first.machines);
		expect(joined.machines).toHaveLength(1);
		expect(joined.machines[0].id).toBe(keeps);
		expect(joined.machines[0].name.held).toBe("laptop");
		expect(joined.merged).toEqual([{ from: goes, into: keeps }]);
		expect(joined.asks).toEqual([]);
		const free = lan("c-5", { mac: mac(5), reported: "laptop-2" });
		expect(held(round([laptop, hinting, free], joined.machines).machines, "c-5")).toBe("laptop-2");

		// a given name that arrives with the hint: what is held was still only reported
		const renamed = { ...hinting, name: { given: "roam", reported: "laptop" } };
		const given = round([laptop, renamed], first.machines);
		expect(given.machines).toHaveLength(1);
		expect(given.machines[0].id).toBe(keeps);
		expect(given.machines[0].name.held).toBe("roam");

		// the other way round in time: the one that goes in had the plain name, and it comes along
		const both = round([laptop, node], round([node]).machines).machines;
		expect(held(both, "c-1")).toBe("laptop-2");
		const reversed = round([laptop, hinting], both, { now: later(1) });
		expect(reversed.machines).toHaveLength(1);
		expect(reversed.machines[0].name).toMatchObject({ held: "laptop", since: later(1) });

		const typedBoth = type(type(first.machines, "c-1", "desk"), "o-1", "roam");
		const asking = round([laptop, hinting], typedBoth);
		expect(asking.machines).toHaveLength(2);
		expect(asked(asking)).toEqual([["link", "o-1", "c-1"]]);
	});

	it("row 38: a no holds for that pair only", () => {
		const laptop = lan("c-1", { mac: mac(1), reported: "laptop" });
		const one = overlay("o-1", { reported: "laptop", first: LATE });
		const two = overlay("o-2", { reported: "laptop", first: LATE });
		const first = round([laptop, one, two]);
		const result = round([laptop, one, two], answerNo(first.machines, "c-1", "o-1"));
		expect(asked(result)).toEqual([["link", "o-2", "c-1"]]);
		// the same when the other one only turns up after the "no"
		const before = answerNo(round([laptop, one]).machines, "c-1", "o-1");
		expect(asked(round([laptop, one, two], before))).toEqual([["link", "o-2", "c-1"]]);
	});

	it("row 39: a cut name with a number and a given name like a number both stay", () => {
		const long = "a".repeat(63);
		const a = lan("c-1", { mac: mac(1), reported: long });
		const b = lan("c-2", { mac: mac(2), reported: long });
		const c = lan("c-3", { mac: mac(3), given: "nas-2" });
		const first = round([a, b, c]);
		const without = first.machines.filter((machine) => machine !== of(first.machines, "c-1"));
		const second = round([b, c], without);
		expect(held(second.machines, "c-2")).toBe(`${"a".repeat(61)}-2`);
		expect(held(second.machines, "c-3")).toBe("nas-2");
	});

	it("row 40: a name taken out: the given one stays, the typed one goes back", () => {
		const one = (names) => lan("c-1", { mac: mac(1), ...names });
		let { machines } = round([one({ given: "kitchen" })]);
		({ machines } = round([one({})], machines));
		expect(held(machines, "c-1")).toBe("kitchen");
		({ machines } = round([one({}), lan("c-2", { mac: mac(2), given: "kitchen" })], machines));
		expect(held(machines, "c-2")).toBe("kitchen");
		expect(held(machines, "c-1")).toBe("kitchen-2");

		const den = lan("c-3", { mac: mac(3), given: "den", reported: "esp" });
		const printer = lan("c-4", { mac: mac(4), reported: "printer" });
		const cam = lan("c-5", { mac: mac(5), reported: "cam", given: "porch" });
		const away = lan("c-6", { mac: mac(6), reported: "tv", missing: { since: NOW, days: 3 } });
		const devices = [den, printer, cam, away];
		let typedOnes = round(devices).machines;
		for (const id of ["c-3", "c-4", "c-5", "c-6"]) typedOnes = type(typedOnes, id, `typed-${id}`);
		const named = round(devices, typedOnes).machines;
		let cleared = named;
		for (const id of ["c-3", "c-4", "c-5", "c-6"]) cleared = type(cleared, id, null);
		const back = round([den, printer, away], cleared).machines;
		expect(["c-3", "c-4", "c-5", "c-6"].map((id) => held(back, id))).toEqual(["den", "printer", "porch", "tv"]);
	});

	it("row 41: an alias is reserved", () => {
		const box = lan("c-1", { mac: mac(1), reported: "box" });
		const aliased = edit(round([box]).machines, "c-1", (machine) => (machine.aliases = ["nas"]));
		const result = round([box, lan("c-2", { mac: mac(2), reported: "nas" })], aliased);
		expect(held(result.machines, "c-2")).toBe("nas-2");
	});

	it("row 43: an alias takes the name from a report, not from a typed name", () => {
		const nas = lan("c-1", { mac: mac(1), reported: "nas", ip: "10.0.10.31" });
		const box = lan("c-2", { mac: mac(2), reported: "box", ip: "10.0.10.32" });
		const alias = (machines) => edit(machines, "c-2", (machine) => (machine.aliases = ["nas"]));
		const first = round([nas, box]);
		const second = round([nas, box], alias(first.machines));
		expect(held(second.machines, "c-1")).toBe("nas-2");
		expect(of(second.machines, "c-2").name.extra).toEqual(["nas"]);
		expect(rows(second.machines, "c-2", [nas, box]).map((row) => row.name)).toEqual(["box", "nas"]);

		const typedFirst = round([nas, box], type(first.machines, "c-1", "nas"));
		const third = round([nas, box], alias(typedFirst.machines));
		expect(held(third.machines, "c-1")).toBe("nas");
		expect(of(third.machines, "c-2").name.extra).toBeUndefined();
		expect(reasons(third, "c-2")).toEqual(["name-taken"]);
		expect(rows(third.machines, "c-2", [nas, box]).map((row) => row.name)).toEqual(["box"]);

		// an extra name a device has isn't taken by the same name typed later for one that was seen earlier
		const shelf = lan("c-10", { mac: mac(10), reported: "shelf", first: LATE });
		const hall = lan("c-11", { mac: mac(11), reported: "hall", first: EARLY });
		const files = edit(round([shelf, hall]).machines, "c-10", (machine) => (machine.aliases = ["files"]));
		const has = round([shelf, hall], files);
		const after = round([shelf, hall], type(has.machines, "c-11", "files"));
		expect(of(after.machines, "c-10").name.extra).toEqual(["files"]);
		expect(held(after.machines, "c-11")).toBe("hall");
		expect(reasons(after, "c-10")).toEqual([]);
		expect(reasons(after, "c-11")).toEqual(["name-taken"]);

		// a typed name is somebody else's and the held one is then taken too: a number, never no name
		const pair = [lan("c-4", { mac: mac(4), reported: "attic" }), lan("c-5", { mac: mac(5), reported: "other" })];
		let { machines } = round(pair);
		({ machines } = round(pair, type(machines, "c-5", "porch")));
		({ machines } = round(pair, type(machines, "c-4", "porch"), { now: later(1) }));
		expect(held(machines, "c-4")).toBe("attic");
		const lost = round([...pair, lan("c-6", { mac: mac(6), given: "attic" })], machines, { now: later(2) });
		expect(held(lost.machines, "c-6")).toBe("attic");
		expect(held(lost.machines, "c-4")).toBe("attic-2");
		expect(reasons(lost, "c-4")).toEqual(["name-taken"]);

		// the same with a typed `ns`: every number of it is refused to a device, and it still gets one
		const more = [7, 8, 9].map((n) => lan(`c-${n}`, { mac: mac(n), reported: `room-${n}x` }));
		let other = round(more).machines;
		other = round(more, type(type(other, "c-7", "ns"), "c-8", "porch")).machines;
		const aliased = edit(type(other, "c-7", "porch"), "c-9", (machine) => (machine.aliases = ["ns"]));
		expect(held(round(more, aliased, { now: later(1) }).machines, "c-7")).toBe("ns-2");
	});

	it("row 44: a typed name and an alias stay through every change of the device", () => {
		const first = round([lan("c-1", { mac: mac(1), reported: "box", ip: "10.0.10.31" })]);
		const set = edit(first.machines, "c-1", (machine) => {
			machine.name.custom = "desk";
			machine.aliases = ["files"];
		});
		const moved = [lan("c-1b", { mac: mac(1), reported: "other", ip: "10.0.20.40", network: "n2" })];
		const result = round(moved, set);
		expect(result.machines[0].name.custom).toBe("desk");
		expect(result.machines[0].name.held).toBe("desk");
		expect(result.machines[0].aliases).toEqual(["files"]);
	});

	it("row 45: since moves with the held name and with nothing else", () => {
		let { machines } = round([lan("c-1", { mac: mac(1), reported: "box" })]);
		for (let i = 1; i <= 10; i++) {
			({ machines } = round([lan("c-1", { mac: mac(1), reported: `box-${i}x` })], machines, { now: later(i) }));
			expect(machines[0].name.since).toBe(NOW);
		}
		({ machines } = round([lan("c-1", { mac: mac(1), given: "den" })], machines, { now: later(11) }));
		expect(machines[0].name.since).toBe(later(11));

		// a new device takes over the stored record that goes into it: the same name, so the same time
		const node = overlay("o-1", { reported: "laptop", ip: "100.64.0.7" });
		const stored = round([node]).machines;
		const laptop = lan("c-2", { mac: mac(2), reported: "laptop", ip: "10.0.10.31" });
		const joined = round([laptop, { ...node, hints: { addresses: ["10.0.10.31"] } }], stored, { now: later(12) });
		expect(joined.machines).toHaveLength(1);
		expect(joined.machines[0].name).toMatchObject({ held: "laptop", since: NOW });
	});

	it("row 46: without a hidden machine every device has a row after one round", () => {
		const devices = [
			lan("c-1", { mac: made(1), reported: "iPhone", ip: "10.0.10.31" }),
			lan("c-2", { mac: made(2), reported: "iPhone", ip: "10.0.10.32" }),
			lan("c-3", { mac: mac(3), reported: "laptop", ip: "10.0.10.33" }),
			overlay("o-1", { reported: "laptop", ip: "100.64.0.7" }),
			overlay("o-2", { reported: "iPhone", ip: "100.64.0.8" })
		];
		const result = round(devices);
		expect(result.asks.length).toBeGreaterThan(0);
		for (const id of ["c-1", "c-2", "c-3", "o-1", "o-2"]) expect(rows(result.machines, id, devices), id).toHaveLength(1);
		expect(new Set(names(result.machines)).size).toBe(5);
	});

	it("row 47: a link ask turns hidden with the other one", () => {
		const laptop = lan("c-1", { mac: mac(1), reported: "laptop", ip: "10.0.10.31", first: EARLY });
		const node = overlay("o-1", { reported: "laptop", ip: "100.64.0.7", first: LATE });
		const first = round([laptop, node]);
		expect(rows(first.machines, "o-1", [laptop, node])).toHaveLength(1);
		const second = round([laptop, node], hide(first.machines, "c-1"));
		expect(rows(second.machines, "o-1", [laptop, node])).toEqual([]);
		expect(held(second.machines, "o-1")).toBe("laptop-2");
		expect(asked(second)).toEqual([["hidden", "o-1", "c-1"]]);
	});

	it("row 48: a hidden machine is never the one that goes into the other", () => {
		const desk = lan("c-1", { mac: mac(1), reported: "tablet", ip: "10.0.10.31", first: EARLY });
		const node = overlay("o-1", { reported: "tablet", ip: "100.64.0.7", first: LATE });
		const first = round([desk, node]);
		const [visible, away] = [of(first.machines, "c-1").id, of(first.machines, "o-1").id];
		const hinting = { ...node, hints: { addresses: ["10.0.10.31"] } };
		const result = round([desk, hinting], hide(first.machines, "o-1"));
		expect(result.machines).toHaveLength(1);
		expect(result.machines[0].id).toBe(away);
		expect(result.merged).toEqual([{ from: visible, into: away }]);
		expect(result.machines[0].hidden).toBe(true);
		expect(rows(result.machines, "c-1", [desk, hinting])).toEqual([]);

		const swapped = round([desk, node]);
		const other = round([desk, hinting], hide(swapped.machines, "c-1"));
		expect(other.machines).toHaveLength(1);
		expect(other.machines[0].id).toBe(of(swapped.machines, "c-1").id);
		expect(other.machines[0].hidden).toBe(true);
		expect(rows(other.machines, "o-1", [desk, hinting])).toEqual([]);
	});

	it("row 49: hidden, shown and hidden again: the namesake follows", () => {
		const old = phone("c-1", mac(1), "10.0.10.31", "n1", "iPhone");
		const next = phone("c-2", mac(2), "10.0.10.32", "n1", "iPhone");
		const waiting = waitsFor(hidden(old), [old, next], "c-2");
		const shown = round([old, next], show(waiting.machines, "c-1"));
		expect(rows(shown.machines, "c-2", [old, next])).toHaveLength(1);
		expect(asked(shown)).toEqual([["private", "c-2", "c-1"]]);
		const again = round([old, next], hide(shown.machines, "c-1"));
		expect(rows(again.machines, "c-2", [old, next])).toEqual([]);
		expect(asked(again)).toEqual([["hidden", "c-2", "c-1"]]);
	});

	it("row 50: a device that waits isn't linked to another machine", () => {
		const desk = lan("c-1", { mac: mac(1), reported: "desk", ip: "10.0.10.31" });
		const old = overlay("o-1", { reported: "phone" });
		const before = hide(round([desk, old], round([desk]).machines).machines, "o-1");
		const next = overlay("o-2", { reported: "phone", given: "desk", ip: "100.64.0.9", hints: ["10.0.10.31"] });
		const devices = [desk, old, next];
		const result = round(devices, before);
		expect(of(result.machines, "o-2").devices).toHaveLength(1);
		expect(rows(result.machines, "o-2", devices)).toEqual([]);
		expect(asked(result).filter(([because]) => because === "hidden")).toEqual([["hidden", "o-2", "o-1"]]);
		expect(rows(result.machines, "c-1", devices)).toHaveLength(1);

		// hidden, it waits for nothing any more: the certain link is made, and both are hidden
		const gone = round(devices, hide(result.machines, "o-2"));
		expect(of(gone.machines, "o-2").devices.map((device) => device.id)).toEqual(["c-1", "o-2"]);
		expect(rows(gone.machines, "c-1", devices)).toEqual([]);
	});

	it("extra: two rows with one MAC are one device, whatever their order", () => {
		const a = lan("a", { mac: mac(1), reported: "one", ip: "10.0.10.31" });
		const b = lan("b", { mac: mac(1), reported: "two", ip: "10.0.10.32" });
		for (const devices of [
			[a, b],
			[b, a]
		]) {
			const { machines } = round(devices);
			expect(machines).toHaveLength(1);
			expect(machines[0].devices[0].id).toBe("a");
			expect(machines[0].name.held).toBe("one");
			expect(rows(machines, "a", devices).map((row) => row.address)).toEqual(["10.0.10.31", "10.0.10.32"]);
		}
	});

	it("extra: two equal typed names: the older holder is served", () => {
		const a = lan("c-1", { mac: mac(1), reported: "a" });
		const b = lan("c-2", { mac: mac(2), reported: "b" });
		const first = round([a, b]);
		const served = round([a, b], type(first.machines, "c-2", "nas"));
		const result = round([a, b], type(served.machines, "c-1", "nas"), { now: later(1) });
		expect(held(result.machines, "c-2")).toBe("nas");
		expect(held(result.machines, "c-1")).toBe("a");
		expect(of(result.machines, "c-1").name.custom).toBe("nas");
		expect(reasons(result, "c-1")).toEqual(["name-taken"]);
	});
});
