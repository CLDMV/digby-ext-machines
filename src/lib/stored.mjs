/*
 * What of a stored record is a person's and what is the sync's, what becomes of a person's fields when two
 * records become one, and whether a network gives names. Pure functions: data in, data out.
 */

import { sameDevice } from "./claim.mjs";
import { fold } from "./name.mjs";

/** The fields of a `machine` that a person decides, and the fields the sync writes. No field is in both. */
export const PERSON = Object.freeze(["typed", "hidden", "aliases", "apart", "note"]);
export const SYNC = Object.freeze(["devices", "name", "open"]);
const UNSET = { typed: null, hidden: false, aliases: [], apart: [], note: "" };

/** The `machine-policy` before anybody has chosen anything. */
export const POLICY = Object.freeze({
	key: "policy",
	zone: null,
	views: Object.freeze({ lan: "lan", overlay: "tailnet" }),
	keep: Object.freeze({ days: 7 })
});

/** A field of a `machine` record as it counts: one that isn't there has its default. */
export function fieldOf(record, field) {
	return record?.[field] ?? UNSET[field] ?? null;
}

/** A stored `machine` record as `claim` takes it. */
export function toMachine(record) {
	const name = record.name ?? {};
	return {
		id: record.id,
		devices: record.devices ?? [],
		name: {
			custom: fieldOf(record, "typed"),
			held: name.held ?? null,
			since: name.since ?? null,
			wish: name.wish ?? null,
			extra: [...(name.extra ?? [])]
		},
		same: { no: fieldOf(record, "apart"), open: record.open ?? [] },
		aliases: fieldOf(record, "aliases").map((alias) => alias.name),
		hidden: fieldOf(record, "hidden") === true
	};
}

/** Only the sync's fields of a machine as `claim` answered it. */
export function toFields(machine) {
	const { held, since, wish, extra } = machine.name;
	return {
		devices: structuredClone(machine.devices),
		name: { held: held ?? null, since: since ?? null, wish: structuredClone(wish ?? null), extra: [...(extra ?? [])] },
		open: structuredClone(machine.same.open)
	};
}

const person = (record) => Object.fromEntries(PERSON.map((field) => [field, structuredClone(fieldOf(record, field))]));

/**
 * The person's fields of the one machine that is left of two.
 * @param {object} into - the record that stays
 * @param {object} from - the record that goes
 */
export function joined(into, from) {
	const a = person(into);
	const b = person(from);
	const aliases = [...a.aliases];
	for (const alias of b.aliases) if (!aliases.some((other) => fold(other.name) === fold(alias.name))) aliases.push(alias);
	const apart = [...a.apart];
	for (const device of b.apart) if (!apart.some((other) => sameDevice(other, device))) apart.push(device);
	return {
		typed: a.typed ?? b.typed,
		hidden: a.hidden || b.hidden,
		aliases,
		apart,
		note: [a.note, b.note].filter(Boolean).join("\n")
	};
}

/** Does a network give names? A person's answer wins over what the source says of the network. */
export function gives(network) {
	return network.names ?? network.purpose === "home";
}
