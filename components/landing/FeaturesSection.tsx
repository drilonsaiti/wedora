import type { ReactNode } from "react";
import { Camera, ClipboardCheck, LayoutGrid, MapPin, Palette, Search } from "lucide-react";
import { getTranslations } from "next-intl/server";

import { ThemeSwatchDemo } from "@/components/landing/ThemeSwatchDemo";
import { SectionHeading } from "@/components/ui/SectionHeading";

/*
 * Each card pairs its copy with a small, honest sketch of the real screen.
 * The sketches sit in their own space below (or beside) the text, so they
 * never run underneath it, whatever the language or screen width.
 */

const TABLES = [
    { x: 62, y: 104, number: 1, seated: 6 },
    { x: 170, y: 80, number: 2, seated: 8 },
    { x: 276, y: 110, number: 3, seated: 5 },
] as const;

function FloorPlanSketch() {
    return (
        <svg viewBox="0 0 340 172" aria-hidden className="w-full max-w-[340px]">
            {/* Head table */}
            <rect x="120" y="2" width="100" height="14" rx="7" fill="hsl(var(--secondary))" stroke="hsl(var(--border))" />

            {TABLES.map(({ x, y, number, seated }) => {
                const highlighted = number === 2;

                return (
                    <g key={number}>
                        {Array.from({ length: 8 }, (_, seat) => {
                            const angle = (seat / 8) * Math.PI * 2 - Math.PI / 2;

                            return (
                                <circle
                                    key={seat}
                                    cx={x + Math.cos(angle) * 37}
                                    cy={y + Math.sin(angle) * 37}
                                    r="5.5"
                                    fill={seat < seated ? (highlighted ? "hsl(var(--primary))" : "hsl(var(--muted-foreground) / 0.55)") : "hsl(var(--card))"}
                                    stroke={highlighted ? "hsl(var(--primary))" : "hsl(var(--border))"}
                                    strokeWidth="1.2"
                                />
                            );
                        })}

                        <circle
                            cx={x}
                            cy={y}
                            r="24"
                            fill={highlighted ? "hsl(var(--accent))" : "hsl(var(--background))"}
                            stroke={highlighted ? "hsl(var(--primary))" : "hsl(var(--border))"}
                            strokeWidth="1.5"
                        />

                        <text
                            x={x}
                            y={y + 6}
                            textAnchor="middle"
                            fontSize="17"
                            fontFamily="var(--font-cormorant), Georgia, serif"
                            fill={highlighted ? "hsl(var(--accent-foreground))" : "hsl(var(--foreground))"}
                        >
                            {number}
                        </text>
                    </g>
                );
            })}
        </svg>
    );
}

function Initials({ children, tone }: { children: string; tone: string }) {
    return (
        <span className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-[10px] font-semibold ${tone}`}>
            {children}
        </span>
    );
}

const TONES = {
    rose: "bg-rose-100 text-rose-700 dark:bg-rose-400/15 dark:text-rose-200",
    blue: "bg-blue-100 text-blue-700 dark:bg-blue-400/15 dark:text-blue-200",
    emerald: "bg-emerald-100 text-emerald-700 dark:bg-emerald-400/15 dark:text-emerald-200",
};

const BADGES = {
    confirmed: "border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-400/25 dark:bg-emerald-400/10 dark:text-emerald-300",
    pending: "border-border/70 bg-secondary/50 text-muted-foreground",
    declined: "border-rose-200 bg-rose-50 text-rose-700 dark:border-rose-400/25 dark:bg-rose-400/10 dark:text-rose-300",
};

function FeatureCard({
    icon: Icon,
    title,
    description,
    className,
    children,
    wide = false,
}: {
    icon: typeof MapPin;
    title: string;
    description: string;
    className: string;
    children: ReactNode;
    wide?: boolean;
}) {
    return (
        <article
            className={`flex flex-col gap-8 overflow-hidden rounded-[2rem] border border-border/70 bg-card p-7 shadow-sm md:p-9 ${
                wide ? "lg:flex-row lg:items-center lg:justify-between lg:gap-12" : ""
            } ${className}`}
        >
            <div className="max-w-md">
                <div className="mb-7 flex h-11 w-11 items-center justify-center rounded-xl bg-[hsl(var(--accent))] transition-colors">
                    <Icon className="h-5 w-5 text-[hsl(var(--primary))] transition-colors" strokeWidth={1.5} />
                </div>

                <h3 className="font-serif text-2xl font-light md:text-3xl">{title}</h3>

                <p className="mt-3 max-w-sm text-sm leading-6 text-muted-foreground">{description}</p>
            </div>

            <div className={wide ? "flex shrink-0" : "flex flex-1 items-end justify-end"}>{children}</div>
        </article>
    );
}

export async function FeaturesSection() {
    const t = await getTranslations("landing");
    const seating = await getTranslations("seating");
    const wedding = await getTranslations("wedding");
    const presets = await getTranslations("weddings.settingsPage.colorPresets");

    const item = (id: "seat" | "guests" | "rsvp" | "photos" | "theme") => ({
        title: t(`features.items.${id}.title`),
        description: t(`features.items.${id}.description`),
    });

    return (
        <section id="features" className="scroll-mt-24 px-6 py-24 lg:py-32">
            <div className="mx-auto max-w-7xl">
                <SectionHeading
                    eyebrow={t("features.eyebrow")}
                    title={t("features.title")}
                    description={t("features.description")}
                />

                <div className="mt-14 grid grid-cols-1 gap-5 lg:grid-cols-12">
                    <FeatureCard icon={MapPin} className="lg:col-span-7" {...item("seat")}>
                        <div aria-hidden className="w-full max-w-sm space-y-2">
                            <div className="flex items-center gap-2.5 rounded-xl border border-border bg-background px-3.5 py-3 text-xs">
                                <Search className="h-3.5 w-3.5 text-muted-foreground" strokeWidth={1.8} />
                                Emma Wilson
                            </div>

                            <div className="flex items-center justify-between gap-3 rounded-xl border border-[hsl(var(--primary))]/30 bg-background px-3.5 py-3">
                                <div className="flex min-w-0 items-center gap-3">
                                    <Initials tone={TONES.rose}>EW</Initials>

                                    <div className="min-w-0">
                                        <p className="truncate text-xs font-medium">Emma Wilson</p>

                                        <p className="truncate text-[11px] text-muted-foreground">
                                            {wedding("tableSeat", { number: 2, seat: 5 })}
                                        </p>
                                    </div>
                                </div>

                                <MapPin className="h-4 w-4 shrink-0 text-[hsl(var(--primary))]" strokeWidth={1.6} />
                            </div>
                        </div>
                    </FeatureCard>

                    <FeatureCard icon={LayoutGrid} className="lg:col-span-5" {...item("guests")}>
                        <FloorPlanSketch />
                    </FeatureCard>

                    <FeatureCard icon={ClipboardCheck} className="lg:col-span-5" {...item("rsvp")}>
                        <div aria-hidden className="w-full max-w-xs space-y-2">
                            {([
                                ["EW", "Emma Wilson", "confirmed", TONES.rose],
                                ["JC", "James Carter", "pending", TONES.blue],
                                ["ML", "Maria Lopez", "declined", TONES.emerald],
                            ] as const).map(([initials, name, status, tone]) => (
                                <div
                                    key={name}
                                    className="flex items-center justify-between gap-3 rounded-xl border border-border/70 bg-background px-3 py-2"
                                >
                                    <div className="flex min-w-0 items-center gap-2.5">
                                        <Initials tone={tone}>{initials}</Initials>
                                        <span className="truncate text-xs">{name}</span>
                                    </div>

                                    <span className={`shrink-0 rounded-full border px-2 py-0.5 text-[10px] font-medium ${BADGES[status]}`}>
                                        {seating(`rsvpStatus.${status}`)}
                                    </span>
                                </div>
                            ))}
                        </div>
                    </FeatureCard>

                    <FeatureCard icon={Camera} className="lg:col-span-7" {...item("photos")}>
                        <div aria-hidden className="w-full max-w-md">
                            <p className="mb-3 inline-flex items-center gap-2 rounded-full border border-border/70 bg-background px-3 py-1.5 text-[11px] font-medium">
                                <Camera className="h-3.5 w-3.5 text-[hsl(var(--primary))]" strokeWidth={1.6} />
                                {t("features.items.photos.newPhotos", { count: 12 })}
                            </p>

                            <div className="grid grid-cols-4 gap-2">
                                {[
                                    "from-[hsl(var(--blush))] to-[hsl(var(--secondary))]",
                                    "from-[hsl(var(--gold))]/35 to-[hsl(var(--accent))]",
                                    "from-[hsl(var(--secondary))] to-[hsl(var(--blush))]",
                                    "from-[hsl(var(--accent))] to-[hsl(var(--gold))]/30",
                                ].map((gradient, index) => (
                                    <div
                                        key={gradient}
                                        className={`aspect-[4/5] rounded-xl bg-gradient-to-br ${gradient} ${index % 2 ? "mt-3" : ""}`}
                                    />
                                ))}
                            </div>
                        </div>
                    </FeatureCard>

                    <FeatureCard icon={Palette} className="lg:col-span-12" wide {...item("theme")}>
                        <ThemeSwatchDemo
                            label={t("features.items.theme.swatchLabel")}
                            seatLabel={t("features.items.seat.title")}
                            swatches={[
                                { id: "rose", hue: 347, name: presets("rose") },
                                { id: "ocean", hue: 205, name: presets("ocean") },
                                { id: "sage", hue: 150, name: presets("sage") },
                                { id: "violet", hue: 265, name: presets("violet") },
                                { id: "terracotta", hue: 25, name: presets("terracotta") },
                            ]}
                        />
                    </FeatureCard>
                </div>
            </div>
        </section>
    );
}
