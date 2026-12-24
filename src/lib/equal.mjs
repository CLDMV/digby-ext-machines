/*
 * Are two stored values the same value? A field that isn't there, `undefined` and `null` are one; the order of
 * the keys of an object doesn't count, the order of a list does.
 */

export function equal(a, b) {
	if (a === b) return true;
	if ((a ?? null) === null || (b ?? null) === null) return (a ?? null) === (b ?? null);
	if (typeof a !== "object" || typeof b !== "object" || Array.isArray(a) !== Array.isArray(b)) return false;
	if (Array.isArray(a)) return a.length === b.length && a.every((value, i) => equal(value, b[i]));
	return [...new Set([...Object.keys(a), ...Object.keys(b)])].every((key) => equal(a[key], b[key]));
}
