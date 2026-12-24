/* Row 32: seeded houses, ten rounds each, the rules that must hold after every round. */

import { isDeepStrictEqual } from "node:util";
import { describe, expect, it } from "vitest";
import { claim } from "../src/lib/claim.mjs";
import { refused, safe } from "../src/lib/name.mjs";
import { published } from "../src/lib/published.mjs";
import { NETWORKS, lan, later, overlay } from "./helpers/machines-fixtures.mjs";

const SEED = 20261223;
const HOUSES = 500;
const ROUNDS = 10;
const NAMES = ["phone", "phone", "phone-2", "laptop", "laptop", "nas", "nas-2", "iPhone", "desk", "router", null];
const STEPS = { reported: 1, given: 2, typed: 3 };

function mulberry32(seed) {
	let a = seed >>> 0;
	return () => {
		a = (a + 0x6d2b79f5) >>> 0;
		let t = a;
		t = Math.imul(t ^ (t >>> 15), t | 1);
		t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
		return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
	};
}

function house(number) {
	const random = mulberry32(SEED + number);
	const chance = (p) => random() < p;
	const below = (n) => Math.floor(random() * n);
	const pick = (list) => list[below(list.length)];
	let serial = 0;
	const hex = (n) => n.toString(16).padStart(2, "0");
	const newMac = (madeUp) => {
		serial++;
		return `${madeUp ? "02" : "00"}:00:5e:00:${hex(Math.floor(serial / 256))}:${hex(serial % 256)}`;
	};
	const address = (prefix) => {
		serial++;
		return `${prefix}.${Math.floor(serial / 250)}.${(serial % 250) + 1}`;
	};

	function device() {
		const names = { reported: pick(NAMES), given: chance(0.15) ? pick(NAMES) : null };
		const first = `2026-11-01T0${below(4)}:00:00Z`;
		serial++;
		if (chance(0.3)) return overlay(`o-${serial}`, { ...names, first, ip: address("100.64"), shared: chance(0.15) });
		return lan(`c-${serial}`, {
			...names,
			first,
			mac: newMac(chance(0.5)),
			ip: address("10.0"),
			network: pick(["n1", "n1", "n2", "n3"]),
			guest: chance(0.05)
		});
	}

	let devices = Array.from({ length: 3 + below(number % 5 === 0 ? 28 : 10) }, device);

	function change() {
		if (chance(0.5) && devices.length < 30) devices.push(device());
		if (chance(0.2)) devices.splice(below(devices.length), 1);
		for (let n = below(4); n > 0 && devices.length; n--) {
			const i = below(devices.length);
			const old = devices[i];
			const next = structuredClone(old);
			const kind = below(5);
			if (kind === 0) next.addresses = [{ ...next.addresses[0], value: address(next.place === "lan" ? "10.0" : "100.64") }];
			if (kind === 1 && next.place === "lan") next.addresses = [{ ...next.addresses[0], network: pick(["n1", "n2", "n3"]) }];
			if (kind === 2 && next.place === "lan") {
				serial++;
				if (chance(0.8)) Object.assign(next, { mac: newMac(true), id: `c-${serial}` });
				else next.mac = null;
			}
			if (kind === 3) next.name = { reported: pick(NAMES), given: chance(0.3) ? pick(NAMES) : null };
			if (kind === 4 && next.place === "overlay") {
				const lans = devices.filter((d) => d.place === "lan");
				const usable = (d) => [d.name.given, d.name.reported].filter(Boolean);
				const match = lans.find((d) => usable(d).some((name) => usable(next).includes(name)));
				const to = match && chance(0.8) ? match : lans[0];
				if (to) next.hints = { addresses: [to.addresses[0].value] };
			}
			devices[i] = next;
		}
	}

	/** What a person does on the page between two rounds. */
	function act(machines) {
		let out = structuredClone(machines);
		for (const m of out) {
			if (!m.hidden && chance(0.08)) m.hidden = true;
			else if (m.hidden && chance(0.25)) m.hidden = false;
			if (chance(0.04)) {
				const name = pick(["phone", "laptop", "nas", "desk", "den", `typed-${serial++}`]);
				const free = out.every((other) => other === m || (other.name.custom !== name && !other.aliases.includes(name)));
				if (free && !m.aliases.includes(name)) m.name.custom = name;
			} else if (chance(0.02)) m.name.custom = null;
		}
		for (const m of [...out]) {
			if (!out.includes(m) || !m.same.open.length || !chance(0.12)) continue;
			const entry = pick(m.same.open);
			const other = out.find((o) => o !== m && o.devices.some((d) => keyOf(d) === keyOf(entry)));
			if (!other) continue;
			const mine = m.devices[0];
			if (chance(0.6)) {
				m.same.no.push({ driver: entry.driver, id: entry.id, mac: entry.mac });
				other.same.no.push({ driver: mine.driver, id: mine.id, mac: mine.mac });
			} else {
				// "yes": the newcomer goes into the other one's record
				other.devices.push(...m.devices);
				other.hidden = other.hidden || m.hidden;
				other.same.open = other.same.open.filter((e) => !other.devices.some((d) => keyOf(d) === keyOf(e)));
				out = out.filter((o) => o !== m);
			}
		}
		return out;
	}

	const shuffled = (list) => {
		const out = [...list];
		for (let i = out.length - 1; i > 0; i--) {
			const j = below(i + 1);
			[out[i], out[j]] = [out[j], out[i]];
		}
		return out;
	};

	return { devices: () => devices, change, act, shuffled };
}

const keyOf = (d) => d.mac ?? JSON.stringify([d.driver, d.id]);
const rowKey = (row) => (row.place === "lan" ? row.mac : JSON.stringify([row.driver, row.id]));
const namesOf = (d) => [d.from.given, d.from.reported].filter(Boolean);
const isFresh = (m) => !m.name.held && !m.name.since;

/** Every broken rule of one round, as text. */
function broken(input, devices, result) {
	const out = [];
	const { machines } = result;
	const rowsOf = new Map(machines.map((m) => [m, published(m, { devices, networks: NETWORKS, keep: 7 }).rows]));
	const holding = (key) => machines.find((m) => m.devices.some((d) => keyOf(d) === key));

	const owner = new Map();
	for (const m of machines) {
		const aliases = m.aliases.filter((alias) => !m.name.taken?.includes(alias));
		for (const name of [m.name.held, ...aliases].filter(Boolean)) {
			if (owner.has(name) && owner.get(name) !== m) out.push(`two machines called ${name}`);
			owner.set(name, m);
		}
	}

	for (const m of machines) {
		const waiting = m.same.open.some((entry) => entry.because === "hidden");
		if ((m.hidden || waiting) && rowsOf.get(m).length) out.push(`rows for a hidden or waiting one: ${m.name.held}`);
	}
	for (const ask of result.asks) {
		const other = holding(keyOf(ask.other));
		const mine = holding(keyOf(ask.device));
		if (other?.hidden && rowsOf.get(mine).length) out.push(`rows beside an open ask about a hidden one: ${mine.name.held}`);
	}

	const known = new Set(input.flatMap((m) => (isFresh(m) ? [] : m.devices.map(keyOf))));
	for (const m of machines) {
		for (const d of m.devices) {
			if (known.has(keyOf(d))) continue;
			for (const h of machines) {
				if (h === m || !h.hidden) continue;
				const same = h.devices.some(
					(x) => namesOf(x).some((name) => namesOf(d).includes(name)) && !m.same.no.some((e) => keyOf(e) === keyOf(x))
				);
				if (same && rowsOf.get(m).length) out.push(`a newcomer with a hidden one's name has a row: ${namesOf(d)}`);
			}
		}
	}

	for (const before of input) {
		const name = before.name.held;
		if (!name) continue;
		const after = holding(keyOf(before.devices[0]));
		if (after.name.held === name) continue;
		const joined = after.devices.length > before.devices.length;
		const newWish = JSON.stringify(after.name.wish) !== JSON.stringify(before.name.wish);
		const retyped = before.name.custom ? before.name.custom !== before.name.wish?.name : before.name.wish?.step === "typed";
		const takenByHigher = machines.some(
			(m) => m !== after && (m.aliases.includes(name) || (m.name.held === name && STEPS[m.name.wish.step] > STEPS[before.name.wish.step]))
		);
		if (!joined && !newWish && !retyped && !takenByHigher) out.push(`lost the name ${name}, now ${after.name.held}`);
	}

	if (!machines.some((m) => m.hidden)) {
		const seenBefore = new Set(input.flatMap((m) => m.devices.map(keyOf)));
		for (const row of devices) {
			const name = [safe(row.name.given, { limit: 63 }), safe(row.name.reported, { limit: 63 })].some(
				(n) => n && !refused(n)
			);
			const on = row.place === "overlay" || (row.mac && NETWORKS.names[row.addresses[0].network] && !row.guest);
			if (!name || !on || seenBefore.has(rowKey(row))) continue;
			const m = holding(rowKey(row));
			if (!rowsOf.get(m).some((r) => r.address === row.addresses[0].value)) out.push(`waits without a hidden one: ${row.id}`);
		}
	}
	return out;
}

describe("device names in seeded houses", () => {
	it(
		"row 32: the rules hold after every round",
		() => {
			const houses = new Set();
			let ids = 0;
			for (let number = 0; number < HOUSES; number++) {
				const world = house(number);
				houses.add(JSON.stringify(world.devices()));
				let machines = [];
				for (let step = 0; step <= ROUNDS; step++) {
					if (step) {
						world.change();
						machines = world.act(machines);
					}
					const devices = world.devices();
					const options = { limit: 63, now: later(step) };
					const where = `seed ${SEED}, house ${number}, round ${step}`;
					const result = claim({ machines, devices, ...options });

					expect(broken(machines, devices, result), where).toEqual([]);

					const mixed = world.shuffled(machines).map((m) => ({ ...m, devices: world.shuffled(m.devices) }));
					const other = claim({ machines: mixed, devices: world.shuffled(devices), ...options });
					expect(isDeepStrictEqual(other, result), `${where}: shuffled lists give the same`).toBe(true);

					const again = claim({ machines: result.machines, devices, limit: 63, now: later(1000) });
					const settled = isDeepStrictEqual(
						[again.machines, again.asks, again.why, again.merged],
						[result.machines, result.asks, result.why, []]
					);
					if (!settled) expect([again.machines, again.asks, again.why], `${where}: settled`).toEqual([result.machines, result.asks, result.why]);
					expect(again.merged, `${where}: nothing merges twice`).toEqual([]);

					machines = result.machines.map((m) => ({ ...m, id: m.id ?? `m${++ids}` }));
				}
			}
			console.log(`row 32: seed ${SEED}, ${houses.size} different houses of ${HOUSES}`);
			expect(houses.size).toBe(HOUSES);
		},
		600000
	);
});
