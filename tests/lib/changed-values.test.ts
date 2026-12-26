import { describe, expect, it } from "vitest";
import { changedValues } from "@/lib/changed-values";

describe("changedValues", () => {
    it("returns only what differs, including cleared fields and lists", () => {
        const before = { name: "Ana", hue: 210, addons: ["qrCode"], note: "x", on: true };
        expect(changedValues(before, { ...before, addons: ["qrCode"] })).toEqual({});
        expect(changedValues(before, { ...before, note: "", addons: [], on: false })).toEqual({ note: "", addons: [], on: false });
    });
});
