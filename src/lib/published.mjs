/*
 * Which rows of a machine may be answered, and why not (docs/machines.md, "Names"). A pure function: it reads
 * what `claim` stored and never works a name, a device or a question out again.
 */

import { matches, recognise, waits } from "./claim.mjs";
import { namesOf } from "./name.mjs";

const compare = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
const silent = (code) => ({ rows: [], why: [{ code }] });

/**
 * @param {object} machine - as `claim` stored it
 * @param {object} options
 * @param {object[]} options.devices - the reported rows
 * @param {{ known: boolean, names?: Record<string, boolean> }} options.networks - which networks give names
 * @param {Record<string, { driver: string, id: string, place?: string, mac?: string }>} [options.taken] - the reported
 *   row of the device that has an address now
 * @param {number} options.keep - how many days a missing device keeps its rows
 * @param {{ place: string, address: string }[]} [options.before] - the addresses that have a row now
 * @returns {{ rows: { name: string, place: string, address: string }[], why: object[] }}
 */
export function published(machine, { devices, networks, taken = {}, keep, before = [] }) {
	if (machine.hidden) return silent("hidden");
	if (waits(machine)) return silent("same-open");
	if (!machine.name.held) return silent("name-empty");

	const found = recognise(machine, devices);

	/** Has another device this address now? */
	const moved = (value) => Object.hasOwn(taken, value) && !found.some(({ stored }) => matches(stored, taken[value]));

	/** Why this address gets no row, or null. */
	function refusal(row, { value, network }, guest) {
		if (moved(value)) return "address-moved";
		if ((row.missing?.days ?? 0) > keep) return "gone";
		if (guest) return "guest";
		if (row.place === "overlay") return null;
		if (networks.known) {
			if (network === null) return "network-none";
			if (network !== undefined && Object.hasOwn(networks.names, network)) return networks.names[network] ? null : "network-off";
		}
		// the network can't be told: what is there stays, nothing is new
		return before.some((old) => old.place === row.place && old.address === value) ? null : "network-unknown";
	}

	const places = new Map();
	const why = new Map();
	const say = (code) => why.set(JSON.stringify([code]), { code });
	const keepAt = (place, address) => places.set(JSON.stringify([place, address]), { place, address });
	const drop = (code, place, address) => why.set(JSON.stringify([code, JSON.stringify([place, address])]), { code, place, address });

	const reported = found.flatMap(({ rows }) => rows);
	// the places where the list has lost every device the machine has; with none left at all, both
	const seen = new Set(reported.map((row) => row.place));
	const had = found.map(({ stored }) => (stored.mac ? "lan" : "overlay"));
	const lost = new Set(seen.size ? had.filter((place) => !seen.has(place)) : ["lan", "overlay"]);
	if (lost.size) {
		say("not-reported");
		// what is there stays; on a view both places share, an address is listed under both and may be an old one of
		// the device that is still reported
		const doubtful = (value) => before.some((other) => other.address === value && !lost.has(other.place));
		for (const old of before) {
			if (doubtful(old.address)) continue;
			if (moved(old.address)) drop("address-moved", old.place, old.address);
			else keepAt(old.place, old.address);
		}
	}
	if (reported.length && !reported.some((row) => row.addresses.length)) say("no-address");

	for (const { rows } of found) {
		const guest = rows.some((row) => row.guest === true);
		for (const row of rows) {
			for (const address of row.addresses) {
				const code = refusal(row, address, guest);
				if (code) drop(code, row.place, address.value);
				else keepAt(row.place, address.value);
			}
		}
	}

	const names = [...new Set(namesOf(machine.name))].sort(compare);
	const sorted = [...places.keys()].sort(compare).map((at) => places.get(at));
	return {
		rows: names.flatMap((name) => sorted.map((at) => ({ name, ...at }))),
		why: [...why.keys()].sort(compare).map((at) => why.get(at))
	};
}
