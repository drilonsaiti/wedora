/*
 * Date, time and place of a wedding, as shown to guests and written to their
 * calendar. Plain functions without a server or browser dependency.
 */
export type EventDetails = {
    venue_name: string | null;
    venue_address: string | null;
    /** Local time at the venue, "16:00:00" as Postgres returns it. */
    event_time: string | null;
    program: string | null;
};

const DAY_MS = 86_400_000;
const iso = (date: Date) => date.toISOString().slice(0, 10);
const utcDate = (date: string) => new Date(`${date}T00:00:00Z`);

/** Dates are compared in UTC everywhere, the same way the database does it. */
export const todayUtc = (now = new Date()) => iso(now);

export const daysBetween = (from: string, to: string) =>
    Math.round((utcDate(to).getTime() - utcDate(from).getTime()) / DAY_MS);

/** Whole days until a date: 0 is today, negative is the past. */
export const daysUntil = (date: string, now = new Date()) => daysBetween(iso(now), date);

export const addDays = (date: string, days: number) => iso(new Date(utcDate(date).getTime() + days * DAY_MS));

export const formatDaysUntil = (locale: string, days: number) =>
    new Intl.RelativeTimeFormat(locale, { numeric: "auto" }).format(days, "day");

export const hasEventDetails = (details: EventDetails) =>
    Boolean(details.venue_name || details.venue_address || details.event_time || details.program);

const place = (details: EventDetails) => [details.venue_name, details.venue_address].filter(Boolean).join(", ");

/** Opens the Google Maps app where installed, the website otherwise. */
export function directionsUrl(details: EventDetails): string | null {
    const query = place(details);
    return query ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(query)}` : null;
}

/** "16:00 Ceremony" becomes a time and a text; a line without a time is only text. */
export function parseProgram(program: string | null): { time: string | null; text: string }[] {
    return (program ?? "").split(/\r?\n/).map((line) => line.trim()).filter(Boolean).map((line) => {
        const match = /^(\d{1,2}[:.]\d{2})(?:\s*(?:h|Uhr))?[\s:–—-]+(.+)$/.exec(line);
        return match ? { time: match[1].replace(".", ":").padStart(5, "0"), text: match[2] } : { time: null, text: line };
    });
}

export type CalendarEvent = {
    title: string;
    date: string;
    details: EventDetails;
    /** Public address of the wedding page. */
    url: string;
};

/*
 * Times carry no zone ("floating"), so a guest who flies in still sees the
 * local start time. The end is not known; six hours keeps the evening busy.
 */
const ASSUMED_HOURS = 6;
function calendarTimes({ date, details }: CalendarEvent) {
    const compact = (value: string) => value.replace(/[-:]/g, "");
    if (!details.event_time) return { allDay: true, start: compact(date), end: compact(addDays(date, 1)) };
    const start = new Date(`${date}T${details.event_time.slice(0, 5)}:00Z`);
    const end = new Date(start.getTime() + ASSUMED_HOURS * 3_600_000);
    const local = (value: Date) => compact(value.toISOString().slice(0, 19));
    return { allDay: false, start: local(start), end: local(end) };
}

export function googleCalendarUrl(event: CalendarEvent): string {
    const { start, end } = calendarTimes(event);
    const query = new URLSearchParams({
        action: "TEMPLATE",
        text: event.title,
        dates: `${start}/${end}`,
        details: [event.details.program, event.url].filter(Boolean).join("\n\n"),
        location: place(event.details),
    });
    return `https://calendar.google.com/calendar/render?${query}`;
}

const escapeText = (value: string) => value
    .replace(/\\/g, "\\\\").replace(/;/g, "\\;").replace(/,/g, "\\,").replace(/\r\n|\r|\n/g, "\\n");

/** RFC 5545 allows 75 bytes per line; longer ones continue after a line break and a space. */
function foldLine(line: string): string {
    const encoder = new TextEncoder();
    const parts: string[] = [];
    let part = "";
    let size = 0;
    for (const character of line) {
        const bytes = encoder.encode(character).length;
        if (size + bytes > (parts.length ? 74 : 75)) {
            parts.push(part);
            part = "";
            size = 0;
        }
        part += character;
        size += bytes;
    }
    return [...parts, part].join("\r\n ");
}

export function buildCalendarFile(event: CalendarEvent & { uid: string }, now = new Date()): string {
    const { allDay, start, end } = calendarTimes(event);
    const type = allDay ? ";VALUE=DATE" : "";
    const location = place(event.details);
    const lines = [
        "BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Wedora//Wedding//EN", "CALSCALE:GREGORIAN", "METHOD:PUBLISH",
        "BEGIN:VEVENT",
        `UID:${event.uid}`,
        `DTSTAMP:${now.toISOString().slice(0, 19).replace(/[-:]/g, "")}Z`,
        `DTSTART${type}:${start}`,
        `DTEND${type}:${end}`,
        `SUMMARY:${escapeText(event.title)}`,
        ...(location ? [`LOCATION:${escapeText(location)}`] : []),
        `DESCRIPTION:${escapeText([event.details.program, event.url].filter(Boolean).join("\n\n"))}`,
        `URL:${event.url}`,
        "END:VEVENT", "END:VCALENDAR",
    ];
    return lines.map(foldLine).join("\r\n") + "\r\n";
}
