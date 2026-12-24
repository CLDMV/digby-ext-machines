/*
 * Row 36: seeded houses, ten rounds each, with a store that behaves like zones, and the rules that must hold after
 * every round. Four faults planted by the run itself show that it finds them. Row 34 reads the same run.
 */

import { isDeepStrictEqual } from "node:util";
import { describe, expect, it } from "vitest";
import { HOME, createWorld, isPrivate, lan, mac, overlay, quiet, zone } from "./helpers/house.mjs";
import { made } from "./helpers/machines-fixtures.mjs";

const SEED = 20261224;
const HOUSES = 300;
const ROUNDS = 10;
const PERSON = ["typed", "hidden", "aliases", "apart", "note"];
const NAMES = ["phone", "phone", "laptop", "laptop", "nas", "nas-2", "desk", "files", "router", null];
const EXTRA = ["files", "box", "files.example.net", "den.example.net", "x.lan.example.com", "attic.lan.example.com"];
const VIEWS = ["lan", "lan", "tailnet", "tailnet", "inside", "wide", "public", "nope"];
const UNSET = { typed: null, hidden: false, aliases: [], apart: [], note: "" };
const DAY = (n) => `2026-11-0${n}T00:00:00Z`;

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

function dice(number) {
	const next = mulberry32(SEED + number);
	const count = { draws: 0 };
	const random = () => (count.draws++, next());
	const below = (n) => Math.floor(random() * n);
	return { chance: (p) => random() < p, below, pick: (list) => list[below(list.length)], count };
}

function devicesOf({ chance, below, pick }) {
	let serial = 0;
	const address = () => `10.0.10.${20 + below(40)}`;
	const addresses = (network) => {
		const out = [{ value: address(), network }];
		if (chance(0.15)) out.push({ value: `fd00:10::${1 + below(30)}`, network });
		if (chance(0.1)) out.push({ value: `2001:db8::${1 + below(30)}`, network });
		return out;
	};
	const names = () => ({ reported: pick(NAMES), given: chance(0.15) ? pick(NAMES) : null });
	const state = () => {
		if (chance(0.15)) return { online: false, seen: DAY(1 + below(5)), missing: { since: DAY(1 + below(5)), days: below(11) } };
		return { online: chance(0.7), seen: DAY(1 + below(5)), missing: { since: null, days: 0 } };
	};
	const make = () => {
		serial++;
		if (chance(0.25)) {
			const node = overlay(`o-${serial}`, { ...names(), ip: `100.64.0.${1 + below(30)}`, shared: chance(0.15) });
			return { ...node, ...state() };
		}
		const row = lan(`c-${serial}`, { ...names(), mac: mac(serial), guest: pick([null, null, false, true]) });
		return { ...row, addresses: addresses(pick(["n1", "n1", "n2", "n3", "n4"])), ...state() };
	};
	let devices = Array.from({ length: 3 + below(12) }, make);
	const change = () => {
		if (chance(0.5) && devices.length < 25) devices.push(make());
		if (chance(0.15)) devices.splice(below(devices.length), 1);
		for (let n = below(4); n > 0 && devices.length; n--) {
			const i = below(devices.length);
			const row = structuredClone(devices[i]);
			const kind = below(6);
			if (row.place === "overlay") {
				if (kind < 2) row.addresses = [{ value: `100.64.0.${1 + below(30)}` }];
				else if (kind === 2) row.name = names();
				else if (kind === 3) Object.assign(row, state());
				else {
					const other = devices.find((d) => d.place === "lan" && d.name.reported === row.name.reported);
					if (other) row.hints = { addresses: [other.addresses[0]?.value].filter(Boolean) };
				}
			} else if (kind === 0) row.addresses = addresses(row.addresses[0]?.network ?? "n1");
			else if (kind === 1) {
				const network = pick(["n1", "n2", "n3", "n4", undefined]);
				row.addresses = row.addresses.map(({ value }) => (network ? { value, network } : { value }));
			} else if (kind === 2) {
				serial++;
				if (chance(0.7)) Object.assign(row, { mac: mac(serial), id: `c-${serial}` });
				else row.mac = null;
			} else if (kind === 3) row.name = names();
			else Object.assign(row, state());
			devices[i] = row;
		}
		return devices;
	};
	return { first: devices, change };
}

/** What a person does: an edit that can be put on a house twice and gives the same. */
function personOf({ chance, pick, below }) {
	const acts = [];
	const machine = (act) => {
		const n = below(1000);
		acts.push((house) => {
			const record = house.machines[n % house.machines.length];
			if (record) act(record, house);
		});
	};
	if (chance(0.15)) {
		const name = pick(["desk", "den", "phone", null]);
		machine((record) => (record.typed = name));
	}
	if (chance(0.15)) machine((record) => (record.hidden = !record.hidden));
	if (chance(0.25)) {
		const entry = { name: pick(EXTRA), overlay: chance(0.5), turns: chance(0.3) };
		machine((record) => (record.aliases = [...(record.aliases ?? []).filter((a) => a.name !== entry.name), entry]));
	}
	if (chance(0.08)) machine((record) => (record.aliases = []));
	if (chance(0.1)) {
		const text = `note ${below(100000)}`;
		machine((record) => (record.note = text));
	}
	if (chance(0.08)) {
		machine((record) => {
			const [first] = record.open ?? [];
			if (first) record.apart = [...(record.apart ?? []), { driver: first.driver, id: first.id, mac: first.mac }];
		});
	}
	if (chance(0.03)) {
		const n = below(1000);
		acts.push((house) => {
			const record = house.machines[n % house.machines.length];
			house.machines = house.machines.filter((other) => other !== record);
		});
	}
	if (chance(0.15)) {
		const network = pick(["n1", "n2", "n3", "n4"]);
		const names = pick([true, false, null]);
		acts.push((house) => {
			const record = house.networks.find((other) => other.network === network);
			if (record) record.names = names;
		});
	}
	if (chance(0.12)) {
		const views = { lan: pick(VIEWS), overlay: pick(VIEWS) };
		acts.push((house) => (house.policy.views = { ...views }));
	}
	if (chance(0.06)) {
		const home = pick([HOME, HOME, HOME, "example.com.", null]);
		acts.push((house) => (house.policy.zone = home));
	}
	return (house) => acts.forEach((act) => act(house));
}

const answersOf = (entries) => {
	const out = new Map();
	for (const entry of entries) {
		const key = JSON.stringify([entry.zone, entry.name, entry.view]);
		if (!out.has(key)) out.set(key, new Set());
		out.get(key).add(entry.address);
	}
	return out;
};
const rowsAsAnswers = (rows) =>
	rows.filter((row) => !row.stray).flatMap((row) => row.records.map((address) => ({ ...row, address })));
const lines = (entries) => entries.map((e) => `${e.zone} ${e.name} ${e.view} ${e.address}`).sort();

/** What a client would have been told: the answers there now that the save takes away, said without `leaving`. */
function simple(rows, without, after) {
	const before = answersOf(without);
	const later = answersOf(after);
	return rowsAsAnswers(rows).filter((entry) => {
		const key = JSON.stringify([entry.zone, entry.name, entry.view]);
		if (later.get(key)?.has(entry.address)) return false;
		return Boolean(before.get(key)?.has(entry.address)) || (before.has(key) && !later.has(key));
	});
}

/** The device that has an address, said without `plan`. */
function holder(devices, address) {
	const holding = devices.filter((d) => d.addresses.some((a) => a.value === address));
	const rank = (d) => [d.missing.since ? 1 : 0, d.online ? 0 : 1];
	return holding.sort((a, b) => {
		const [x, y] = [rank(a), rank(b)];
		const when = a.missing.since ? b.missing.since?.localeCompare(a.missing.since) : b.seen.localeCompare(a.seen);
		return x[0] - y[0] || x[1] - y[1] || when || a.driver.localeCompare(b.driver) || a.id.localeCompare(b.id);
	})[0];
}

const isDevice = (stored, row) => (stored.mac && row.mac ? stored.mac === row.mac : stored.driver === row.driver && stored.id === row.id);

/** Every broken rule of the store after a round, as text. */
function broken(world, result, devices) {
	const out = [];
	const rows = rowsAsAnswers(world.rows());
	if (!isDeepStrictEqual(lines(rows), lines(result.serves))) out.push("the rows are not what is served");
	const owners = new Map();
	const { policy, machines, networks } = world.records;
	for (const entry of result.serves) {
		const key = `${entry.name} ${entry.view}`;
		if (owners.has(key) && owners.get(key) !== entry.machine) out.push(`two machines at ${key}`);
		owners.set(key, entry.machine);
		const record = machines.find((other) => other.id === entry.machine);
		if (!record) {
			out.push(`no record for ${key}`);
			continue;
		}
		if (record.hidden) out.push(`a row of a hidden one: ${key}`);
		if ((record.open ?? []).some((open) => open.because === "hidden")) out.push(`a row of a waiting one: ${key}`);
		if (world.views.outside.includes(entry.view) || !Object.values(policy.views).includes(entry.view)) out.push(`a row in ${entry.view}`);
		if (!isPrivate(entry.address)) out.push(`a public address at ${key}`);
		const first = holder(devices, entry.address);
		if (first && !record.devices.some((d) => isDevice(d, first))) out.push(`${key} has another device's ${entry.address}`);
		const own = devices.filter(
			(d) => record.devices.some((s) => isDevice(s, d)) && d.addresses.some((a) => a.value === entry.address)
		);
		if (!own.length) continue;
		if (own.every((d) => d.guest === true)) out.push(`a guest at ${key}`);
		const off = (d) => {
			const network = d.addresses.find((a) => a.value === entry.address).network;
			if (d.place === "overlay" || !world.known || network === undefined) return false;
			const names = networks.find((n) => n.network === network)?.names;
			// the source's word as it really is, not as the records have it
			return !(names ?? world.list.find((n) => n.id === network)?.purpose === "home");
		};
		if (own.every(off)) out.push(`a row in a network that is off: ${key}`);
	}
	return out;
}

async function simulate(faults = {}) {
	const problems = [];
	const houses = new Set();
	const person = [];
	let draws = 0;
	let joinedViews = 0;
	for (let number = 0; number < HOUSES; number++) {
		const roll = dice(number);
		const world = await createWorld({
			faults,
			zones: [
				zone(HOME, { hand: [{ id: "h-1", name: `router.${HOME}`, type: 1, view: null, records: ["10.0.10.1"] }] }),
				zone("example.com."),
				zone("example.net.", {
					hand: [{ id: "h-2", name: "example.net.", type: 15, view: null, records: ["10 mail.example.org."] }]
				})
			]
		});
		world.refused.set("nas-2.lan.example.com.", "CNAME_COEXISTENCE");
		const source = devicesOf(roll);
		houses.add(JSON.stringify(source.first));
		const hand = world.handRows();
		for (let step = 0; step <= ROUNDS; step++) {
			const where = `seed ${SEED}, house ${number}, round ${step}`;
			world.devices = step ? source.change() : source.first;
			if (step) {
				if (roll.chance(0.08)) world.known = !world.known;
				if (roll.chance(0.1)) {
					const i = roll.below(4);
					world.list[i] = { ...world.list[i], purpose: roll.pick(["home", "guest", "other", null]) };
				}
				if (roll.chance(0.05)) world.zones[2].faulty = !world.zones[2].faulty;
			}
			const edit = personOf(roll);
			const house = () => {
				const h = world.house();
				if (faults.first) {
					h.report.devices = h.report.devices.map((d) => ({ ...d, online: true, seen: DAY(1), missing: { since: null, days: d.missing.days } }));
				}
				if (faults.purpose) {
					h.report.networks.list = h.report.networks.list.map((n) => ({ ...n, purpose: n.purpose ?? "home" }));
				}
				return h;
			};
			const now = house();
			const without = await world.plan(undefined, house());
			const edited = house();
			edit(edited);
			const result = await world.plan(undefined, edited);

			const { leaving } = await import("../src/lib/leaving.mjs");
			const goes = leaving({ rows: now.rows, before: without.serves, after: result.serves });
			const expected = lines(simple(now.rows, without.serves, result.serves));
			if (!isDeepStrictEqual(lines(goes), [...new Set(expected)])) problems.push(`${where}: leaving disagrees`);

			const views = !isDeepStrictEqual(edited.policy.views, edited.stored.policy.views);
			if (faults.gone && views) result.rows.gone = [];
			try {
				world.apply(result);
			} catch (error) {
				problems.push(`${where}: ${error.message}`);
				break;
			}

			for (const problem of broken(world, result, world.devices)) problems.push(`${where}: ${problem}`);
			if (!isDeepStrictEqual(world.handRows(), hand)) problems.push(`${where}: a record by hand changed`);

			// a person's fields are what the person set
			const joined = edited.machines.some((record) => !world.records.machines.some((other) => other.id === record.id));
			for (const record of world.records.machines) {
				const set = edited.machines.find((other) => other.id === record.id);
				for (const field of PERSON) {
					const value = record[field] ?? UNSET[field];
					const meant = set?.[field] ?? UNSET[field];
					if (!joined && !isDeepStrictEqual(value, meant)) problems.push(`${where}: ${field} of ${record.id} is not as set`);
				}
			}
			for (const note of edited.machines.map((record) => record.note).filter(Boolean)) {
				if (!world.records.machines.some((record) => record.note?.includes(note))) problems.push(`${where}: lost ${note}`);
			}

			let again = await world.plan(undefined, house());
			const shared = edited.policy.views.lan === edited.policy.views.overlay;
			if (!quiet(again) && shared && views) {
				// a row then counts for both places (rule 15), so a lost device's extra name without overlay gets
				// its Tailscale address in the next round; the one after that has to be quiet
				world.apply(again);
				for (const problem of broken(world, again, world.devices)) problems.push(`${where}, joined views: ${problem}`);
				joinedViews++;
				again = await world.plan(undefined, house());
			}
			if (!quiet(again)) problems.push(`${where}: a second round changes something`);
			// what a round without an edit saves of a person's
			const merged = again.machines.remove.length > 0;
			const plain = await world.plan(undefined, house());
			for (const save of [...without.machines.save, ...plain.machines.save]) {
				const fields = PERSON.filter((field) => field in save.fields);
				if (fields.length && !merged && !without.machines.remove.length) person.push(`${where}: the sync writes ${fields}`);
			}
			if (problems.length && Object.keys(faults).length) return { problems, houses, person, draws, joinedViews };
		}
		draws += roll.count.draws;
	}
	return { problems, houses, person, draws, joinedViews };
}

let kept;
const run = () => (kept ??= simulate());

describe("plan in seeded houses", () => {
	it("row 36: the rules hold after every round", async () => {
		const { problems, houses, draws, joinedViews } = await run();
		console.log(`row 36: seed ${SEED}, ${houses.size} different houses of ${HOUSES}, ${draws} draws`);
		console.log(`row 36: ${joinedViews} rounds needed a second sync after the views became one`);
		expect(problems.slice(0, 20)).toEqual([]);
		expect(houses.size).toBe(HOUSES);
		// mulberry32 takes 2^32 draws before its state comes round again
		expect(draws).toBeLessThan(2 ** 32);
	}, 600000);

	it("row 34: the sync writes none of a person's fields", async () => {
		const { person } = await run();
		expect(person.slice(0, 20)).toEqual([]);
	}, 600000);

	it("row 36: the run finds its four planted faults", async () => {
		for (const fault of ["first", "gone", "purpose", "hand"]) {
			const { problems } = await simulate({ [fault]: true });
			console.log(`row 36: fault ${fault}: ${problems[0]}`);
			expect(problems.length, fault).toBeGreaterThan(0);
		}
	}, 600000);

	it("time: published for 300 devices with two addresses each", async () => {
		const world = await createWorld();
		world.devices = Array.from({ length: 300 }, (ignored, i) => {
			// the documentation range has 256 addresses; the rest are made-up ones
			const address = i < 256 ? mac(i) : made(i - 256);
			return {
				...lan(`c-${i}`, { mac: address, reported: `box-${i}x` }),
				addresses: [
					{ value: `10.0.${10 + Math.floor(i / 250)}.${(i % 250) + 1}`, network: "n1" },
					{ value: `fd00:10::${(i + 1).toString(16)}`, network: "n1" }
				]
			};
		});
		await world.sync();
		const { toMachine } = await import("../src/lib/stored.mjs");
		const { published } = await import("../src/lib/published.mjs");
		const house = world.house();
		const machines = house.machines.map(toMachine);
		expect(machines).toHaveLength(300);
		const options = { devices: house.report.devices, networks: { known: true, names: { n1: true } }, keep: 7 };
		const start = performance.now();
		let rows = 0;
		for (const machine of machines) rows += published(machine, { ...options, before: house.before[machine.id] }).rows.length;
		const took = performance.now() - start;
		console.log(`time: published, 300 devices: ${took.toFixed(1)} ms, ${rows} rows`);
		expect(rows).toBe(600);
		expect(took).toBeLessThan(500);
	}, 120000);
});
