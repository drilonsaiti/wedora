"use client";

import { Copy, Download, Loader2, MessageCircle, Search, Send, Share } from "lucide-react";
import { useVirtualizer } from "@tanstack/react-virtual";
import { useLocale, useTranslations } from "next-intl";
import { useMemo, useRef, useState, useSyncExternalStore } from "react";
import { toast } from "sonner";

import { getGuestReplyLinkAction } from "@/actions/couple";
import { CoupleHeader } from "@/components/couple/couple-header";
import { Modal } from "@/components/ui/modal";
import { downloadCsv } from "@/lib/csv";
import { formatDay } from "@/lib/dates";
import { cn } from "@/lib/utils";
import type { CoupleReply, RsvpStatus } from "@/types/seating";

const FILTERS = ["all", "confirmed", "pending", "declined"] as const;
type Filter = (typeof FILTERS)[number];

/** Finds "Đorđević" for "dordevic" and "Gëzim" for "gezim". */
const searchable = (text: string) => text.normalize("NFD").replace(/\p{M}/gu, "").replace(/đ/gi, "d").replace(/ı/g, "i").toLowerCase();

/** The open "send reply link" dialog. The text is null while the link is loading. */
type Invite = { guest: CoupleReply; text: string | null; failed: boolean };

const statusDot: Record<RsvpStatus, string> = {
    confirmed: "bg-emerald-600 dark:bg-emerald-400",
    declined: "bg-[hsl(var(--primary))]",
    pending: "bg-border",
};

export function CoupleGuestsView({ guests, weddingId, slug, rsvpDeadline, rsvpClosed, canSendLinks }: {
    guests: CoupleReply[];
    weddingId: string;
    slug: string;
    rsvpDeadline: string | null;
    rsvpClosed: boolean;
    /** The plan includes personal links and guest access is switched on. */
    canSendLinks: boolean;
}) {
    const t = useTranslations("couple.guests");
    const locale = useLocale();
    const [filter, setFilter] = useState<Filter>("all");
    const [search, setSearch] = useState("");
    const [invite, setInvite] = useState<Invite | null>(null);

    const counts = useMemo(() => {
        const result = { all: guests.length, confirmed: 0, pending: 0, declined: 0, people: 0 };
        for (const guest of guests) {
            result[guest.rsvp_status] += 1;
            if (guest.rsvp_status === "confirmed") result.people += guest.rsvp_party_size ?? 1;
        }
        return result;
    }, [guests]);

    const visible = useMemo(() => {
        const words = searchable(search).split(/\s+/).filter(Boolean);
        return guests.filter((guest) => {
            if (filter !== "all" && guest.rsvp_status !== filter) return false;
            const name = searchable(`${guest.first_name} ${guest.last_name}`);
            return words.every((word) => name.includes(word));
        });
    }, [guests, filter, search]);

    const deadline = rsvpDeadline && formatDay(locale, rsvpDeadline);

    const openInvite = async (guest: CoupleReply) => {
        const update = (change: Partial<Invite>) =>
            setInvite((current) => (current?.guest.id === guest.id ? { ...current, ...change } : current));

        setInvite({ guest, text: null, failed: false });
        const path = await getGuestReplyLinkAction(weddingId, guest.id).catch(() => null);
        if (!path) return update({ failed: true });
        const greeting = deadline
            ? t("invite.messageWithDeadline", { name: guest.first_name, date: deadline })
            : t("invite.message", { name: guest.first_name });
        update({ text: `${greeting}\n${window.location.origin}/${locale}${path}` });
    };

    const exportList = () => downloadCsv(`${slug}-guests.csv`, [
        [t("columns.firstName"), t("columns.lastName"), t("columns.reply"), t("columns.people"), t("columns.table"), t("columns.note")],
        ...guests.map((guest) => [
            guest.first_name, guest.last_name, t(`status.${guest.rsvp_status}`),
            guest.rsvp_status === "confirmed" ? String(guest.rsvp_party_size ?? 1) : "",
            guest.tables ? String(guest.tables.number) : "", guest.rsvp_note ?? "",
        ]),
    ]);

    return (
        <div className="min-h-screen bg-background">
            <CoupleHeader weddingId={weddingId} current="guests" />

            <main className="mx-auto max-w-4xl px-4 py-8 sm:px-6 sm:py-10">
                <h1 className="font-serif text-4xl font-light tracking-[-0.025em] text-foreground sm:text-5xl">{t("title")}</h1>

                <section className="mt-6 rounded-[1.5rem] border border-border/70 bg-card p-5 sm:p-7">
                    <p className="font-serif text-3xl font-light leading-tight text-foreground sm:text-4xl">
                        {t("people", { count: counts.people })}
                    </p>
                    <p className="mt-2 text-sm leading-6 text-muted-foreground">
                        {t("summary", { answered: counts.confirmed + counts.declined, total: counts.all })}
                        {deadline && ` ${rsvpClosed ? t("closedOn", { date: deadline }) : t("closesOn", { date: deadline })}`}
                    </p>
                    {counts.all > 0 && (
                        <div aria-hidden className="mt-4 flex h-2 gap-0.5 overflow-hidden rounded-full bg-secondary">
                            {(["confirmed", "declined"] as const).map((status) => counts[status] > 0 && (
                                <div
                                    key={status}
                                    className={statusDot[status]}
                                    style={{ width: `${(counts[status] / counts.all) * 100}%` }}
                                />
                            ))}
                        </div>
                    )}
                </section>

                <div className="mt-6 flex flex-col gap-3 sm:flex-row sm:items-center">
                    <div className="relative flex-1">
                        <Search aria-hidden className="pointer-events-none absolute left-4 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                        <input
                            type="search"
                            value={search}
                            onChange={(event) => setSearch(event.target.value)}
                            placeholder={t("search")}
                            aria-label={t("search")}
                            className="input-wedding h-12 pl-11 text-base sm:text-sm"
                        />
                    </div>
                    <button type="button" onClick={exportList} disabled={!guests.length} className="btn-secondary h-12 disabled:opacity-50">
                        <Download aria-hidden className="h-4 w-4" />
                        {t("download")}
                    </button>
                </div>

                <div role="group" aria-label={t("columns.reply")} className="mt-3 flex flex-wrap gap-2">
                    {FILTERS.map((option) => (
                        <button
                            key={option}
                            type="button"
                            aria-pressed={filter === option}
                            onClick={() => setFilter(option)}
                            className={cn(
                                "min-h-10 rounded-full border px-4 text-xs font-medium transition-colors",
                                filter === option
                                    ? "border-foreground bg-foreground text-background"
                                    : "border-border bg-card text-muted-foreground hover:text-foreground",
                            )}
                        >
                            {t(`status.${option}`)} <span className="tabular-nums">{counts[option]}</span>
                        </button>
                    ))}
                </div>

                <div className="mt-4 overflow-hidden rounded-[1.5rem] border border-border/70 bg-card">
                    {visible.length > 0 ? (
                        // Remounts on another filter, so the list starts at the top again.
                        <GuestList key={filter} guests={visible} onInvite={canSendLinks && !rsvpClosed ? openInvite : undefined} />
                    ) : (
                        <p className="px-6 py-12 text-center text-sm text-muted-foreground">
                            {guests.length ? t("noMatch") : t("empty")}
                        </p>
                    )}
                </div>
            </main>

            {invite && (
                <InviteDialog
                    {...invite}
                    onTextChange={(text) => setInvite({ ...invite, text })}
                    onClose={() => setInvite(null)}
                />
            )}
        </div>
    );
}

/** Renders only the rows in view, so a list of a thousand guests stays light. */
function GuestList({ guests, onInvite }: { guests: CoupleReply[]; onInvite?: (guest: CoupleReply) => void }) {
    "use no memo";

    const t = useTranslations("couple.guests");
    const scroller = useRef<HTMLDivElement>(null);
    const rows = useVirtualizer({
        count: guests.length,
        getScrollElement: () => scroller.current,
        estimateSize: () => 72,
        getItemKey: (index) => guests[index].id,
        overscan: 8,
    });

    return (
        <div ref={scroller} className="max-h-[70vh] overflow-y-auto" tabIndex={0} role="region" aria-label={t("title")}>
            <ul className="relative" style={{ height: rows.getTotalSize() }}>
                {rows.getVirtualItems().map((row) => {
                    const guest = guests[row.index];
                    const people = guest.rsvp_status === "confirmed" ? guest.rsvp_party_size ?? 1 : 0;
                    return (
                        <li
                            key={row.key}
                            data-index={row.index}
                            ref={rows.measureElement}
                            aria-setsize={guests.length}
                            aria-posinset={row.index + 1}
                            className={cn("absolute left-0 top-0 w-full px-5 py-4 sm:px-6", row.index > 0 && "border-t border-border/60")}
                            style={{ transform: `translateY(${row.start}px)` }}
                        >
                            <div className="flex items-center justify-between gap-4">
                                <div className="min-w-0">
                                    <p className="text-sm font-medium text-foreground [overflow-wrap:anywhere]">{guest.first_name} {guest.last_name}</p>
                                    <p className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
                                        <span className="flex items-center gap-1.5">
                                            <span aria-hidden className={cn("h-2 w-2 rounded-full", statusDot[guest.rsvp_status])} />
                                            {t(`status.${guest.rsvp_status}`)}
                                        </span>
                                        {people > 1 && <span>{t("partyOf", { count: people })}</span>}
                                        {guest.tables && <span>{t("table", { number: guest.tables.number })}</span>}
                                    </p>
                                </div>
                                {onInvite && guest.rsvp_status === "pending" && (
                                    <button
                                        type="button"
                                        onClick={() => onInvite(guest)}
                                        aria-label={t("invite.openFor", { name: `${guest.first_name} ${guest.last_name}` })}
                                        className="flex h-10 shrink-0 items-center gap-2 rounded-full border border-border px-4 text-xs font-medium text-foreground transition-colors hover:bg-secondary"
                                    >
                                        <Send aria-hidden className="h-3.5 w-3.5" />
                                        {t("invite.open")}
                                    </button>
                                )}
                            </div>
                            {guest.rsvp_note && (
                                <p className="mt-2 whitespace-pre-line break-words border-l-2 border-[hsl(var(--gold))] pl-3 text-sm leading-6 text-foreground">
                                    {guest.rsvp_note}
                                </p>
                            )}
                        </li>
                    );
                })}
            </ul>
        </div>
    );
}

const never = () => () => {};

/** The reply link with a ready message. Sent from the couple's own phone, so the guest knows who is asking. */
function InviteDialog({ guest, text, failed, onTextChange, onClose }: Invite & {
    onTextChange: (text: string) => void;
    onClose: () => void;
}) {
    const t = useTranslations("couple.guests.invite");
    // Phones offer every installed app here, Viber and SMS included; most desktop browsers have no share menu.
    const canShare = useSyncExternalStore(never, () => typeof navigator.share === "function", () => false);

    const copy = async () => {
        try {
            await navigator.clipboard.writeText(text ?? "");
            toast.success(t("copied"));
        } catch {
            toast.error(t("copyFailed"));
        }
    };

    return (
        <Modal open onClose={onClose}>
            <div>
                <h2 className="pr-10 font-serif text-2xl font-light leading-snug text-foreground">
                    {t("title", { name: `${guest.first_name} ${guest.last_name}` })}
                </h2>
                <p className="mt-2 text-sm leading-6 text-muted-foreground">{t("description")}</p>

                {failed ? (
                    <p role="alert" className="mt-5 text-sm text-destructive">{t("failed")}</p>
                ) : text === null ? (
                    <div role="status" className="flex h-40 items-center justify-center">
                        <Loader2 aria-label={t("loading")} className="h-5 w-5 animate-spin text-muted-foreground" />
                    </div>
                ) : (
                    <>
                        <textarea
                            value={text}
                            onChange={(event) => onTextChange(event.target.value)}
                            rows={6}
                            aria-label={t("textLabel")}
                            className="input-wedding mt-5 resize-y break-words py-3 text-base leading-6 sm:text-sm"
                        />
                        <div className="mt-4 flex flex-wrap gap-2">
                            <a
                                href={`https://wa.me/?text=${encodeURIComponent(text)}`}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="btn-primary min-h-11 flex-1 whitespace-nowrap px-4"
                            >
                                <MessageCircle aria-hidden className="h-4 w-4" />
                                WhatsApp
                            </a>
                            {canShare && (
                                <button
                                    type="button"
                                    // Closing the share menu rejects the promise; that is not an error.
                                    onClick={() => void navigator.share({ text }).catch(() => {})}
                                    className="btn-secondary min-h-11 flex-1 whitespace-nowrap px-4"
                                >
                                    <Share aria-hidden className="h-4 w-4" />
                                    {t("share")}
                                </button>
                            )}
                            <button type="button" onClick={() => void copy()} className="btn-secondary min-h-11 flex-1 whitespace-nowrap px-4">
                                <Copy aria-hidden className="h-4 w-4" />
                                {t("copy")}
                            </button>
                        </div>
                    </>
                )}
            </div>
        </Modal>
    );
}
