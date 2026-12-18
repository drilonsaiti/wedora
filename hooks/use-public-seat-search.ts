"use client";

import { useEffect, useRef, useState } from "react";
import { findPublicSeat } from "@/actions/public-seating";
import { useDebouncedValue } from "@/hooks/use-debounced-value";
import { normalizeGuestName } from "@/lib/utils";
import type { PublicSeatGuest, PublicSeatLookup } from "@/types/seating";

/*
 * A pause long enough that most guests finish a word before a lookup goes
 * out: every lookup counts against the per-browser and per-network limits
 * that all guests on the venue Wi-Fi share.
 */
const SEARCH_DELAY_MS = 650;
const ERROR_RETRY_SECONDS = 4;
const MAX_RETRY_SECONDS = 30;

export function usePublicSeatSearch(weddingId: string | undefined, query: string, demoGuests?: PublicSeatGuest[]) {
    const normalizedQuery = normalizeGuestName(query);
    const hasSearch = normalizedQuery.length >= 3 && normalizedQuery.includes(" ");
    const debouncedQuery = useDebouncedValue(normalizedQuery, SEARCH_DELAY_MS);
    const [response, setResponse] = useState<{ query: string; lookup: PublicSeatLookup }>();
    const [attempt, setAttempt] = useState(0);
    // Answers already received in this visit; backspacing never repeats a lookup.
    const answers = useRef(new Map<string, PublicSeatLookup>());

    useEffect(() => {
        if (!weddingId || debouncedQuery.length < 3 || !debouncedQuery.includes(" ")) return;
        const known = answers.current.get(debouncedQuery);
        if (known) {
            setResponse({ query: debouncedQuery, lookup: known });
            return;
        }
        let current = true;
        void findPublicSeat(weddingId, debouncedQuery)
            .then((lookup) => {
                // Limits and failures are temporary, so only definite answers are remembered.
                if (lookup.status === "found" || lookup.status === "not_found") {
                    answers.current.set(debouncedQuery, lookup);
                }
                if (current) setResponse({ query: debouncedQuery, lookup });
            })
            .catch(() => { if (current) setResponse({ query: debouncedQuery, lookup: { status: "error" } }); });
        return () => { current = false; };
    }, [weddingId, debouncedQuery, attempt]);

    // A limit or a failed request is temporary: ask again once it should have cleared.
    const failedQuery = response && (response.lookup.status === "rate_limited" || response.lookup.status === "error")
        ? response : undefined;
    useEffect(() => {
        if (!failedQuery || failedQuery.query !== debouncedQuery) return;
        const seconds = failedQuery.lookup.status === "rate_limited"
            ? Math.min(Math.max(failedQuery.lookup.retryAfterSeconds, 1), MAX_RETRY_SECONDS)
            : ERROR_RETRY_SECONDS;
        const timer = setTimeout(() => {
            setResponse(undefined);
            setAttempt((value) => value + 1);
        }, seconds * 1000);
        return () => clearTimeout(timer);
    }, [failedQuery, debouncedQuery]);

    const lookup = response?.query === normalizedQuery ? response.lookup : undefined;
    const layout = lookup?.status === "found" ? lookup : null;
    const searching = Boolean(weddingId && hasSearch && !lookup);
    const results = layout ? [layout.guest] : !weddingId && hasSearch
        ? (demoGuests ?? []).filter(({ first_name, last_name }) =>
            normalizeGuestName(`${first_name} ${last_name}`) === normalizedQuery).slice(0, 1)
        : [];
    const unavailable = lookup?.status === "rate_limited" || lookup?.status === "error"
        ? { reason: lookup.status, retryAfterSeconds: lookup.status === "rate_limited" ? lookup.retryAfterSeconds : undefined }
        : null;
    return { normalizedQuery, hasSearch, searching, results, layout, unavailable };
}
