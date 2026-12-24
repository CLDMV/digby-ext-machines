/*
 * A house for the plan tests: devices as `networks` reports them, the records, and a store in memory that reads
 * and checks like zones and takes a plan as it is. `before` comes from the real function.
 *
 * The new modules are loaded when a house is made, not on import, so that a test without them fails by itself.
 */

import { NOW, lan, mac, overlay } from "./machines-fixtures.mjs";

export { NOW, lan, mac, overlay };

export const HOME = "lan.example.com.";

/** A zone of the store. `lock` is its visibility setting, `hand` the records made by hand. */
export const zone = (name, more = {}) => ({ name, kind: "primary", lock: null, faulty: false, hand: [], ...more });

const VIEWS = {
	views: [{ name: "lan" }, { name: "tailnet" }, { name: "inside" }, { name: "wide" }, { name: "public" }],
	default: "public",
	outside: ["public", "wide"]
};
const NETWORKS = [
	{ id: "n1", purpose: "home" },
	{ id: "n2", purpose: "home" },
	{ id: "n3", purpose: "guest" },
	{ id: "n4", purpose: null },
	{ id: "n5", purpose: "other" }
];

/** The private ranges the tests use. */
export const isPrivate = (address) => /^(10\.|100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\.|fd)/.test(address);

/** A LAN device with a MAC and the reported name; `more` goes over the row. */
export const box = (n, name, address, more = {}) => ({
	...lan(`c-${n}`, { mac: mac(n), reported: name, ip: address }),
	...more
});

/** The machine record that has the device with this id, in a house or in the store. */
export const on = (house, id) => house.machines.find((record) => record.devices.some((device) => device.id === id));
/** The record of a network. */
export const net = (house, id) => house.networks.find((record) => record.network === id);

export async function createWorld({ zones = [zone(HOME), zone("example.com.")], home = HOME, faults = {} } = {}) {
	const { plan } = await import("../../src/lib/plan.mjs");
	const { before } = await import("../../src/lib/rows.mjs");

	let last = 0;
	const newId = () => `id-${String(++last).padStart(5, "0")}`;

	const world = {
		devices: [],
		list: structuredClone(NETWORKS),
		known: true,
		zones,
		views: structuredClone(VIEWS),
		ours: [],
		refused: new Map(),
		checks: [],
		now: NOW,
		records: {
			machines: [],
			networks: [],
			policy: { id: "policy-1", key: "policy", zone: home, views: { lan: "lan", overlay: "tailnet" }, keep: { days: 7 } }
		}
	};

	/** The most specific zone at or above a name. */
	const zoneAt = (name) =>
		world.zones
			.filter((z) => name === z.name || name.endsWith(`.${z.name}`))
			.sort((a, b) => b.name.length - a.name.length)[0] ?? null;

	/** Our rows as `source.read` gives them. */
	world.rows = () =>
		structuredClone(world.ours)
			.filter((row) => world.zones.some((z) => z.name === row.zone))
			.map((row) => (zoneAt(row.name).name === row.zone ? row : { ...row, stray: true }));

	/** Every record made by hand. */
	world.handRows = () => world.zones.flatMap((z) => z.hand.map((row) => ({ ...row, zone: z.name })));

	const effective = (z, rows) => {
		if (z.faulty) return null;
		if (z.lock) return z.lock;
		const addresses = [...z.hand, ...rows].filter((row) => row.type === 1 || row.type === 28).flatMap((row) => row.records);
		if (addresses.some((address) => !isPrivate(address))) return "all";
		return addresses.length ? "private" : "all";
	};
	world.effective = (name) =>
		effective(
			world.zones.find((z) => z.name === name),
			world.ours.filter((row) => row.zone === name)
		);

	world.check = async ({ rows, gone, visibility }) => {
		world.checks.push(structuredClone({ rows, gone, visibility }));
		const answers = rows.map((row) => {
			const old = row.id ? world.ours.find((other) => other.id === row.id) : null;
			const at = old ? world.zones.find((z) => z.name === old.zone) : zoneAt(row.name);
			if (!at) return { zone: null, code: "ZONE_NOT_FOUND" };
			const open = row.records.filter((address) => !isPrivate(address));
			if (open.length) return { zone: at.name, code: "PUBLIC_ADDRESS", public: open };
			return { zone: at.name, code: world.refused.get(row.name) ?? null };
		});
		if (!visibility) return { rows: answers };
		const touched = [...new Set(answers.map((answer) => answer.zone).filter(Boolean))];
		return {
			rows: answers,
			zones: touched.map((name) => {
				const z = world.zones.find((other) => other.name === name);
				const old = world.ours.filter((row) => row.zone === name);
				const after = [
					...old.filter((row) => !gone.includes(row.id) && !rows.some((other) => other.id === row.id)),
					...rows.filter((row, i) => answers[i].zone === name && !answers[i].code)
				];
				return {
					name,
					before: { effective: effective(z, old), reason: null },
					after: { effective: effective(z, after), reason: null }
				};
			})
		};
	};

	world.house = () => {
		const rows = faults.hand ? [...world.rows(), ...structuredClone(world.handRows())] : world.rows();
		return {
			...structuredClone(world.records),
			stored: structuredClone(world.records),
			before: before(rows, { ...structuredClone(world.records), views: world.views }),
			report: structuredClone({ devices: world.devices, networks: { known: world.known, list: world.list } }),
			rows: structuredClone(rows),
			zones: world.zones.map(({ name, kind }) => ({ name, key: name, kind, reverse: false })),
			covered: [],
			views: structuredClone(world.views)
		};
	};

	/** A plan for the house as it is, with an edit on a copy. Nothing is written. */
	world.plan = (edit, house = world.house()) => {
		edit?.(house);
		return plan(house, { check: world.check, now: world.now, id: newId, limit: 63 });
	};

	world.apply = (result) => {
		const gone = new Set(result.rows.gone);
		world.ours = world.ours.filter((row) => !gone.has(row.id));
		for (const z of world.zones) z.hand = z.hand.filter((row) => !gone.has(row.id));
		for (const change of result.rows.change) {
			Object.assign(
				world.ours.find((row) => row.id === change.id),
				structuredClone(change.fields)
			);
		}
		for (const add of result.rows.add) {
			const twin = (row) => ["zone", "name", "type", "view"].every((field) => row[field] === add[field]);
			if (world.ours.some(twin)) throw new Error(`a second row at ${add.name}`);
			world.ours.push({ id: newId(), ...structuredClone(add) });
		}
		const put = (list, save) => {
			for (const { id, fields, create } of save) {
				if (create) list.push({ id, ...structuredClone(fields) });
				else
					Object.assign(
						list.find((record) => record.id === id),
						structuredClone(fields)
					);
			}
		};
		put(world.records.machines, result.machines.save);
		world.records.machines = world.records.machines.filter((record) => !result.machines.remove.includes(record.id));
		put(world.records.networks, result.networks.save);
		if (result.policy) {
			const { id, fields, create } = result.policy;
			world.records.policy = create ? { id, ...structuredClone(fields) } : { ...world.records.policy, ...structuredClone(fields) };
		}
	};

	/** One round: plan, then write it. */
	world.sync = async (edit) => {
		const result = await world.plan(edit);
		world.apply(result);
		return result;
	};

	/** What zones gives out now of our rows: "name view" to the sorted addresses. */
	world.answers = () =>
		Object.fromEntries(
			world
				.rows()
				.filter((row) => !row.stray)
				.map((row) => [`${row.name} ${row.view}`, [...row.records].sort()])
		);

	world.record = (id) => on(world.records, id);

	return world;
}

/** Nothing to write, neither rows nor records. */
export const quiet = (result) =>
	!result.rows.gone.length &&
	!result.rows.change.length &&
	!result.rows.add.length &&
	!result.machines.save.length &&
	!result.machines.remove.length &&
	!result.networks.save.length &&
	!result.policy;
