/*
 * What a text looks like as a name, and whether a device may call itself that (docs/machines.md, "Names").
 * Pure functions: text in, text out.
 */

/** Letters that don't fall apart into a base letter and an accent. */
const LETTERS = { ß: "ss", ø: "o", ł: "l", æ: "ae", œ: "oe", đ: "d", ð: "d", þ: "th" };
const SPECIAL = new RegExp(`[${Object.keys(LETTERS).join("")}]`, "g");

/** Names a device can't give itself; `ns` with a number is one too. */
const FIXED = new Set([
	"wpad",
	"isatap",
	"localhost",
	"localdomain",
	"gateway",
	"router",
	"dns",
	"ns",
	"www",
	"mail",
	"smtp",
	"imap",
	"autodiscover",
	"autoconfig",
	"digby"
]);
const NUMBERED_NS = /^ns-?[0-9]+$/;

/**
 * A text as a name: a-z, 0-9 and single hyphens.
 * @param {unknown} text
 * @param {{ limit: number }} options - the longest label
 * @returns {string | null} null when nothing is left, or for anything but text
 */
export function safe(text, { limit }) {
	if (typeof text !== "string") return null;
	const name = text
		.normalize("NFKD")
		.toLowerCase()
		.normalize("NFKD")
		.replace(/\p{M}/gu, "")
		.replace(SPECIAL, (letter) => LETTERS[letter])
		.replace(/['‘’ʼ]/g, "")
		.replace(/[^a-z0-9]+/g, "-")
		.slice(0, limit)
		.replace(/^-+|-+$/g, "");
	return name || null;
}

/**
 * May a device not call itself this? Holds for given and reported names, never for typed ones.
 * @param {string} name - a safe name
 * @param {string[]} [refuse] - further names, such as the first label of the server's own address
 * @returns {boolean}
 */
export function refused(name, refuse = []) {
	return FIXED.has(name) || NUMBERED_NS.test(name) || refuse.some((other) => String(other).toLowerCase() === name);
}

/**
 * A name an administrator types. It is taken as it is or not at all.
 * @param {unknown} text
 * @param {{ limit: number }} options
 * @returns {{ name: string } | { name: null, suggestion: string | null }}
 */
export function typed(text, { limit }) {
	const name = safe(text, { limit });
	return name !== null && name === text ? { name } : { name: null, suggestion: name };
}
