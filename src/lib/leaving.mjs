/*
 * Which answers does a save take away? A pure function: it compares what zones gives out now with what would be
 * given out without and with the save.
 */

import { fold } from "./name.mjs";

const compare = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
const placeKey = (entry) => JSON.stringify([fold(entry.zone), fold(entry.name), entry.view]);
const answerKey = (entry, address) => JSON.stringify([placeKey(entry), address]);

/**
 * @param {object} options
 * @param {object[]} options.rows - zones' rows with the source `machines`, as they are now
 * @param {{ zone: string, name: string, view: string, address: string }[]} options.before - `serves` without the save
 * @param {{ zone: string, name: string, view: string, address: string }[]} options.after - `serves` with the save
 * @returns {{ zone: string, name: string, view: string, address: string }[]} the answers that go
 */
export function leaving({ rows, before, after }) {
	const without = new Set(before.map((entry) => answerKey(entry, entry.address)));
	const stays = new Set(after.map((entry) => answerKey(entry, entry.address)));
	const had = new Set(before.map(placeKey));
	const has = new Set(after.map(placeKey));
	const out = new Map();
	for (const row of rows) {
		if (row.stray) continue;
		const place = placeKey(row);
		for (const address of row.records) {
			const key = answerKey(row, address);
			if (stays.has(key)) continue;
			// an address that is only out of date while its name stays is the sync's business
			if (without.has(key) || (had.has(place) && !has.has(place))) out.set(key, { zone: row.zone, name: row.name, view: row.view, address });
		}
	}
	return [...out.keys()].sort(compare).map((key) => out.get(key));
}
