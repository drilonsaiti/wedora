import "server-only";

import { updateTag } from "next/cache";

/** Shows changed names, dates and event details to guests right away. For server actions. */
export function refreshPublicWedding(slug: string | null) {
    if (slug) updateTag(`wedding-${slug}`);
}
