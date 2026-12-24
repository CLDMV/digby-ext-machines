/*
 * Which rows of a machine may be answered, and why not (docs/machines.md, "Names"). A pure function: it reads
 * what `claim` stored and never works a name, a device or a question out again.
 */

import { recognise, waits } from "./claim.mjs";

const compare = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
const silent = (code) => ({ rows: [], why: [{ code }] });

/**
 * @param {object} machine - as `claim` stored it
 * @param {object} options
 * @param {object[]} options.devices - the reported rows
 * @param {{ known: boolean, names?: Record<string, boolean> }} options.networks - which networks give names
 * @param {Record<string, { driver: string, id: string }>} [options.taken] - which device has an address now
 * @param {number} options.keep - how many days a missing device keeps its rows
 * @param {{ name: string, place: string, address: string }[]} [options.before] - the rows that are there now
 * @returns {{ rows: { name: string, place: string, address: string }[], why: object[] }}
 */
export function published(machine, { devices, networks, taken = {}, keep, before = [] }) {
	if (machine.hidden) return silent("hidden");
	if (waits(machine)) return silent("same-open");
	if (!machine.name.held) return silent("name-empty");

	const found = recognise(machine, devices);
	const id = (device) => JSON.stringify([device.driver, device.id]);
	const own = new Set(found.flatMap(({ stored, rows }) => [stored, ...rows]).map(id));

	/** Why this address gets no row, or null. */
	function refusal(row, { value, network }, guest) {
		if (Object.hasOwn(taken, value) && !own.has(id(taken[value]))) return "address-moved";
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
	for (const { rows } of found) {
		const guest = rows.some((row) => row.guest === true);
		for (const row of rows) {
			for (const address of row.addresses) {
				const code = refusal(row, address, guest);
				const at = JSON.stringify([row.place, address.value]);
				if (code) why.set(JSON.stringify([code, at]), { code, place: row.place, address: address.value });
				else places.set(at, { place: row.place, address: address.value });
			}
		}
	}

	const aliases = machine.aliases.filter((alias) => !machine.name.taken?.includes(alias));
	const names = [...new Set([machine.name.held, ...aliases])].sort(compare);
	const sorted = [...places.keys()].sort(compare).map((at) => places.get(at));
	return {
		rows: names.flatMap((name) => sorted.map((at) => ({ name, ...at }))),
		why: [...why.keys()].sort(compare).map((at) => why.get(at))
	};
}
