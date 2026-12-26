"use client";

import { Armchair, CalendarHeart, Heart, Images, LogOut, Users } from "lucide-react";
import { useTranslations } from "next-intl";
import type { ReactNode } from "react";

import { signOutAction } from "@/actions/admin";
import { ThemeToggle } from "@/components/theme-toggle";
import { type CouplePage, couplePages } from "@/lib/couple-pages";
import { Link } from "@/lib/navigation";
import { cn } from "@/lib/utils";

const icons = { photos: Images, guests: Users, seating: Armchair, details: CalendarHeart };

/** Top bar of all pages for couples. On phones the menu has its own row. */
export function CoupleHeader({ weddingId, current, actions }: {
    weddingId: string;
    current: CouplePage;
    /** Buttons that belong to the current page, such as sharing the album. */
    actions?: ReactNode;
}) {
    const t = useTranslations("couple.nav");

    return (
        <header className="sticky top-0 z-40 border-b border-border/60 bg-background/85 backdrop-blur-xl">
            <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-x-4 px-4 sm:px-6 lg:h-16 lg:flex-nowrap">
                <Link href={`/couple/weddings/${weddingId}`} className="flex h-14 items-center gap-2.5" aria-label="Wedora">
                    <span className="flex h-8 w-8 items-center justify-center rounded-full bg-[hsl(var(--primary))] text-white shadow-sm">
                        <Heart className="h-3.5 w-3.5" fill="currentColor" />
                    </span>
                    <span className="font-serif text-xl tracking-tight text-foreground">Wedora</span>
                </Link>

                <nav
                    aria-label={t("label")}
                    className="order-last -mx-4 grid w-[calc(100%+2rem)] grid-cols-4 border-t border-border/60 px-2 sm:-mx-6 sm:w-[calc(100%+3rem)] sm:px-4 lg:order-none lg:mx-0 lg:ml-auto lg:flex lg:w-auto lg:gap-1 lg:border-0 lg:px-0"
                >
                    {couplePages.map((id) => {
                        const Icon = icons[id];
                        return (
                            <Link
                                key={id}
                                href={`/couple/weddings/${weddingId}/${id}`}
                                aria-current={id === current ? "page" : undefined}
                                className={cn(
                                    "flex h-11 items-center justify-center gap-2 border-b-2 border-transparent px-1 text-xs font-medium transition-colors hover:text-foreground lg:h-10 lg:rounded-full lg:border-0 lg:px-4 lg:hover:bg-secondary",
                                    id === current
                                        ? "border-[hsl(var(--primary))] text-foreground lg:bg-secondary"
                                        : "text-muted-foreground",
                                )}
                            >
                                <Icon aria-hidden className="hidden h-3.5 w-3.5 sm:block" strokeWidth={1.6} />
                                <span className="truncate">{t(id)}</span>
                            </Link>
                        );
                    })}
                </nav>

                <div className="flex items-center gap-1">
                    <ThemeToggle />
                    {actions}
                    <button
                        type="button"
                        onClick={() => void signOutAction("couple")}
                        aria-label={t("logout")}
                        className="ml-1 flex h-10 w-10 items-center justify-center rounded-full border border-border/70 bg-card text-muted-foreground transition hover:bg-secondary hover:text-foreground"
                    >
                        <LogOut aria-hidden className="h-3.5 w-3.5" strokeWidth={1.6} />
                    </button>
                </div>
            </div>
        </header>
    );
}
