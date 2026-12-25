"use client";

import { useState } from "react";
import { Heart } from "lucide-react";

import { weddingThemeCss } from "@/lib/theme";

export type ThemeSwatch = { id: string; hue: number; name: string };

/*
 * A working sample of the "custom theme" feature: picking a colour applies
 * the same generated palette a wedding page gets, to this whole page.
 * The first swatch is the page's own colour and removes the override.
 */
export function ThemeSwatchDemo({
    label,
    seatLabel,
    swatches,
}: {
    label: string;
    seatLabel: string;
    swatches: ThemeSwatch[];
}) {
    const [selectedId, setSelectedId] = useState(swatches[0].id);
    const selected = swatches.find((swatch) => swatch.id === selectedId) ?? swatches[0];

    return (
        <div className="flex w-full flex-col gap-6 sm:flex-row sm:items-center sm:justify-between lg:w-auto lg:justify-end lg:gap-10">
            {selected.id !== swatches[0].id && (
                <style dangerouslySetInnerHTML={{ __html: weddingThemeCss(selected.hue) }} />
            )}

            <div>
                <p className="mb-3 text-xs text-muted-foreground" id="theme-swatch-label">
                    {label}
                </p>

                <div role="group" aria-labelledby="theme-swatch-label" className="flex gap-2.5">
                    {swatches.map((swatch) => (
                        <button
                            key={swatch.id}
                            type="button"
                            title={swatch.name}
                            aria-label={swatch.name}
                            aria-pressed={swatch.id === selected.id}
                            onClick={() => setSelectedId(swatch.id)}
                            style={{ backgroundColor: `hsl(${swatch.hue} 36% 46%)` }}
                            className="h-10 w-10 rounded-full border-[3px] border-card shadow-sm outline-none ring-1 ring-border transition-shadow focus-visible:ring-2 focus-visible:ring-foreground aria-pressed:ring-2 aria-pressed:ring-foreground"
                        />
                    ))}
                </div>
            </div>

            <div aria-hidden className="w-full max-w-[240px] rounded-2xl border border-border/70 bg-background p-5 text-center shadow-sm">
                <div className="mx-auto mb-3 flex h-8 w-8 items-center justify-center rounded-full bg-[hsl(var(--primary))] text-[hsl(var(--primary-foreground))] transition-colors">
                    <Heart className="h-3.5 w-3.5" fill="currentColor" />
                </div>

                <p className="font-serif text-xl leading-tight">
                    Sofia <span className="text-[hsl(var(--primary))] transition-colors">&amp;</span> James
                </p>

                <p className="mt-3 rounded-full bg-[hsl(var(--accent))] px-3 py-1.5 text-[11px] font-medium text-[hsl(var(--accent-foreground))] transition-colors">
                    {seatLabel}
                </p>
            </div>
        </div>
    );
}
