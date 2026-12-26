/*
 * Dates in every app language, the same on the server and in the browser.
 *
 * Chrome does not ship Albanian and Macedonian date formats and quietly
 * falls back to English ("June 12, 2027" in the middle of an Albanian
 * sentence). For those two languages the date is put together here. The
 * Macedonian "г." after the year is left out: it reads badly before a full stop.
 */
const monthNames: Record<string, { long: string[]; short: string[] }> = {
    sq: {
        long: ["janar", "shkurt", "mars", "prill", "maj", "qershor", "korrik", "gusht", "shtator", "tetor", "nëntor", "dhjetor"],
        short: ["jan", "shk", "mar", "pri", "maj", "qer", "korr", "gush", "sht", "tet", "nën", "dhj"],
    },
    mk: {
        long: ["јануари", "февруари", "март", "април", "мај", "јуни", "јули", "август", "септември", "октомври", "ноември", "декември"],
        short: ["јан.", "фев.", "мар.", "апр.", "мај", "јун.", "јул.", "авг.", "сеп.", "окт.", "ное.", "дек."],
    },
};

type Options = {
    /** Defaults to UTC, which keeps calendar dates on their day. Pass undefined for the viewer's own zone. */
    timeZone?: string;
    month?: "long" | "short";
    year?: boolean;
    time?: boolean;
};

/** "12 June 2027" in the reader's language; `value` is a date ("2027-06-12") or a full timestamp. */
export function formatDay(locale: string, value: string, options: Options = {}): string {
    const { month = "long", year = true, time = false } = options;
    const timeZone = "timeZone" in options ? options.timeZone : "UTC";
    const date = new Date(value);
    const names = monthNames[locale];
    const clock = time ? { hour: "2-digit", minute: "2-digit" } as const : {};

    if (!names) {
        return new Intl.DateTimeFormat(locale, {
            day: "numeric", month, ...(year ? { year: "numeric" } : {}), ...clock, timeZone,
        }).format(date);
    }
    const parts = Object.fromEntries(new Intl.DateTimeFormat("en", {
        day: "numeric", month: "numeric", year: "numeric", hour: "2-digit", minute: "2-digit", hourCycle: "h23", timeZone,
    }).formatToParts(date).map((part) => [part.type, part.value]));
    return [
        parts.day, " ", names[month][Number(parts.month) - 1],
        year ? ` ${parts.year}` : "",
        time ? `, ${parts.hour}:${parts.minute}` : "",
    ].join("");
}
