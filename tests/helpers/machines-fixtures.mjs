/* Devices, networks and one round of `claim`, for the device-name tests. */

import { expect } from "vitest";
import { claim } from "../../src/lib/claim.mjs";
import { published } from "../../src/lib/published.mjs";

export const NOW = "2026-11-02T09:00:00Z";
export const later = (minutes) => new Date(Date.parse(NOW) + minutes * 60000).toISOString();
export const NETWORKS = { known: true, names: { n1: true, n2: true, n3: false } };

const hex = (n) => n.toString(16).padStart(2, "0");
export const mac = (n) => `00:00:5e:00:53:${hex(n)}`;
export const made = (n) => `02:00:5e:00:53:${hex(n)}`;

export function lan(
	id,
	{
		mac: address,
		reported = null,
		given = null,
		ip = null,
		network = "n1",
		first = "2026-11-01T00:00:00Z",
		guest = null,
		missing = { since: null, days: 0 },
		driver = "unifi"
	} = {}
) {
	return {
		driver,
		id,
		place: "lan",
		mac: address,
		guest,
		shared: false,
		first,
		name: { given, reported },
		addresses: ip ? [{ value: ip, network }] : [],
		hints: { addresses: [] },
		missing
	};
}

export function overlay(
	id,
	{ reported = null, given = null, ip = null, hints = [], shared = false, first = "2026-11-01T00:00:00Z" } = {}
) {
	return {
		driver: "tailscale",
		id,
		place: "overlay",
		mac: null,
		guest: null,
		shared,
		first,
		name: { given, reported },
		addresses: ip ? [{ value: ip }] : [],
		hints: { addresses: hints },
		missing: { since: null, days: 0 }
	};
}

export function freeze(value) {
	if (value && typeof value === "object") {
		for (const inner of Object.values(value)) freeze(inner);
		Object.freeze(value);
	}
	return value;
}

let last = 0;

/**
 * One round on frozen input, with ids given to new machines as the sync would. Every round is also checked to be
 * settled: the same devices on the result change nothing.
 */
export function round(devices, machines = [], { refuse = [], now = NOW } = {}) {
	const input = (value) => freeze(structuredClone(value));
	const result = claim({ machines: input(machines), devices: input(devices), refuse, limit: 63, now });
	const again = claim({ machines: input(result.machines), devices: input(devices), refuse, limit: 63, now: later(100000) });
	expect(again.machines).toEqual(result.machines);
	expect(again.asks).toEqual(result.asks);
	expect(again.why).toEqual(result.why);
	expect(again.merged).toEqual([]);
	for (const machine of result.machines) machine.id ??= `m${++last}`;
	return result;
}

/** The machine that has the device with this id. */
export const of = (machines, id) => machines.find((machine) => machine.devices.some((device) => device.id === id));
export const held = (machines, id) => of(machines, id).name.held;

/** A copy of the machines with one of them changed, as a save on the page would. */
export function edit(machines, id, change) {
	const copy = structuredClone(machines);
	change(of(copy, id));
	return copy;
}
export const hide = (machines, id) => edit(machines, id, (machine) => (machine.hidden = true));
export const show = (machines, id) => edit(machines, id, (machine) => (machine.hidden = false));
export const type = (machines, id, name) => edit(machines, id, (machine) => (machine.name.custom = name));

/** The answer "no" for two devices, stored on both machines. */
export function answerNo(machines, a, b) {
	const copy = structuredClone(machines);
	const refOf = (id) => {
		const { driver, mac: address } = of(copy, id).devices.find((device) => device.id === id);
		return { driver, id, mac: address };
	};
	of(copy, a).same.no.push(refOf(b));
	of(copy, b).same.no.push(refOf(a));
	return copy;
}

export function view(machines, id, devices, options = {}) {
	return published(of(machines, id), { devices, networks: NETWORKS, keep: 7, ...options });
}
export const rows = (machines, id, devices, options) => view(machines, id, devices, options).rows;
export const codesOf = (why) => why.map((reason) => reason.code);
export const reasons = (result, id) => codesOf(result.why.filter((reason) => reason.device.id === id));
export const asked = (result) => result.asks.map((ask) => [ask.because, ask.device.id, ask.other.id]);
