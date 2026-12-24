/*
 * May a record be written this way? It lists what may be written; everything else is the intent's. A pure
 * function.
 */

import { equal } from "./equal.mjs";
import { fieldOf, PERSON, SYNC } from "./stored.mjs";

const SHAPE = {
	machine: [...PERSON, ...SYNC],
	"machine-network": ["network", "names", "purpose"],
	"machine-policy": ["key", "zone", "views", "keep"]
};
/** The intent that does what a plain write may not. */
const INTENT = {
	machine: { typed: "rename", hidden: "hide", aliases: "aliases", apart: "same", devices: "same", name: "rename", open: "same" },
	"machine-network": "names",
	"machine-policy": "change"
};
const OWN_OPS = ["create", "update", "delete"];
/** What anybody may write, by type: a note, and showing a device again. Neither takes a name away. */
const OPEN = { machine: { note: () => true, hidden: (value) => value === false } };

const refuse = (use) => ({ code: "use-intent", use: use ?? null });
const intent = (type, field) => {
	const uses = INTENT[type] ?? {};
	if (typeof uses === "string") return uses;
	return Object.hasOwn(uses, field) ? uses[field] : null;
};

/**
 * @param {string} type - the record type
 * @param {{ op: string, fields?: object }} mutation
 * @param {object | null} current - the record as it is stored
 * @param {boolean} own - is the writer this extension itself
 * @returns {{ fields: object } | { code: "use-intent", use: string | null }}
 */
export function allowed(type, { op, fields = {} }, current, own) {
	const shape = SHAPE[type] ?? [];
	if (own === true) {
		if (!OWN_OPS.includes(op) || Object.keys(fields).some((field) => !shape.includes(field))) return refuse(null);
		return { fields };
	}
	if (op !== "update") {
		if (op === "delete" && type === "machine") return refuse("remove");
		return refuse(intent(type));
	}
	// what counts is the change: a restored version sends the whole record
	const changed = Object.keys(fields).filter((field) => !equal(fieldOf(fields, field), fieldOf(current, field)));
	// its own entries only: `constructor` and the like are no listed fields
	const open = OPEN[type] ?? {};
	const refused = changed.filter((field) => !(Object.hasOwn(open, field) && open[field](fieldOf(fields, field))));
	if (refused.length) {
		const first = shape.find((field) => refused.includes(field)) ?? refused[0];
		return refuse(intent(type, first));
	}
	return { fields: Object.fromEntries(changed.map((field) => [field, fields[field]])) };
}
