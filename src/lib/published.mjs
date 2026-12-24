/*
 * Which rows of a machine may be answered, and why not (docs/machines.md, "Names"). A pure function: it reads
 * what `claim` stored and never works a name, a device or a question out again.
 */

import { recognise, waits } from "./claim.mjs";
import { namesOf } from "./name.mjs";

const compare = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
const silent = (code) => ({ rows: [], why: [{ code }] });

/**
 * @param {object} machine - as `claim` stored it
 * @param {object} options
 * @param {object[]} options.devices - the reported rows
 * @param {{ known: boolean, names?: Record<string, boolean> }} options.networks - which networks give names
 * @param {Record<string, { driver: string, id: string }>} [options.taken] - which device has an address now
 * @param {number} options.keep - how many days a missing device keeps its rows
 * @param {{ place: string, address: string }[]} [options.before] - the addresses that have a row now
 * @returns {{ rows: { name: string, place: string, address: string }[], why: object[] }}
 */
export function published(machine, { devices, networks, taken = {}, keep, before = [] }) {
	if (machine.hidden) return silent("hidden");
	if (waits(machine)) return silent("same-open");
	if (!machine.name.held) return silent("name-empty");

	const found = recognise(machine, devices);
	const id = (device) => JSON.stringify([device.driver, device.id]);
	const own = new Set(found.flatMap(({ stored, rows }) => [stored, ...rows]).map(id));

	/** Has another device this address now? */
	const moved = (value) => Object.hasOwn(taken, value) && !own.has(id(taken[value]));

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
	if (!reported.length) {
		// the list has lost the device: what is there stays
		say("not-reported");
		for (const old of before) {
			if (moved(old.address)) drop("address-moved", old.place, old.address);
			else keepAt(old.place, old.address);
		}
	} else if (!reported.some((row) => row.addresses.length)) say("no-address");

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
