import { describe, expect, it } from "vitest";
import { refused, safe, typed } from "../src/lib/name.mjs";

const limit = 63;

function mulberry32(seed) {
	let a = seed >>> 0;
	return () => {
		a = (a + 0x6d2b79f5) >>> 0;
		let t = a;
		t = Math.imul(t ^ (t >>> 15), t | 1);
		t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
		return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
	};
}

describe("device names as text", () => {
	it("row 1: accents, apostrophes and everything else become a plain label", () => {
		expect(safe("Anna's Büro-Drucker", { limit })).toBe("annas-buro-drucker");
		expect(safe("Anna’s Büro-Drucker", { limit })).toBe("annas-buro-drucker");
		expect(safe(`${"a".repeat(62)} bbb`, { limit })).toBe("a".repeat(62));
		expect(safe("Straße 7", { limit })).toBe("strasse-7");
		expect(safe("Søren Łódź Æ", { limit })).toBe("soren-lodz-ae");
		expect(safe("🖨", { limit })).toBeNull();
		expect(safe(42, { limit })).toBeNull();
		expect(safe(null, { limit })).toBeNull();
	});

	it("row 2: making a safe name safe again changes nothing", () => {
		const letters = [..."aaaZ9 -_.'’ßøłæüÉΩжש中ﬁ①İǅ㍿🖨\u0301"];
		const random = mulberry32(2022);
		const texts = new Set();
		for (let i = 0; i < 1000; i++) {
			const length = Math.floor(random() * 24);
			let text = "";
			for (let n = 0; n < length; n++) text += letters[Math.floor(random() * letters.length)];
			texts.add(text);
			const options = { limit: 1 + Math.floor(random() * 12) };
			const name = safe(text, options);
			if (name !== null) {
				expect(name, text).toMatch(/^[a-z0-9]+(-[a-z0-9]+)*$/);
				expect(name.length).toBeLessThanOrEqual(options.limit);
			}
			expect(safe(name, options), text).toBe(name);
		}
		expect(texts.size).toBeGreaterThan(800);
	});

	it("row 5: a typed name is taken as it is or answered with a suggestion", () => {
		expect(typed("Büro NAS", { limit })).toEqual({ name: null, suggestion: "buro-nas" });
		expect(typed("buro-nas", { limit })).toEqual({ name: "buro-nas" });
		expect(typed("🖨", { limit })).toEqual({ name: null, suggestion: null });
	});

	it("extra: the names a device can't give itself", () => {
		const fixed = "wpad isatap localhost localdomain gateway router dns ns ns1 ns-2 www mail smtp imap autodiscover autoconfig digby";
		for (const name of fixed.split(" ")) expect(refused(name), name).toBe(true);
		expect(refused("nas")).toBe(false);
		expect(refused("nsa")).toBe(false);
		expect(refused("files", ["Files"])).toBe(true);
	});
});
