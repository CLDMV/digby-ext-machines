/*
 * Which stored device a reported one is, which name each machine gets, and why not (docs/machines.md, "Names").
 * The only place that decides a name. Pure functions: data in, data out; the caller hands in the time.
 */

import { refused, safe, typed } from "./name.mjs";

/** Every reason `claim` and `published` can give. */
export const codes = Object.freeze([
	"name-empty",
	"name-refused",
	"name-numbered",
	"name-taken",
	"same-open",
	"hidden",
	"guest",
	"network-off",
	"network-unknown",
	"network-none",
	"address-moved",
	"gone",
	"no-mac",
	"not-reported",
	"no-address"
]);

const STEPS = { reported: 1, given: 2, typed: 3 };
const compare = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
const byText = (a, b) => compare(JSON.stringify(a), JSON.stringify(b));
const byId = (a, b) => compare(a.driver, b.driver) || compare(a.id, b.id) || compare(a.mac ?? "", b.mac ?? "");
/** LAN devices first, then by driver and id. */
const byPlace = (a, b) => (a.mac ? 0 : 1) - (b.mac ? 0 : 1) || byId(a, b);

/* Which device is this */

function macKey(mac) {
	if (typeof mac !== "string") return null;
	const hex = mac.toLowerCase().replace(/[\s:.-]/g, "");
	return /^[0-9a-f]{12}$/.test(hex) ? hex.match(/../g).join(":") : null;
}
/** A device as `same` and the asks name it. Only a stored device or a `lan` row carries a MAC. */
const ref = (device) => ({ driver: device.driver, id: device.id, mac: device.place === "overlay" ? null : macKey(device.mac) });
const key = (device) => ref(device).mac ?? JSON.stringify([device.driver, device.id]);
/** Do two device entries or rows name one device? */
export const sameDevice = (a, b) => key(a) === key(b);
const madeUp = (mac) => (parseInt(mac.slice(0, 2), 16) & 2) !== 0;
const bare = (row) => row.place !== "overlay" && !macKey(row.mac);

/** Is this reported row that stored device? A `lan` row without a MAC is known by driver and id only. */
export function matches(stored, row) {
	if (bare(row)) return Boolean(macKey(stored.mac)) && stored.driver === row.driver && stored.id === row.id;
	return sameDevice(stored, row);
}

/**
 * The reported rows of each device of a machine.
 * @returns {{ stored: object, rows: object[] }[]}
 */
export function recognise(machine, devices) {
	return machine.devices.map((stored) => ({ stored, rows: devices.filter((row) => matches(stored, row)) }));
}

/** Does this machine wait for "Same device?" about a hidden one? */
export function waits(machine) {
	return !machine.hidden && machine.same.open.some((entry) => entry.because === "hidden");
}

/** Rows with one MAC are one device: the addresses of all, the rest from the lower driver and id. */
function joined(devices) {
	const groups = new Map();
	for (const row of devices) {
		if (bare(row)) continue;
		if (!groups.has(key(row))) groups.set(key(row), []);
		groups.get(key(row)).push(row);
	}
	const out = new Map();
	for (const [id, rows] of groups) {
		rows.sort((a, b) => byId(a, b) || byText(a, b));
		out.set(id, {
			...rows[0],
			first: rows.map((row) => row.first).filter(Boolean).sort()[0] ?? null,
			addresses: rows.flatMap((row) => row.addresses),
			// of the rows still there: what a hint may point to
			current: rows.filter((row) => !row.missing?.since).flatMap((row) => row.addresses),
			missing: rows.map((row) => row.missing).sort((a, b) => (a?.days ?? 0) - (b?.days ?? 0))[0]
		});
	}
	return out;
}

/* What is stored about a pair */

const said = (machine, device) => machine.same.no.some((entry) => sameDevice(entry, device));
const noBetween = (a, b) => b.devices.some((device) => said(a, device)) || a.devices.some((device) => said(b, device));
/** An open question about a hidden device outweighs any other about the same device. */
function note(open, entry) {
	const old = open.find((other) => sameDevice(other, entry));
	if (!old) open.push(entry);
	else if (entry.because === "hidden") old.because = "hidden";
}

const safeNames = (device) => [device.from.given, device.from.reported].filter(Boolean);
const fresh = (machine) => !machine.name.held && !machine.name.since;
/** Holds nothing it gave itself or was given: what a waiting newcomer stays, even with a typed name. */
const unnamed = (machine) => !machine.name.held || Boolean(machine.name.custom) || machine.name.wish.step === "typed";

/** Keeps the open questions current and lets a newcomer with a hidden device's name wait. */
function doubts(all) {
	// a newcomer that waits takes on further hidden namesakes, though it may hold a typed name; one that was
	// there before waits only for what it was asked about (rule 6)
	const waited = new Set(all.filter(waits));
	for (const m of all) {
		const open = [];
		for (const entry of m.same.open) {
			const other = all.find((machine) => machine.devices.some((device) => sameDevice(device, entry)));
			if (!other || other === m || said(m, entry)) continue;
			// every open question turns with the other one: hidden with it, `private` once it is shown again
			let because = entry.because;
			if (other.hidden) because = "hidden";
			else if (because === "hidden") because = "private";
			note(open, { ...ref(other.devices.find((device) => sameDevice(device, entry))), because });
		}
		m.same.open = open;
	}
	// and whoever starts to wait in this round, or the next round would add what this one left out
	for (const m of all.filter(waits)) waited.add(m);
	for (const m of all) {
		if (m.hidden || (!fresh(m) && !(waited.has(m) && unnamed(m)))) continue;
		const mine = m.devices.flatMap(safeNames);
		for (const other of all) {
			if (other === m || !other.hidden) continue;
			for (const device of other.devices) {
				if (safeNames(device).some((name) => mine.includes(name)) && !said(m, device)) {
					note(m.same.open, { ...ref(device), because: "hidden" });
				}
			}
		}
	}
}

/**
 * @returns the machines after the round, what was folded into what, the open questions and the reasons
 */
export function claim({ machines, devices, refuse = [], limit, now }) {
	const usable = (name) => Boolean(name) && !refused(name, refuse);
	const seen = joined(devices);
	/** stored device -> its reported row */
	const rowFor = new Map();
	const all = machines.map((machine) => structuredClone(machine));
	const found = new Set();

	for (const m of all) {
		if (m.name.held && !m.name.wish) m.name.wish = { step: "reported", name: m.name.held };
		for (const d of m.devices) {
			d.mac = macKey(d.mac);
			const row = seen.get(key(d));
			if (!row) continue;
			found.add(key(d));
			rowFor.set(d, row);
			d.driver = row.driver;
			d.id = row.id;
			d.from = {
				given: safe(row.name.given, { limit }) ?? d.from.given,
				reported: safe(row.name.reported, { limit }) ?? d.from.reported
			};
		}
	}
	for (const [id, row] of seen) {
		if (found.has(id)) continue;
		const d = { ...ref(row), from: { given: safe(row.name.given, { limit }), reported: safe(row.name.reported, { limit }) } };
		rowFor.set(d, row);
		all.push({
			id: null,
			devices: [d],
			name: { custom: null, held: null, since: null, wish: null },
			same: { no: [], open: [] },
			aliases: [],
			hidden: false
		});
	}
	for (const m of all) m.devices.sort(byPlace);

	/** Own before shared, then the one seen first, then the lower driver and id. */
	const order = (m) => {
		const rows = m.devices.map((d) => rowFor.get(d)).filter(Boolean);
		const low = [...m.devices].sort(byId)[0];
		return [
			rows.length && rows.every((row) => row.shared) ? 1 : 0,
			rows.map((row) => row.first).filter(Boolean).sort()[0] ?? "￿",
			low.driver,
			low.id,
			low.mac ?? ""
		];
	};
	const byOrder = (a, b) => {
		const x = order(a);
		const y = order(b);
		for (let i = 0; i < x.length; i++) {
			const difference = compare(x[i], y[i]);
			if (difference) return difference;
		}
		return 0;
	};

	/** What this machine's name should be for now: the step and the wished name, or null. */
	function wanted(m) {
		const custom = typed(m.name.custom, { limit }).name;
		if (custom) return { step: "typed", name: custom };
		if (waits(m) && (!m.name.held || m.name.wish.step === "typed")) return null;
		const wish = m.name.held ? m.name.wish : null;
		const given = m.devices.map((d) => {
			const row = rowFor.get(d);
			if (row) return safe(row.name.given, { limit });
			// a device that isn't reported still has the given name its machine holds, or goes back to it from a typed one
			return wish?.step === "typed" || (wish?.step === "given" && wish.name === d.from.given) ? d.from.given : null;
		});
		const name = given.find(usable);
		if (name) return { step: "given", name };
		if (wish && wish.step !== "typed") return { step: "reported", name: wish.name };
		const reported = m.devices.map((d) => d.from.reported).find(usable);
		return reported ? { step: "reported", name: reported } : null;
	}

	/* linking a LAN and an overlay device */

	/** Every LAN and overlay device of two machines that could be one device. */
	function pairs() {
		const out = [];
		for (const L of all) {
			for (const O of all) {
				if (L === O || noBetween(L, O)) continue;
				for (const l of L.devices) {
					for (const o of O.devices) {
						if (!l.mac || o.mac || rowFor.get(o)?.shared) continue;
						const names = safeNames(o).filter(usable);
						if (safeNames(l).some((name) => names.includes(name))) out.push({ L, O, l, o });
					}
				}
			}
		}
		return out.sort((a, b) => byOrder(a.L, b.L) || byOrder(a.O, b.O) || byId(a.l, b.l) || byId(a.o, b.o));
	}
	/** What it holds, if anything, it holds from a reported name; a given one that is gone counts as one. */
	const reportedOnly = (m) => !m.name.held || m.name.wish.step === "reported" || (wanted(m)?.step ?? "reported") === "reported";
	const untouched = (m) => !m.hidden && !m.name.custom && m.aliases.length === 0 && reportedOnly(m);
	const freeFor = (m, other) =>
		!waits(m) || m.same.open.every((entry) => entry.because !== "hidden" || other.devices.some((d) => sameDevice(d, entry)));
	const hinted = (l, o) => {
		const lan = rowFor.get(l);
		const overlay = rowFor.get(o);
		if (!lan || !overlay) return false;
		const have = lan.current.map((address) => address.value.toLowerCase());
		return (overlay.hints?.addresses ?? []).some((address) => have.includes(address.toLowerCase()));
	};

	const merged = [];
	/** machine whose held name a join has already changed -> the name its record held */
	const carried = new Map();
	function fold(into, from) {
		into.devices.push(...from.devices);
		into.devices.sort(byPlace);
		into.hidden = into.hidden || from.hidden;
		for (const entry of from.same.no) if (!said(into, entry)) into.same.no.push(entry);
		for (const entry of from.same.open) note(into.same.open, entry);
		into.same.open = into.same.open.filter((entry) => !into.devices.some((d) => sameDevice(d, entry)));
		// the plain name the other one had comes along: the joined one needn't keep its number
		const wish = into.name.wish;
		if (wish && into.name.held !== wish.name && from.name.held === wish.name) {
			carried.set(into, into.name.held);
			into.name.held = wish.name;
		}
		into.name.since ??= from.name.since;
		if (into.id === null && from.id !== null) carried.set(into, from.name.held);
		if (into.id === null) into.id = from.id;
		else if (from.id !== null) merged.push({ from: from.id, into: into.id });
		all.splice(all.indexOf(from), 1);
	}

	doubts(all);
	const candidates = pairs();
	const single = (pair) =>
		candidates.every((other) => (other.L !== pair.L || other.O === pair.O) && (other.O !== pair.O || other.L === pair.L));
	// into hidden machines first, and look again after each one: a newcomer may have the name of what just joined
	const towardHidden = (pair) => Number(pair.L.hidden || pair.O.hidden);
	for (const pair of candidates.filter(single).sort((a, b) => towardHidden(b) - towardHidden(a))) {
		const { L, O, l, o } = pair;
		if (!all.includes(L) || !all.includes(O)) continue;
		if (L.devices.some((d) => !d.mac) || O.devices.some((d) => d.mac)) continue;
		if (!hinted(l, o) || !freeFor(L, O) || !freeFor(O, L)) continue;
		if (untouched(O)) fold(L, O);
		else if (untouched(L)) fold(O, L);
		doubts(all);
	}

	/* names */

	const newcomers = all.filter(fresh);
	const wants = new Map(all.map((m) => [m, wanted(m)]));
	const claims = [];
	for (const m of all) {
		for (const alias of m.aliases) {
			// one it already has is held like a name: a new claim of the same step doesn't take it (rule 11)
			const holder = Boolean(m.name.extra?.includes(alias));
			claims.push({ m, name: alias, rank: STEPS.typed, holder, alias: true });
		}
		const w = wants.get(m);
		if (!w) continue;
		const { held, wish } = m.name;
		const sameName = Boolean(held) && wish.name === w.name;
		// whether a held name still fits is a comparison of wishes, never of the text
		const fits = sameName && STEPS[w.step] <= STEPS[wish.step] && (w.step !== "typed" || held === w.name);
		const target = fits ? held : w.name;
		claims.push({ m, name: target, rank: STEPS[w.step], holder: held === target });
		// a typed name somebody else has, or a higher step for the same name: what is held stays
		if (held && held !== target && (w.step === "typed" || sameName)) {
			claims.push({ m, name: held, rank: Math.min(STEPS[wish.step], STEPS[w.step] - 0.5), holder: true, fallback: true });
		}
	}
	claims.sort(
		(a, b) =>
			b.rank - a.rank ||
			Number(b.holder) - Number(a.holder) ||
			(a.holder ? compare(a.m.name.since ?? "", b.m.name.since ?? "") : 0) ||
			byOrder(a.m, b.m) ||
			compare(a.name, b.name)
	);
	const owner = new Map();
	const got = new Map();
	const lost = new Map();
	for (const c of claims) {
		if (c.fallback && got.has(c.m)) continue;
		if (owner.has(c.name) && owner.get(c.name) !== c.m) {
			if (c.alias) lost.set(c.m, [...(lost.get(c.m) ?? []), c.name]);
			continue;
		}
		owner.set(c.name, c.m);
		if (!c.alias) got.set(c.m, { name: c.name, fallback: c.fallback === true });
	}

	// numbers: never a name somebody has or wishes for
	const blocked = new Set([...owner.keys(), ...[...wants.values()].filter(Boolean).map((w) => w.name)]);
	// what gets the number: the wished name, or for a typed one that is somebody else's, what was held until now
	const numbered = (m) => (wants.get(m).step !== "typed" ? wants.get(m) : m.name.held ? m.name.wish : null);
	const without = all.filter((m) => wants.get(m) && !got.has(m) && numbered(m));
	without.sort((a, b) => STEPS[numbered(b).step] - STEPS[numbered(a).step] || byOrder(a, b));
	for (const m of without) {
		const base = numbered(m).name;
		let name;
		// a typed `ns` is allowed and every `ns-2` is not: what is numbered from a refused name can't be held to it
		const barred = (candidate) => refused(candidate, refuse) && !refused(base, refuse);
		for (let n = 2; !name || blocked.has(name) || barred(name); n++) {
			const suffix = `-${n}`;
			name = base.slice(0, limit - suffix.length).replace(/-+$/, "") + suffix;
		}
		blocked.add(name);
		got.set(m, { name, fallback: wants.get(m).step === "typed" });
	}

	const why = [];
	for (const m of all) {
		const w = wants.get(m);
		const result = got.get(m);
		const held = result?.name ?? null;
		const custom = w?.step === "typed";
		if (held !== (carried.get(m) ?? m.name.held)) m.name.since = now;
		m.name.held = held;
		if (!held) m.name.wish = null;
		else if (!(result.fallback && custom)) m.name.wish = { step: w.step, name: w.name };
		const taken = [...(lost.get(m) ?? [])].sort();
		// the extra names it has; `published` answers these and no others
		const extra = m.aliases.filter((alias) => !taken.includes(alias));
		if (extra.length) m.name.extra = extra;
		else delete m.name.extra;

		const reason = (code, more) => why.push({ machine: m.id, device: ref(m.devices[0]), code, ...more });
		for (const name of taken) reason("name-taken", { name });
		if (custom && held !== w.name) reason("name-taken", { name: w.name });
		if (!custom && held && held !== w.name) reason("name-numbered", { name: w.name, held });
		if (waits(m)) reason("same-open");
		// a name the device would have had, but may not give itself
		const offered = [];
		if (w?.step !== "typed" && w?.step !== "given") {
			offered.push(...m.devices.map((d) => safe(rowFor.get(d)?.name.given, { limit })));
		}
		if (!held) offered.push(...m.devices.map((d) => d.from.reported));
		const rejected = offered.find((name) => name && refused(name, refuse));
		if (rejected && !custom) reason("name-refused", { name: rejected });
		else if (!held && !custom && !waits(m)) reason("name-empty");
	}
	for (const row of devices) {
		if (bare(row) && !all.some((m) => m.devices.some((d) => matches(d, row)))) why.push({ device: ref(row), code: "no-mac" });
	}

	/* "Same device?": two made-up MACs with one name on one network, or a LAN and an overlay device not linked */

	const asked = (a, b) => a.same.open.some((entry) => b.devices.some((d) => sameDevice(d, entry)));
	const networks = (row) => row.addresses.map((address) => address.network).filter(Boolean);
	const phones = (m) => m.devices.filter((d) => d.mac && madeUp(d.mac) && rowFor.has(d));
	// the question is stored with the newcomer; of two that arrive at once, with both
	for (const b of newcomers) {
		if (b.hidden) continue;
		for (const a of all) {
			if (a === b || a.hidden) continue;
			for (const mine of phones(b)) {
				const name = safe(rowFor.get(mine).name.reported, { limit });
				if (!usable(name)) continue;
				for (const theirs of phones(a)) {
					const shared = networks(rowFor.get(mine)).some((n) => networks(rowFor.get(theirs)).includes(n));
					if (theirs.from.reported !== name || !shared || said(b, theirs) || said(a, mine)) continue;
					note(b.same.open, { ...ref(theirs), because: "private" });
				}
			}
		}
	}
	const open = pairs().filter(({ o }) => rowFor.has(o));
	for (const { L, O, l, o } of open) {
		if (L.hidden || O.hidden || asked(L, O) || asked(O, L)) continue;
		// two that are both known get it on both sides: hiding either takes the other's rows
		const neither = !newcomers.includes(L) && !newcomers.includes(O);
		if (neither || newcomers.includes(L)) note(L.same.open, { ...ref(o), because: "link" });
		if (neither || newcomers.includes(O)) note(O.same.open, { ...ref(l), because: "link" });
	}

	all.sort(byOrder);
	const questions = [];
	for (const m of all) {
		m.same.open.sort(byId);
		for (const { because, ...other } of m.same.open) {
			const to = all.find((machine) => machine.devices.some((d) => sameDevice(d, other)));
			questions.push({ between: [m, to], ask: { kind: "same", device: ref(m.devices[0]), other, because } });
		}
	}
	// a pair with a hidden side that nothing is stored for: the hidden one asks, so nobody loses a row
	for (const { L, O, l, o } of open) {
		if (asked(L, O) || asked(O, L)) continue;
		const [from, to, device, other] = L.hidden ? [L, O, l, o] : [O, L, o, l];
		questions.push({ between: [from, to], ask: { kind: "same", device: ref(device), other: ref(other), because: "link" } });
	}
	// one question per two machines; "hidden" sorts first and wins
	questions.sort((a, b) => compare(a.ask.because, b.ask.because) || byText(a.ask, b.ask));
	const kept = [];
	for (const question of questions) {
		const [a, b] = question.between;
		if (kept.some(({ between }) => between.includes(a) && between.includes(b))) continue;
		kept.push(question);
	}
	const asks = kept.map(({ ask }) => ask);

	return { machines: all, merged: merged.sort(byText), asks: asks.sort(byText), why: why.sort(byText) };
}
