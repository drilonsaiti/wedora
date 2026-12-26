import { describe, expect, it } from "vitest";
import {
    buildCalendarFile, daysUntil, directionsUrl, googleCalendarUrl, hasEventDetails, parseProgram,
} from "@/lib/event-details";

const empty = { venue_name: null, venue_address: null, event_time: null, program: null };
const event = {
    title: "The wedding of Ana & Ben",
    date: "2027-06-12",
    details: { venue_name: "Hotel Panorama", venue_address: "Rruga 1, Tetovë", event_time: "20:30:00", program: "20:30 Dinner; dance, cake" },
    url: "https://wedora.test/en/ana-ben",
};
const unfold = (file: string) => file.replace(/\r\n /g, "").split("\r\n");

describe("dates", () => {
    it("counts whole days in UTC", () => {
        const lateEvening = new Date("2027-06-10T23:59:00Z");
        expect(daysUntil("2027-06-10", lateEvening)).toBe(0);
        expect(daysUntil("2027-06-12", lateEvening)).toBe(2);
        expect(daysUntil("2027-06-09", lateEvening)).toBe(-1);
    });
});

describe("programme", () => {
    it("splits a time from its text", () => {
        expect(parseProgram("16:00 Ceremony\r\n\r\n 9.30 – Coffee \n18:00 Uhr: Abendessen\nBring a jacket")).toEqual([
            { time: "16:00", text: "Ceremony" }, { time: "09:30", text: "Coffee" },
            { time: "18:00", text: "Abendessen" }, { time: null, text: "Bring a jacket" },
        ]);
        expect(parseProgram(null)).toEqual([]);
    });
});

describe("links", () => {
    it("shows nothing without details", () => {
        expect(hasEventDetails(empty)).toBe(false);
        expect(directionsUrl(empty)).toBeNull();
    });

    it("encodes whatever the address contains", () => {
        const url = new URL(directionsUrl({ ...empty, venue_address: "Rr. \"A&B\" #5, Prishtinë?x=1" })!);
        expect(url.origin + url.pathname).toBe("https://www.google.com/maps/search/");
        expect(url.searchParams.get("query")).toBe("Rr. \"A&B\" #5, Prishtinë?x=1");
        expect([...url.searchParams.keys()]).toEqual(["api", "query"]);
    });

    it("passes local times past midnight to Google Calendar", () => {
        const query = new URL(googleCalendarUrl(event)).searchParams;
        expect(query.get("dates")).toBe("20270612T203000/20270613T023000");
        expect(query.get("location")).toBe("Hotel Panorama, Rruga 1, Tetovë");
        expect(new URL(googleCalendarUrl({ ...event, date: "2027-12-31", details: { ...event.details, event_time: null } }))
            .searchParams.get("dates")).toBe("20271231/20280101");
    });
});

describe("calendar file", () => {
    it("writes local times without a zone and escapes text", () => {
        const lines = unfold(buildCalendarFile({ ...event, uid: "1@wedora" }, new Date("2027-01-02T03:04:05Z")));
        expect(lines).toContain("DTSTART:20270612T203000");
        expect(lines).toContain("DTEND:20270613T023000");
        expect(lines).toContain("DTSTAMP:20270102T030405Z");
        expect(lines).toContain("LOCATION:Hotel Panorama\\, Rruga 1\\, Tetovë");
        expect(lines).toContain("DESCRIPTION:20:30 Dinner\\; dance\\, cake\\n\\nhttps://wedora.test/en/ana-ben");
        expect(lines.at(-1)).toBe("");
    });

    it("is an all-day entry without a time", () => {
        const lines = unfold(buildCalendarFile({ ...event, uid: "1", details: { ...event.details, event_time: null } }));
        expect(lines).toContain("DTSTART;VALUE=DATE:20270612");
        expect(lines).toContain("DTEND;VALUE=DATE:20270613");
    });

    it("cannot be given extra properties through a name", () => {
        const file = buildCalendarFile({ ...event, uid: "1", title: "A\r\nATTENDEE:mailto:x@y.z\nEND:VEVENT" });
        expect(unfold(file).filter((line) => /^(ATTENDEE|END:VEVENT)/.test(line))).toEqual(["END:VEVENT"]);
    });

    it("keeps lines within 75 bytes without cutting characters", () => {
        const program = "Свадбена церемонија во црквата 💍 ".repeat(12);
        const file = buildCalendarFile({ ...event, uid: "1", details: { ...event.details, program } });
        for (const line of file.split("\r\n")) expect(new TextEncoder().encode(line).length).toBeLessThanOrEqual(75);
        expect(unfold(file).join()).toContain(program.trim());
        expect(file).not.toContain("\uFFFD");
    });
});
