/*
 * What has to change for the whole house: the records, the rows in zones, and what will be answered afterwards.
 * The only caller of `claim` and `published`, and the only place that compares rows or decides which go. It
 * writes nothing; it is async only because `check` is.
 */

import { claim, sameDevice } from "./claim.mjs";
import { equal } from "./equal.mjs";
import { claimed, dotted, fold, full, within } from "./name.mjs";
import { published } from "./published.mjs";
import { aimOf, keyOf, targets, wanted } from "./rows.mjs";
import { fieldOf, gives, joined, PERSON, POLICY, toFields, toMachine } from "./stored.mjs";

const compare = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
const byText = (a, b) => compare(JSON.stringify(a), JSON.stringify(b));
const unique = (list) => [...new Map(list.map((entry) => [JSON.stringify(entry), entry])).values()].sort(byText);
const fieldsOf = (record) => ({ name: record.name, type: record.type, view: record.view, ttl: record.ttl, records: record.records });

/** The fields of `next` that differ from the stored record, or null. */
function changes(next, stored, names) {
	const changed = names.filter((field) => !equal(next[field], stored[field]));
	return changed.length ? Object.fromEntries(changed.map((field) => [field, next[field]])) : null;
}

/** Which device has each address now: one that is there, then online, then seen last. */
function holders(devices) {
	const since = (row) => row.missing?.since ?? null;
	const stronger = (a, b) =>
		Number(Boolean(since(a))) - Number(Boolean(since(b))) ||
		Number(b.online === true) - Number(a.online === true) ||
		(since(a) ? compare(since(b), since(a)) : compare(b.seen ?? "", a.seen ?? "")) ||
		compare(a.driver, b.driver) ||
		compare(a.id, b.id);
	const best = new Map();
	for (const row of devices) {
		for (const { value } of row.addresses) {
			const current = best.get(value);
			if (!current || stronger(row, current) < 0) best.set(value, row);
		}
	}
	return Object.fromEntries([...best].map(([value, row]) => [value, { driver: row.driver, id: row.id }]));
}

/**
 * @param {object} house - the records (`machines`, `networks`, `policy`, an edit changes these), the same as they
 *   are stored (`stored`), `before`, `report`, `rows`, `zones` and `views`
 * @param {object} options
 * @param {Function} options.check - zones' `source.check`
 * @param {string} options.now
 * @param {() => string} options.id - makes the id of a new record
 * @param {number} options.limit - the longest label
 */
export async function plan(house, { check, now, id, limit }) {
	const { report } = house;
	const policy = house.policy ?? POLICY;
	const home = policy.zone ? fold(policy.zone) : null;

	/* the machines */

	const records = new Map(house.machines.map((record) => [record.id, record]));
	const storedHome = house.stored.policy?.zone ? fold(house.stored.policy.zone) : null;
	const result = claim({
		machines: [...house.machines]
			.sort((a, b) => compare(a.id, b.id))
			.map((record) => {
				const machine = toMachine(record);
				// the extra names it has were claimed below the stored home domain: the same ones, as this one claims them
				// (two that claimed one name there may claim two here)
				const extra = machine.name.extra.flatMap((name) => {
					const claims = machine.aliases.filter((alias) => claimed(alias, storedHome) === name).map((alias) => claimed(alias, home));
					return claims.length ? claims : [name];
				});
				machine.name.extra = [...new Set(extra)];
				machine.aliases = [...new Set(machine.aliases.map((alias) => claimed(alias, home)))];
				return machine;
			}),
		devices: report.devices,
		refuse: [],
		limit,
		now
	});
	const gone = new Map();
	for (const { from, into } of result.merged) gone.set(into, [...(gone.get(into) ?? []), from]);
	const all = (machine) => [machine, ...(gone.get(machine) ?? []).flatMap(all)];
	/** The person's fields of a machine; of one that others were folded into, what `joined` leaves. */
	const personOf = (machine) => (gone.get(machine) ?? []).reduce((fields, from) => joined(fields, personOf(from)), records.get(machine));
	for (const machine of result.machines) machine.id ??= id();

	/* the networks */

	const networks = new Map(house.networks.map((record) => [record.network, record]));
	const listed = [...report.networks.list].sort((a, b) => compare(a.id, b.id));
	for (const n of listed) {
		const record = networks.get(n.id);
		networks.set(
			n.id,
			record ? { ...record, purpose: n.purpose ?? null } : { id: id(), network: n.id, names: null, purpose: n.purpose ?? null }
		);
	}
	const names = Object.fromEntries(listed.map((n) => [n.id, gives(networks.get(n.id))]));

	/* what is answered of each machine */

	const taken = holders(report.devices);
	const beforeOf = (machine) => all(machine).flatMap((one) => house.before[one] ?? []);
	const why = [];
	const answers = [];
	for (const machine of result.machines) {
		const options = { devices: report.devices, networks: { known: report.networks.known, names }, taken, keep: policy.keep.days };
		const before = beforeOf(machine.id);
		const out = published(machine, { ...options, before });
		// what is answered only because it had a row
		const fresh = before.length ? published(machine, { ...options, before: [] }).rows : out.rows;
		const without = new Set(fresh.map((row) => JSON.stringify(row)));
		const flags = new Map();
		for (const alias of fieldOf(personOf(machine.id), "aliases")) {
			const name = claimed(alias.name, home);
			const flag = flags.get(name) ?? { overlay: false, turns: false };
			// an extra name with a dot goes to Tailscale's view only when it says so
			flag.overlay ||= !dotted(alias.name) || alias.overlay === true;
			flag.turns ||= alias.turns === true;
			flags.set(name, flag);
		}
		for (const row of out.rows) {
			answers.push({
				...row,
				machine: machine.id,
				kept: row.place === "lan" && !without.has(JSON.stringify(row)),
				overlay: row.name === machine.name.held || (flags.get(row.name)?.overlay ?? true),
				turns: flags.get(row.name)?.turns ?? false
			});
		}
		for (const reason of out.why) why.push({ machine: machine.id, ...reason });
	}
	for (const { machine, device, ...reason } of result.why) {
		const owner = machine ?? result.machines.find((m) => m.devices.some((d) => sameDevice(d, device)))?.id ?? null;
		why.push(owner === null ? { machine: null, device, ...reason } : { machine: owner, ...reason });
	}

	/* the rows */

	const aims = targets(policy, house.views);
	const left = [];
	const leftOf = (record, code, more) => ({ machine: record.addresses[0].machine, name: record.name, view: record.view, code, ...more });
	let desired = [];
	if (home) {
		for (const entry of answers) {
			const aim = aimOf(entry, aims);
			if (!aim || aim.view) continue;
			left.push({ machine: entry.machine, name: full(entry.name, home), view: policy.views[entry.place], code: aim.code });
		}
		desired = wanted(answers, aims, home);
	}
	const primary = house.zones.some((zone) => zone.kind === "primary" && fold(zone.name) === home);
	if (!primary) {
		desired = desired.filter((record) => {
			if (!within(record.name, home)) return true;
			left.push(leftOf(record, "home-missing"));
			return false;
		});
	}

	/* below the home domain a row has to lie in the home domain itself */
	const above = (row) => home !== null && within(row.name, home) && fold(row.zone) !== home;
	const difference = (records) => {
		const existing = new Map();
		const out = { gone: [], change: [], add: [], same: [] };
		for (const row of [...house.rows].sort((a, b) => compare(a.id, b.id))) {
			if (row.stray || above(row) || existing.has(keyOf(row))) out.gone.push(row);
			else existing.set(keyOf(row), row);
		}
		for (const want of records) {
			const row = existing.get(keyOf(want));
			if (!row) {
				out.add.push(want);
				continue;
			}
			existing.delete(keyOf(want));
			if (equal([...row.records].sort(compare), want.records)) out.same.push({ row, want });
			else out.change.push({ row, want });
		}
		out.gone.push(...existing.values());
		return out;
	};
	const ask = async (diff) => {
		const rows = [...diff.change.map(({ row, want }) => ({ id: row.id, ...fieldsOf(want) })), ...diff.add.map(fieldsOf)];
		if (!rows.length) return { rows: [], zones: [] };
		return check({ rows, gone: diff.gone.map((row) => row.id), visibility: true });
	};

	let diff = difference(desired);
	let answer = await ask(diff);
	if (answer.rows.some((row) => row.code === "PUBLIC_ADDRESS")) {
		const asked = [...diff.change.map(({ want }) => want), ...diff.add];
		answer.rows.forEach((row, i) => {
			if (row.code !== "PUBLIC_ADDRESS") return;
			const want = asked[i];
			const open = new Set(row.public ?? []);
			for (const address of open) left.push(leftOf(want, "PUBLIC_ADDRESS", { address }));
			want.addresses = want.addresses.filter((entry) => !open.has(entry.address));
			want.records = want.addresses.map((entry) => entry.address);
		});
		desired = desired.filter((record) => record.records.length);
		const shortened = difference(desired);
		diff = shortened;
		answer = await ask(shortened);
	}

	const entries = [...diff.change.map(({ row, want }) => ({ want, row })), ...diff.add.map((want) => ({ want, row: null }))];
	entries.forEach((entry, i) => (entry.answer = answer.rows[i]));
	const drop = (entry, code) => {
		entry.dropped = true;
		left.push(leftOf(entry.want, code));
	};
	for (const entry of entries) {
		if (entry.answer.code) drop(entry, entry.answer.code);
		else if (above({ name: entry.want.name, zone: entry.answer.zone })) drop(entry, "home-missing");
	}
	for (const zone of answer.zones ?? []) {
		if (fold(zone.name) === home) continue;
		const mine = entries.filter((entry) => !entry.dropped && fold(entry.answer.zone) === fold(zone.name));
		const { before, after } = zone;
		if (before.effective === null || after.effective === null) {
			// nobody can say yet: nothing new goes in, what is there stays
			for (const entry of mine) if (!entry.row && !entry.want.turns) drop(entry, "zone-unknown");
		} else if (before.effective === "all" && after.effective === "private" && !mine.some((entry) => entry.want.turns)) {
			for (const entry of mine) drop(entry, "zone-would-hide");
		}
	}
	const written = entries.filter((entry) => !entry.dropped);

	/* the records */

	const storedMachines = new Map(house.stored.machines.map((record) => [record.id, record]));
	const machines = { save: [], remove: [] };
	for (const machine of result.machines) {
		const own = personOf(machine.id);
		const sync = toFields(machine);
		const next = { ...Object.fromEntries(own ? PERSON.map((field) => [field, fieldOf(own, field)]) : []), ...sync };
		const stored = storedMachines.get(machine.id);
		if (!stored) {
			// of a new record only what somebody set
			const set = PERSON.filter((field) => own && !equal(fieldOf(own, field), fieldOf({}, field)));
			const fields = { ...sync, ...Object.fromEntries(set.map((field) => [field, next[field]])) };
			machines.save.push({ id: machine.id, fields, create: true });
			continue;
		}
		const counted = { ...stored, ...Object.fromEntries(PERSON.map((field) => [field, fieldOf(stored, field)])) };
		const fields = changes(next, counted, Object.keys(next));
		if (fields) machines.save.push({ id: machine.id, fields, create: false });
	}
	const there = new Set(result.machines.map((machine) => machine.id));
	machines.remove = [...storedMachines.keys()].filter((one) => !there.has(one)).sort(compare);

	const storedNetworks = new Map(house.stored.networks.map((record) => [record.id, record]));
	const save = [];
	for (const record of [...networks.values()].sort((a, b) => compare(a.network, b.network))) {
		const next = { network: record.network, names: record.names ?? null, purpose: record.purpose ?? null };
		const stored = storedNetworks.get(record.id);
		const fields = stored ? changes(next, stored, Object.keys(next)) : next;
		if (fields) save.push({ id: record.id, fields, create: !stored });
	}

	let policySave = null;
	const next = { zone: policy.zone, views: policy.views, keep: policy.keep };
	if (!house.stored.policy) policySave = { id: id(), fields: structuredClone({ key: "policy", ...next }), create: true };
	else {
		const fields = changes(next, house.stored.policy, Object.keys(next));
		if (fields) policySave = { id: house.stored.policy.id, fields, create: false };
	}

	const serves = [
		...diff.same.map(({ row, want }) => ({ zone: row.zone, want })),
		...written.map((entry) => ({ zone: entry.answer.zone, want: entry.want }))
	].flatMap(({ zone, want }) =>
		want.addresses.map(({ address, machine, kept }) => ({ zone, name: want.name, view: want.view, address, machine, kept }))
	);

	return {
		machines,
		networks: { save },
		policy: policySave,
		rows: {
			gone: [...diff.gone, ...entries.filter((entry) => entry.dropped && entry.row).map((entry) => entry.row)]
				.map((row) => row.id)
				.sort(compare),
			change: written.filter((entry) => entry.row).map((entry) => ({ id: entry.row.id, fields: { records: entry.want.records } })),
			add: written
				.filter((entry) => !entry.row)
				.map((entry) => ({ zone: entry.answer.zone, ...fieldsOf(entry.want), source: entry.want.source }))
		},
		serves: serves.sort((a, b) => compare(a.name, b.name) || compare(a.view, b.view) || compare(a.address, b.address)),
		why: unique(why),
		asks: result.asks,
		left: unique(left)
	};
}
