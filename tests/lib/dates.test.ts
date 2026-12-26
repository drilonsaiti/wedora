import { describe, expect, it } from "vitest";
import { formatDay } from "@/lib/dates";
import { locales } from "@/lib/i18n";

const options = { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" } as const;

describe("formatDay", () => {
    // Node has full language data, so it can check the two languages written out by hand.
    it.each(locales)("matches the standard format in %s for every month", (locale) => {
        for (let month = 1; month <= 12; month++) {
            const date = `2027-${String(month).padStart(2, "0")}-05`;
            const standard = new Intl.DateTimeFormat(locale, options);
            const short = new Intl.DateTimeFormat(locale, { ...options, month: "short" });
            expect(formatDay(locale, date)).toBe(standard.format(new Date(date)).replace(" г.", ""));
            expect(formatDay(locale, date, { month: "short" })).toBe(short.format(new Date(date)).replace(" г.", ""));
        }
    });

    it("adds a time and respects the zone", () => {
        const late = "2027-06-12T22:30:00Z";
        expect(formatDay("sq", late, { time: true })).toBe("12 qershor 2027, 22:30");
        expect(formatDay("mk", late, { time: true, timeZone: "Europe/Skopje" })).toBe("13 јуни 2027, 00:30");
        expect(formatDay("mk", late, { month: "short", year: false })).toBe("12 јун.");
        expect(formatDay("de", late, { timeZone: "Europe/Zurich" })).toBe("13. Juni 2027");
    });
});
