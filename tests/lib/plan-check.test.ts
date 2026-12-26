import { describe, expect, it } from "vitest";
import { albumEndsOn, addonsInUse, retentionAfterChange, suggestPlan, usedBeyondPlan } from "@/lib/plan-check";

const nothing = { photos: false, guests: 0, seating: false, gallery: false, personal_links: false, api: false };

describe("plans that do not fit", () => {
    it("finds what a reset wedding uses beyond Basic", () => {
        const usage = { ...nothing, photos: true, seating: true, guests: 210 };
        expect(usedBeyondPlan("basic", [], usage)).toEqual(["photos", "seating", "guests"]);
        expect(suggestPlan("basic", [], usage)).toBe("premium");
    });

    it("says nothing about weddings within their plan and add-ons", () => {
        expect(usedBeyondPlan("basic", [], { ...nothing, guests: 150 })).toEqual([]);
        expect(usedBeyondPlan("basic", ["photoGallery", "tableArrangement"], { ...nothing, photos: true, gallery: true, seating: true })).toEqual([]);
        expect(usedBeyondPlan("unlimited", ["rsvpApiAccess"], { photos: true, guests: 5000, seating: true, gallery: true, personal_links: true, api: true })).toEqual([]);
    });

    it.each([
        [{ ...nothing, personal_links: true }, "unlimited"],
        [{ ...nothing, guests: 301 }, "unlimited"],
        [{ ...nothing, guests: 300 }, "premium"],
    ])("suggests the smallest plan that covers the use", (usage, plan) => expect(suggestPlan("basic", [], usage)).toBe(plan));

    it("keeps the plan and restores the add-on when only the API is missing", () => {
        const usage = { ...nothing, api: true };
        expect(usedBeyondPlan("premium", [], usage)).toEqual(["api"]);
        expect(suggestPlan("premium", [], usage)).toBe("premium");
        expect(addonsInUse(["qrCode"], true)).toEqual(["qrCode", "rsvpApiAccess"]);
        expect(addonsInUse(["rsvpApiAccess"], true)).toEqual(["rsvpApiAccess"]);
        expect(addonsInUse(null, false)).toEqual([]);
    });
});

describe("how long an album is kept after a change", () => {
    const today = "2027-06-15";
    const end = (weddingDate: string, storageDays: number, before: { weddingDate: string | null; days: number | null }) =>
        albumEndsOn(weddingDate, retentionAfterChange({ storageDays, weddingDate, before, today }));

    it("follows the plan when the end is far away", () => {
        expect(end("2027-08-01", 30, { weddingDate: "2027-08-01", days: 365 })).toBe("2027-08-31");
        expect(end("2027-06-01", 365, { weddingDate: "2027-06-01", days: 30 })).toBe("2028-05-31");
    });

    it("leaves two weeks when the album would disappear tonight", () => {
        expect(end("2027-05-01", 30, { weddingDate: "2027-05-01", days: 365 })).toBe("2027-06-29");
        expect(end("2027-01-01", 90, { weddingDate: "2027-01-01", days: null })).toBe("2027-04-01");
    });

    it("does the same when the wedding date is moved into the past by mistake", () => {
        expect(end("2026-06-20", 90, { weddingDate: "2027-06-20", days: 90 })).toBe("2027-06-29");
    });

    it("never keeps an album longer than before, and never twice", () => {
        expect(end("2027-05-01", 30, { weddingDate: "2027-05-01", days: 50 })).toBe("2027-06-20");
        const days = retentionAfterChange({ storageDays: 30, weddingDate: "2027-05-01", before: { weddingDate: "2027-05-01", days: 365 }, today });
        expect(retentionAfterChange({ storageDays: 30, weddingDate: "2027-05-01", before: { weddingDate: "2027-05-01", days }, today: "2027-06-28" })).toBe(days);
    });

    it("stays within what the database accepts", () => {
        expect(retentionAfterChange({ storageDays: 30, weddingDate: "1999-01-01", before: { weddingDate: "2027-06-20", days: 90 }, today })).toBe(3650);
        expect(retentionAfterChange({ storageDays: 30, weddingDate: null, before: { weddingDate: null, days: null }, today })).toBe(30);
    });
});
