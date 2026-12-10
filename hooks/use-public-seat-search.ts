"use client";

import { useEffect, useState } from "react";
import { findPublicSeat } from "@/actions/public-seating";
import { useDebouncedValue } from "@/hooks/use-debounced-value";
import { normalizeGuestName } from "@/lib/utils";
import type { PublicSeatResult, PublicSeatGuest } from "@/types/seating";

export function usePublicSeatSearch(weddingId: string | undefined, query: string, demoGuests?: PublicSeatGuest[]) {
    const normalizedQuery = normalizeGuestName(query);
    const hasSearch = normalizedQuery.length >= 3 && normalizedQuery.includes(" ");
    const debouncedQuery = useDebouncedValue(normalizedQuery, 400);
    const [response, setResponse] = useState<{ query: string; result: PublicSeatResult | null }>();

    useEffect(() => {
        if (!weddingId || debouncedQuery.length < 3 || !debouncedQuery.includes(" ")) return;
        let current = true;
        void findPublicSeat(weddingId, debouncedQuery)
            .then((result) => { if (current) setResponse({ query: debouncedQuery, result }); })
            .catch(() => { if (current) setResponse({ query: debouncedQuery, result: null }); });
        return () => { current = false; };
    }, [weddingId, debouncedQuery]);

    const result = response?.query === normalizedQuery ? response.result : null;
    const searching = Boolean(weddingId && hasSearch && response?.query !== normalizedQuery);
    const results = result ? [result.guest] : !weddingId && hasSearch
        ? (demoGuests ?? []).filter(({ first_name, last_name }) =>
            normalizeGuestName(`${first_name} ${last_name}`) === normalizedQuery).slice(0, 1)
        : [];
    return { normalizedQuery, hasSearch, searching, results, layout: result };
}

