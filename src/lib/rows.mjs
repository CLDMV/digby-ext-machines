/*
 * How a published name becomes a record in zones, and back. Pure functions: data in, data out.
 */

import { dotted, fold, full, namesOf } from "./name.mjs";

const PLACES = ["lan", "overlay"];
const A = 1;
const AAAA = 28;
const compare = (a, b) => (a < b ? -1 : a > b ? 1 : 0);

/**
 * The view for each place, or why there is none. `outside` names the views strangers can get into; without that
 * list every view counts as one.
 * @param {{ views: { lan: string, overlay: string } }} policy
 * @param {{ views: { name: string }[], outside?: string[] }} views
 */
export function targets(policy, views) {
	const listed = new Set(views.views.map((view) => view.name));
	const outside = Array.isArray(views.outside) ? views.outside : null;
	return Object.fromEntries(
		PLACES.map((place) => {
			const view = policy.views[place];
			if (!listed.has(view)) return [place, { code: "view-missing" }];
			if (!outside || outside.includes(view)) return [place, { code: "view-outside" }];
			return [place, { view }];
		})
	);
}

/** What makes a record the one it is: its name, type and view. */
export const keyOf = (record) => JSON.stringify([fold(record.name), record.type, record.view]);

/**
 * Where a published entry goes: the target of its place, or null when it stays out of that place. An entry for
 * Tailscale can say no.
 */
export const aimOf = (entry, aims) => (entry.place === "overlay" && entry.overlay === false ? null : aims[entry.place]);

/**
 * Published rows as records: one per name, type and view, with all its addresses, sorted.
 * @param {{ name: string, place: string, address: string, overlay?: boolean, machine?: string, kept?: boolean,
 *   turns?: boolean }[]} names - `overlay: false` keeps an entry out of the view for Tailscale
 * @param {ReturnType<typeof targets>} aims
 * @param {string | null} zone - the home domain; without one there are no records
 * @returns {object[]} the records, each also with `addresses: [{ address, machine, kept }]` and `turns`
 */
export function wanted(names, aims, zone) {
	if (!zone) return [];
	const records = new Map();
	for (const entry of names) {
		const aim = aimOf(entry, aims);
		if (!aim?.view) continue;
		const name = full(entry.name, zone);
		const type = entry.address.includes(":") ? AAAA : A;
		const key = keyOf({ name, type, view: aim.view });
		if (!records.has(key)) records.set(key, { name, type, view: aim.view, ttl: 60, source: "machines", addresses: [], turns: false });
		const record = records.get(key);
		record.turns ||= entry.turns === true;
		const there = record.addresses.find((other) => other.address === entry.address);
		// on a view both places share, a lost device's address is listed under both, and one of the two says it was
		// kept; nothing tells a LAN address from a Tailscale one then, so both count
		if (there) there.kept ||= entry.kept === true;
		else record.addresses.push({ address: entry.address, machine: entry.machine, kept: entry.kept === true });
	}
	return [...records.keys()].sort(compare).map((key) => {
		const record = records.get(key);
		record.addresses.sort((a, b) => compare(a.address, b.address));
		record.records = record.addresses.map((entry) => entry.address);
		return record;
	});
}

/**
 * Which addresses of each machine have a row now, from the rows at the names its record has. Everything is taken
 * as it is stored: the home domain, the views and the names.
 * @param {object[]} rows - zones' rows with the source `machines`
 * @param {{ machines: object[], policy: object | null }} stored
 * @returns {Record<string, { place: string, address: string }[]>}
 */
export function before(rows, { machines, policy }) {
	const home = policy?.zone ?? null;
	const out = {};
	if (!policy) return out;
	for (const machine of machines) {
		const names = new Set(
			namesOf(machine.name)
				.filter((name) => home || dotted(name))
				.map((name) => full(name, home))
		);
		const places = new Map();
		for (const row of rows) {
			if ((row.type !== A && row.type !== AAAA) || !names.has(fold(row.name))) continue;
			for (const place of PLACES) {
				if (policy.views[place] !== row.view) continue;
				for (const address of row.records) places.set(JSON.stringify([place, address]), { place, address });
			}
		}
		if (places.size) out[machine.id] = [...places.keys()].sort(compare).map((key) => places.get(key));
	}
	return out;
}
