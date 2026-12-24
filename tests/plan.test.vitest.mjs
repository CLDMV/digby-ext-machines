/*
 * What has to change for a whole house: digby#22. The cases with "by itself" call M1a's functions directly; the
 * others go through `plan`.
 */

import { describe, expect, it } from "vitest";
import { HOME, NOW, box, createWorld, net, on, overlay, quiet, zone } from "./helpers/house.mjs";
import { codesOf, edit, freeze, lan, mac, of, reasons, round, view } from "./helpers/machines-fixtures.mjs";

const NAS = "nas.lan.example.com.";
const at = (name) => `${name}.lan.example.com. lan`;
const missing = (days, since = NOW) => ({ online: false, missing: { since, days } });
const told = (...values) => values.map((value) => ({ value, network: "n1" }));
const alias = (name, more = {}) => ({ name, overlay: false, turns: false, ...more });
const codesFor = (result, name) => result.left.filter((entry) => entry.name === name).map((entry) => entry.code);
const reasonsOf = (result, record) => result.why.filter((entry) => entry.machine === record.id).map((entry) => entry.code);
const many = (count) =>
	Array.from({ length: count }, (ignored, i) => box(i + 1, `box-${i + 1}`, `10.0.10.${101 + i}`));
const laptop = () => [
	box(1, "laptop", "10.0.10.31"),
	overlay("o-1", { reported: "laptop", ip: "100.64.0.7", hints: ["10.0.10.31"] })
];

describe("who is answered", () => {
	it("row 10: names off or a guest take the row, an unknown guest and an untold network leave it", async () => {
		const world = await createWorld();
		const nas = (more) => box(1, "nas", "10.0.10.20", { addresses: [{ value: "10.0.10.20", network: "n2" }], ...more });
		const row = { [at("nas")]: ["10.0.10.20"] };
		world.devices = [nas()];
		await world.sync();
		expect(world.answers()).toEqual(row);
		await world.sync((house) => (net(house, "n2").names = false));
		expect(world.answers()).toEqual({});
		await world.sync((house) => (net(house, "n2").names = null));
		expect(world.answers()).toEqual(row);
		world.devices = [nas({ guest: true })];
		await world.sync();
		expect(world.answers()).toEqual({});
		world.devices = [nas({ guest: null })];
		await world.sync();
		expect(world.answers()).toEqual(row);
		world.devices = [nas({ addresses: [{ value: "10.0.10.20" }] })];
		expect(quiet(await world.sync())).toBe(true);
		expect(world.answers()).toEqual(row);
		world.devices = [nas({ addresses: [{ value: "10.0.10.21" }] })];
		await world.sync();
		expect(world.answers()).toEqual({});
	});

	it("row 11: a switched-off device loses the address another has now; of two, the one seen last keeps it", async () => {
		const world = await createWorld();
		const alpha = (more) => box(1, "alpha", "10.0.10.20", { online: true, seen: "2026-11-02T08:00:00Z", ...more });
		const beta = (more) => box(2, "beta", "10.0.10.20", { online: true, seen: "2026-11-02T09:00:00Z", ...more });
		world.devices = [alpha()];
		await world.sync();
		expect(world.answers()).toEqual({ [at("alpha")]: ["10.0.10.20"] });
		world.devices = [alpha(missing(1)), beta()];
		const result = await world.sync();
		expect(world.answers()).toEqual({ [at("beta")]: ["10.0.10.20"] });
		expect(reasonsOf(result, world.record("c-1"))).toEqual(["address-moved"]);

		world.devices = [alpha({ online: false }), beta({ online: false })];
		const first = await world.sync();
		expect(world.answers()).toEqual({ [at("beta")]: ["10.0.10.20"] });
		world.devices.reverse();
		const second = await world.plan();
		expect(second.serves).toEqual(first.serves);
		expect(quiet(second)).toBe(true);
	});

	it("row 12: a missing device keeps its row for seven days, and its machine and name for good", async () => {
		const world = await createWorld();
		world.devices = [box(1, "nas", "10.0.10.20")];
		await world.sync();
		world.devices = [box(1, "nas", "10.0.10.20", missing(7))];
		expect(quiet(await world.sync())).toBe(true);
		expect(world.answers()).toEqual({ [at("nas")]: ["10.0.10.20"] });
		world.devices = [box(1, "nas", "10.0.10.20", missing(8))];
		await world.sync();
		expect(world.answers()).toEqual({});
		expect(world.record("c-1").name.held).toBe("nas");
	});

	it("row 13: a LAN device without a MAC creates no machine and changes none", async () => {
		const world = await createWorld();
		world.devices = [box(1, "nas", "10.0.10.20")];
		await world.sync();
		const records = structuredClone(world.records.machines);
		world.devices = [box(1, "nas", "10.0.10.20"), box(7, "tv", "10.0.10.30", { mac: null })];
		const added = await world.sync();
		expect([added.machines.save, added.machines.remove]).toEqual([[], []]);
		world.devices = [box(1, "other", "10.0.10.20", { mac: null })];
		const known = await world.sync();
		expect([known.machines.save, known.machines.remove]).toEqual([[], []]);
		expect(world.records.machines).toEqual(records);
	});

	it("row 14: one row zones refuses stands in left and the rest is written; later it is written too", async () => {
		const world = await createWorld();
		world.devices = many(40);
		world.refused.set("box-7.lan.example.com.", "CNAME_COEXISTENCE");
		const result = await world.sync();
		expect(result.rows.add).toHaveLength(39);
		expect(result.left).toEqual([
			{ machine: world.record("c-7").id, name: "box-7.lan.example.com.", view: "lan", code: "CNAME_COEXISTENCE" }
		]);
		world.refused.clear();
		const later = await world.sync();
		expect(later.rows.add.map((row) => row.name)).toEqual(["box-7.lan.example.com."]);
		expect(later.left).toEqual([]);
	});

	it("row 15: a refused change takes the old address out", async () => {
		const world = await createWorld();
		world.devices = [box(1, "nas", "10.0.10.20")];
		await world.sync();
		const old = world.ours[0].id;
		world.devices = [box(1, "nas", "10.0.10.21")];
		world.refused.set(NAS, "CNAME_COEXISTENCE");
		const result = await world.sync();
		expect(result.rows.gone).toEqual([old]);
		expect([result.rows.change, result.rows.add]).toEqual([[], []]);
		expect(codesFor(result, NAS)).toEqual(["CNAME_COEXISTENCE"]);
		expect(world.answers()).toEqual({});
		expect(result.serves).toEqual([]);
	});

	it("row 16: a public address isn't written and the home zone stays private", async () => {
		const world = await createWorld();
		world.devices = [box(1, "nas", "10.0.10.20", { addresses: told("10.0.10.20", "2001:db8::5") })];
		const result = await world.sync();
		expect(result.rows.add.map((row) => [row.type, row.records])).toEqual([[1, ["10.0.10.20"]]]);
		expect(codesFor(result, NAS)).toEqual(["PUBLIC_ADDRESS"]);
		expect(world.effective(HOME)).toBe("private");
	});

	it("row 19: an extra name two machines have typed stays with the one that has it", async () => {
		const world = await createWorld({ zones: [zone(HOME), zone("example.net.", { lock: "private" })] });
		world.devices = [box(1, "shelf", "10.0.10.20"), box(2, "hall", "10.0.10.21")];
		await world.sync();
		await world.sync((house) => (on(house, "c-1").aliases = [alias("files.example.net")]));
		const result = await world.sync((house) => (on(house, "c-2").aliases = [alias("files.example.net")]));
		expect(world.answers()["files.example.net. lan"]).toEqual(["10.0.10.20"]);
		expect(result.why).toContainEqual({ machine: world.record("c-2").id, code: "name-taken", name: "files.example.net" });

		// another home domain makes the name one label below it: it stays with the one that has it, though the other
		// device sorts first
		const moved = await createWorld({ zones: [zone(HOME), zone("example.net.", { lock: "private" })] });
		moved.devices = [box(1, "shelf", "10.0.10.20"), box(2, "hall", "10.0.10.21")];
		await moved.sync();
		await moved.sync((house) => (on(house, "c-2").aliases = [alias("files.example.net")]));
		await moved.sync((house) => (on(house, "c-1").aliases = [alias("files.example.net")]));
		expect(moved.answers()["files.example.net. lan"]).toEqual(["10.0.10.21"]);
		await moved.sync((house) => (house.policy.zone = "example.net."));
		expect(moved.answers()["files.example.net. lan"]).toEqual(["10.0.10.21"]);
		expect(quiet(await moved.sync())).toBe(true);

		// two spellings that claim one name below the old home domain: it holds both of what they claim afterwards
		const twice = await createWorld({ zones: [zone(HOME), zone("example.net.", { lock: "private" })] });
		twice.devices = [box(1, "shelf", "10.0.10.20"), box(2, "hall", "10.0.10.21")];
		await twice.sync();
		await twice.sync((house) => (on(house, "c-2").aliases = [alias("files"), alias("files.lan.example.com")]));
		await twice.sync((house) => (on(house, "c-1").aliases = [alias("files")]));
		await twice.sync((house) => (house.policy.zone = "example.net."));
		expect(twice.answers()["files.example.net. lan"]).toEqual(["10.0.10.21"]);
		expect(quiet(await twice.sync())).toBe(true);
	});

	it("row 19: an extra name one label below the home domain goes to the owner of that name", async () => {
		const typed = await createWorld();
		typed.devices = [box(1, "shelf", "10.0.10.20"), box(2, "files", "10.0.10.21")];
		await typed.sync((house) => void house);
		await typed.sync((house) => (on(house, "c-2").typed = "files"));
		const result = await typed.sync((house) => (on(house, "c-1").aliases = [alias("files.lan.example.com")]));
		expect(typed.answers()[at("files")]).toEqual(["10.0.10.21"]);
		expect(reasonsOf(result, typed.record("c-1"))).toContain("name-taken");

		const reported = await createWorld();
		reported.devices = [box(1, "shelf", "10.0.10.20"), box(2, "files", "10.0.10.21")];
		await reported.sync();
		await reported.sync((house) => (on(house, "c-1").aliases = [alias("files.lan.example.com")]));
		expect(reported.answers()[at("files")]).toEqual(["10.0.10.20"]);
		expect(reported.answers()[at("files-2")]).toEqual(["10.0.10.21"]);
	});

	it("row 19: claim by itself gives a name with a dot to one machine", () => {
		const devices = [lan("c-1", { mac: mac(1), reported: "shelf" }), lan("c-2", { mac: mac(2), reported: "hall" })];
		const give = (machines, id) => edit(machines, id, (machine) => (machine.aliases = ["files.example.net"]));
		const first = round(devices, give(round(devices).machines, "c-1"));
		const second = round(devices, give(first.machines, "c-2"));
		expect(of(second.machines, "c-1").name.extra).toEqual(["files.example.net"]);
		expect(of(second.machines, "c-2").name.extra).toBeUndefined();
		expect(reasons(second, "c-2")).toEqual(["name-taken"]);
	});

	it("row 20: an extra name doesn't make a zone of names vanish without a yes; the home domain doesn't ask", async () => {
		const txt = { type: 16, view: null, records: ["x"] };
		const names = [
			{ id: "h-1", name: "example.net.", type: 15, view: null, records: ["10 mail.example.org."] },
			{ id: "h-2", name: "example.net.", ...txt }
		];
		const world = await createWorld({
			zones: [zone(HOME, { hand: [{ id: "h-3", name: HOME, ...txt }] }), zone("example.net.", { hand: names })]
		});
		world.devices = [box(1, "nas", "10.0.10.20")];
		await world.sync();
		expect(world.answers()).toEqual({ [at("nas")]: ["10.0.10.20"] });
		world.devices = [box(1, "nas", "10.0.10.20", missing(8))];
		await world.sync();
		await world.sync((house) => (on(house, "c-1").aliases = [alias("files.example.net")]));
		world.devices = [box(1, "nas", "10.0.10.20")];
		const result = await world.sync();
		expect(codesFor(result, "files.example.net.")).toEqual(["zone-would-hide"]);
		expect(world.answers()).toEqual({ [at("nas")]: ["10.0.10.20"] });
		expect(world.effective("example.net.")).toBe("all");
		expect(quiet(await world.sync())).toBe(true);
		await world.sync((house) => (on(house, "c-1").aliases = [alias("files.example.net", { turns: true })]));
		expect(world.answers()["files.example.net. lan"]).toEqual(["10.0.10.20"]);
		expect(world.effective("example.net.")).toBe("private");
	});

	it("row 21: a device the list has lost and one without an address are named as such", async () => {
		const world = await createWorld();
		world.devices = [box(1, "nas", "10.0.10.20")];
		await world.sync();
		const record = world.record("c-1");
		world.devices = [];
		expect(reasonsOf(await world.plan(), record)).toEqual(["not-reported"]);
		world.devices = [box(1, "nas", null)];
		expect(reasonsOf(await world.plan(), record)).toEqual(["no-address"]);
	});

	it("row 21: published by itself says not-reported and no-address", () => {
		const { machines } = round([lan("c-1", { mac: mac(1), reported: "nas", ip: "10.0.10.20" })]);
		expect(codesOf(view(machines, "c-1", []).why)).toEqual(["not-reported"]);
		expect(codesOf(view(machines, "c-1", [lan("c-1", { mac: mac(1), reported: "nas" })]).why)).toEqual(["no-address"]);
	});

	it("row 22: without a home domain machines and names are kept and no row is written", async () => {
		const world = await createWorld({ home: null });
		world.devices = [box(1, "nas", "10.0.10.20")];
		const result = await world.sync();
		expect(result.rows.add).toEqual([]);
		expect(world.ours).toEqual([]);
		expect(world.record("c-1").name.held).toBe("nas");
		expect(world.records.networks).toHaveLength(5);
		await world.sync((house) => (house.policy.zone = HOME));
		expect(world.answers()).toEqual({ [at("nas")]: ["10.0.10.20"] });
		await world.sync((house) => (house.policy.zone = null));
		expect(world.ours).toEqual([]);

		const first = await createWorld();
		first.records.policy = null;
		first.devices = [box(1, "nas", "10.0.10.20")];
		const created = await first.sync();
		expect(created.policy).toMatchObject({
			create: true,
			fields: { key: "policy", zone: null, views: { lan: "lan", overlay: "tailnet" }, keep: { days: 7 } }
		});
		expect(first.ours).toEqual([]);
	});

	it("row 39: of two missing devices the one missing later keeps the address", async () => {
		const world = await createWorld();
		const alpha = box(1, "alpha", "10.0.10.20", missing(2, "2026-11-02T10:00:00Z"));
		const beta = (more) => box(2, "beta", "10.0.10.20", more);
		world.devices = [alpha, beta(missing(1, "2026-11-04T10:00:00Z"))];
		await world.sync();
		expect(world.answers()).toEqual({ [at("beta")]: ["10.0.10.20"] });
		world.devices = [alpha, beta({ online: true })];
		expect(quiet(await world.sync())).toBe(true);
		expect(world.answers()).toEqual({ [at("beta")]: ["10.0.10.20"] });
	});

	it("row 41: nothing lands above a deleted home zone or in a zone of its own below it", async () => {
		// a home domain that is only a copy of another server's zone takes no names
		const copy = await createWorld({ zones: [zone(HOME, { kind: "secondary" }), zone("example.com.")] });
		copy.devices = [box(1, "nas", "10.0.10.20")];
		const refused = await copy.sync();
		expect(refused.rows.add).toEqual([]);
		expect(refused.left.map((entry) => [entry.name, entry.code])).toEqual([[NAS, "home-missing"]]);

		const world = await createWorld();
		world.devices = [box(1, "nas", "10.0.10.20"), box(2, "tv", "10.0.10.21")];
		await world.sync();
		world.zones = world.zones.filter((z) => z.name !== HOME);
		world.ours = [];
		const result = await world.sync();
		expect(result.rows.add).toEqual([]);
		expect(result.left.map((entry) => [entry.name, entry.code])).toEqual([
			[NAS, "home-missing"],
			["tv.lan.example.com.", "home-missing"]
		]);
		expect(world.ours).toEqual([]);

		const below = await createWorld();
		below.devices = [box(1, "nas", "10.0.10.20"), box(2, "tv", "10.0.10.21")];
		await below.sync();
		below.zones.push(zone(NAS, { lock: "private" }));
		const own = await below.sync();
		expect(own.rows.gone).toHaveLength(1);
		expect(own.rows.add).toEqual([]);
		expect(own.left.map((entry) => [entry.name, entry.code])).toEqual([[NAS, "home-missing"]]);
		expect(below.answers()).toEqual({ [at("tv")]: ["10.0.10.21"] });

		// a row that was right until the home domain became the one above its zone
		const parent = await createWorld();
		parent.devices = [box(1, "nas", "10.0.10.20")];
		await parent.sync();
		await parent.sync((house) => (on(house, "c-1").aliases = [alias("x.lan.example.com")]));
		expect(Object.keys(parent.answers()).sort()).toEqual([at("nas"), at("x")]);
		const moved = await parent.sync((house) => (house.policy.zone = "example.com."));
		expect(moved.left.map((entry) => [entry.name, entry.code])).toEqual([["x.lan.example.com.", "home-missing"]]);
		expect(parent.answers()).toEqual({ "nas.example.com. lan": ["10.0.10.20"] });
	});

	it("row 42: devices the list has lost keep their rows, unless another has the address now", async () => {
		const world = await createWorld();
		world.devices = many(40);
		await world.sync();
		const all = world.answers();
		world.devices = many(5);
		world.devices[0] = box(1, "box-1", "10.0.10.106");
		const result = await world.sync();
		const expected = { ...all, [at("box-1")]: ["10.0.10.106"] };
		delete expected[at("box-6")];
		expect(world.answers()).toEqual(expected);
		expect(result.why.filter((entry) => entry.code === "not-reported")).toHaveLength(35);
	});

	it("row 42: published by itself keeps the row of a device the list has lost", () => {
		const { machines } = round([lan("c-1", { mac: mac(1), reported: "nas", ip: "10.0.10.20" })]);
		const row = { place: "lan", address: "10.0.10.20" };
		expect(view(machines, "c-1", [], { before: [row] }).rows).toEqual([{ name: "nas", ...row }]);
	});

	it("row 42: a laptop of which the list has lost one device keeps that one's address", async () => {
		const world = await createWorld();
		world.devices = laptop();
		await world.sync();
		const all = world.answers();
		expect(Object.keys(all)).toHaveLength(2);
		for (const rest of laptop()) {
			world.devices = [rest];
			const result = await world.sync();
			expect(world.answers()).toEqual(all);
			expect(reasonsOf(result, world.record("c-1"))).toEqual(["not-reported"]);
		}

		const [device, node] = laptop();
		const lanRow = { place: "lan", address: "10.0.10.31" };
		// a machine that has no device at home any more keeps nothing there
		const alone = round([node]).machines;
		expect(view(alone, "o-1", [node], { before: [lanRow] }).rows.map((row) => row.address)).toEqual(["100.64.0.7"]);
		// on a shared view the old address of the device that is there can't be told from the lost one's
		const { machines } = round([device, node]);
		const moved = { ...node, addresses: [{ value: "100.64.0.9" }] };
		const before = ["lan", "overlay"].map((place) => ({ place, address: "100.64.0.7" }));
		expect(view(machines, "o-1", [moved], { before }).rows.map((row) => row.address)).toEqual(["100.64.0.9"]);
	});

	it("row 42: another device under the lost one's id is another device, and its address is its own", async () => {
		const world = await createWorld();
		world.devices = [box(1, "nas", "10.0.10.20")];
		await world.sync();
		const lost = world.record("c-1");
		world.devices = [{ ...box(2, "tv", "10.0.10.20"), id: "c-1" }];
		const result = await world.sync();
		expect(world.answers()).toEqual({ [at("tv")]: ["10.0.10.20"] });
		expect(reasonsOf(result, lost)).toEqual(["address-moved", "not-reported"]);
	});

	it("row 43: without networks no new device gets a retired one's address, and a renamed one keeps its own", async () => {
		const world = await createWorld();
		world.devices = [box(1, "old", "10.0.10.20")];
		await world.sync();
		world.known = false;
		world.devices = [box(2, "new", "10.0.10.20")];
		await world.sync();
		expect(world.answers()).toEqual({});

		const renamed = await createWorld();
		renamed.devices = [box(1, "nas", "10.0.10.20")];
		await renamed.sync();
		renamed.known = false;
		await renamed.sync((house) => (on(house, "c-1").typed = "files"));
		expect(renamed.answers()).toEqual({ [at("files")]: ["10.0.10.20"] });
	});

	it("row 46: a public address is taken out of a record and nothing else with it", async () => {
		const world = await createWorld();
		const both = box(1, "laptop", null, { addresses: told("fd00:10::5", "2001:db8::5") });
		world.devices = [both];
		const result = await world.sync();
		expect(result.rows.add.map((row) => [row.type, row.records])).toEqual([[28, ["fd00:10::5"]]]);
		expect(result.left).toEqual([
			{ machine: world.record("c-1").id, name: "laptop.lan.example.com.", view: "lan", code: "PUBLIC_ADDRESS", address: "2001:db8::5" }
		]);
		expect(world.checks).toHaveLength(2);
		const again = await world.sync();
		expect(quiet(again)).toBe(true);

		const clash = await createWorld();
		clash.devices = [both, box(2, "nas", "10.0.10.20")];
		clash.refused.set("laptop.lan.example.com.", "CNAME_COEXISTENCE");
		const other = await clash.sync();
		expect(other.rows.add.map((row) => row.name)).toEqual([NAS]);
		expect(codesFor(other, "laptop.lan.example.com.")).toEqual(["CNAME_COEXISTENCE", "PUBLIC_ADDRESS"]);
	});

	it("row 47: while a zone's visibility can't be told nothing new goes in, and what is there stays", async () => {
		const mx = { id: "h-1", name: "example.net.", type: 15, view: null, records: ["10 mail.example.org."] };
		const a = { id: "h-2", name: "gw.example.org.", type: 1, view: null, records: ["10.0.10.99"] };
		const world = await createWorld({
			zones: [zone(HOME), zone("example.net.", { hand: [mx] }), zone("example.org.", { hand: [a] })]
		});
		const den = alias("den.example.org");
		world.devices = [box(1, "nas", "10.0.10.20")];
		await world.sync();
		await world.sync((house) => (on(house, "c-1").aliases = [den]));
		for (const z of world.zones) z.faulty = true;
		world.devices = [box(1, "nas", "10.0.10.21"), box(2, "tv", "10.0.10.30")];
		const result = await world.sync((house) => (on(house, "c-1").aliases = [den, alias("files.example.net")]));
		expect(codesFor(result, "files.example.net.")).toEqual(["zone-unknown"]);
		const there = {
			"den.example.org. lan": ["10.0.10.21"],
			[at("nas")]: ["10.0.10.21"],
			[at("tv")]: ["10.0.10.30"]
		};
		expect(world.answers()).toEqual(there);
		for (const z of world.zones) z.faulty = false;
		const later = await world.sync();
		expect(codesFor(later, "files.example.net.")).toEqual(["zone-would-hide"]);
		expect(world.answers()).toEqual(there);
		expect(world.effective("example.net.")).toBe("all");
	});

	it("row 50: without networks another home domain and another view keep the address", async () => {
		const world = await createWorld();
		world.devices = [box(1, "nas", "10.0.10.20")];
		await world.sync();
		world.known = false;
		const domain = await world.sync((house) => (house.policy.zone = "example.com."));
		expect(domain.rows.gone).toHaveLength(1);
		expect(world.answers()).toEqual({ "nas.example.com. lan": ["10.0.10.20"] });
		const moved = await world.sync((house) => (house.policy.views.lan = "inside"));
		expect(moved.rows.gone).toHaveLength(1);
		expect(world.answers()).toEqual({ "nas.example.com. inside": ["10.0.10.20"] });
	});

	it("row 52: an edit is in save, policy and remove, and nothing else of a person's is", async () => {
		const world = await createWorld();
		const two = box(2, "beta", "10.0.10.21", { addresses: [{ value: "10.0.10.21", network: "n2" }] });
		world.devices = [box(1, "alpha", "10.0.10.20"), two];
		await world.sync();
		const [first, second] = [world.record("c-1").id, world.record("c-2").id];
		world.devices = [box(1, "alpha", "10.0.10.20", { name: { given: "desk", reported: "alpha" } })];

		const sync = await world.plan();
		expect(sync.machines.save.map((save) => Object.keys(save.fields).sort())).toEqual([["devices", "name"]]);
		expect([sync.machines.remove, sync.networks.save, sync.policy]).toEqual([[], [], null]);

		const result = await world.plan((house) => {
			on(house, "c-1").hidden = true;
			net(house, "n1").names = false;
			house.policy.zone = "example.com.";
			house.machines = house.machines.filter((record) => record.id !== second);
		});
		expect(result.machines.save.map((save) => [save.id, save.create, Object.keys(save.fields).sort()])).toEqual([
			[first, false, ["devices", "hidden", "name"]]
		]);
		expect(result.machines.save[0].fields.hidden).toBe(true);
		expect(result.machines.remove).toEqual([second]);
		expect(result.networks.save).toEqual([{ id: net(world.records, "n1").id, fields: { names: false }, create: false }]);
		expect(result.policy).toEqual({ id: "policy-1", fields: { zone: "example.com." }, create: false });

		// the same lists the other way round give the same plan, and nothing given is changed
		world.devices = [box(1, "alpha", "10.0.10.30"), two];
		const house = world.house();
		const turned = structuredClone(house);
		for (const list of [
			turned.machines,
			turned.networks,
			turned.stored.machines,
			turned.stored.networks,
			turned.rows,
			turned.report.devices,
			turned.report.networks.list
		]) {
			list.reverse();
		}
		const given = structuredClone(house);
		const plain = await world.plan(undefined, freeze(house));
		expect(plain.rows.change).toHaveLength(1);
		expect(await world.plan(undefined, freeze(turned))).toEqual(plain);
		expect(house).toEqual(given);
	});

	it("row 54: a row in a zone that no longer takes its name goes and is added where it belongs", async () => {
		const world = await createWorld({
			zones: [zone("lan.example.org."), zone("example.com.", { lock: "private" })],
			home: "lan.example.org."
		});
		world.devices = [box(1, "nas", "10.0.10.20")];
		await world.sync();
		await world.sync((house) => (on(house, "c-1").aliases = [alias("files.lan.example.com")]));
		const old = world.ours.find((row) => row.name === "files.lan.example.com.");
		expect(old.zone).toBe("example.com.");
		world.zones.push(zone("lan.example.com.", { lock: "private" }));
		const result = await world.sync();
		expect(result.rows.gone).toEqual([old.id]);
		expect(result.rows.change).toEqual([]);
		expect(result.rows.add.map((row) => [row.zone, row.name])).toEqual([["lan.example.com.", "files.lan.example.com."]]);
		expect(quiet(await world.sync())).toBe(true);
	});

	it("row 55: serves names the machine of each address and marks what is answered only because it was", async () => {
		const world = await createWorld();
		world.devices = laptop();
		await world.sync();
		const machine = world.record("c-1").id;
		const marks = async () => (await world.plan()).serves.map((entry) => [entry.view, entry.machine, entry.kept]);
		const plain = [
			["lan", machine, false],
			["tailnet", machine, false]
		];
		const held = [
			["lan", machine, true],
			["tailnet", machine, false]
		];
		expect(await marks()).toEqual(plain);
		world.known = false;
		expect(await marks()).toEqual(held);
		world.known = true;
		world.devices = [];
		expect(await marks()).toEqual(held);

		// one view for both places: a lost device's addresses are all kept, the LAN one above all
		const one = await createWorld();
		one.records.policy.views = { lan: "lan", overlay: "lan" };
		one.devices = laptop();
		await one.sync();
		const kept = async () => (await one.plan()).serves.map((entry) => [entry.address, entry.kept]);
		one.known = false;
		expect(await kept()).toEqual([
			["10.0.10.31", true],
			["100.64.0.7", false]
		]);
		one.devices = [];
		expect(await kept()).toEqual([
			["10.0.10.31", true],
			["100.64.0.7", true]
		]);

		const two = await createWorld();
		two.devices = [box(1, "alpha", "10.0.10.20"), box(2, "box", "10.0.10.21")];
		await two.sync();
		await two.sync((house) => (on(house, "c-1").aliases = [alias("files")]));
		await two.sync((house) => (on(house, "c-2").aliases = [alias("files")]));
		two.known = false;
		two.devices = [box(2, "box", "10.0.10.20")];
		const result = await two.plan();
		expect(result.serves.filter((entry) => entry.machine === two.record("c-2").id)).toEqual([]);
	});
});
