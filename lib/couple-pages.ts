/** The couple's own pages, in menu order. Also what a login may lead back to. */
export const couplePages = ["photos", "guests", "seating", "details"] as const;
export type CouplePage = (typeof couplePages)[number];

export const isCouplePage = (value: unknown): value is CouplePage =>
    (couplePages as readonly unknown[]).includes(value);
