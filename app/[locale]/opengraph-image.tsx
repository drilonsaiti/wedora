import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { ImageResponse } from "next/og";
import { getTranslations } from "next-intl/server";

import { defaultLocale, locales } from "@/lib/i18n";

/*
 * Link-preview image for the marketing pages, drawn in the brand's serif
 * and in the page's language. Wedding pages inherit it too, with their own
 * title text set in the wedding layout's metadata.
 */
export const alt = "Wedora";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

// Literal paths (and outputFileTracingIncludes in next.config.js) so the files ship with the server bundle.
const fontsDirectory = join(process.cwd(), "assets", "fonts");
const loadFonts = () => Promise.all([
    readFile(join(fontsDirectory, "cormorant-garamond-latin-300-normal.woff")),
    readFile(join(fontsDirectory, "cormorant-garamond-latin-ext-300-normal.woff")),
    readFile(join(fontsDirectory, "cormorant-garamond-cyrillic-300-normal.woff")),
]);

export default async function OpenGraphImage({ params }: { params: Promise<{ locale: string }> }) {
    const requested = (await params).locale;
    const locale = locales.find((entry) => entry === requested) ?? defaultLocale;
    const t = await getTranslations({ locale, namespace: "landing.hero" });
    const [latin, latinExt, cyrillic] = await loadFonts();

    return new ImageResponse(
        (
            <div
                style={{
                    width: "100%",
                    height: "100%",
                    display: "flex",
                    flexDirection: "column",
                    justifyContent: "space-between",
                    padding: "72px 84px",
                    backgroundColor: "#f9f6f1",
                    backgroundImage: "radial-gradient(circle at 78% 8%, #f1d9de 0%, rgba(241,217,222,0) 55%)",
                    color: "#261f1c",
                    // One family per subset: the renderer picks a single font per
                    // family name, then falls through this list glyph by glyph.
                    fontFamily: "Cormorant, CormorantExt, CormorantCyrillic",
                }}
            >
                <div style={{ display: "flex", alignItems: "center", gap: 20 }}>
                    <div
                        style={{
                            width: 64,
                            height: 64,
                            borderRadius: 32,
                            backgroundColor: "#9b4558",
                            display: "flex",
                            alignItems: "center",
                            justifyContent: "center",
                        }}
                    >
                        <svg width="28" height="28" viewBox="0 0 24 24" fill="#ffffff">
                            <path d="M19 14c1.49-1.46 3-3.21 3-5.5A5.5 5.5 0 0 0 16.5 3c-1.76 0-3 .5-4.5 2-1.5-1.5-2.74-2-4.5-2A5.5 5.5 0 0 0 2 8.500c0 2.300 1.500 4.050 3 5.500l7 7Z" />
                        </svg>
                    </div>
                    <div style={{ fontSize: 46 }}>Wedora</div>
                </div>

                <div style={{ display: "flex", flexDirection: "column", fontSize: 92, lineHeight: 1.04, letterSpacing: -2 }}>
                    <div>{t("titleLineOne")}</div>
                    <div>{t("titleLineTwo")}</div>
                </div>

                <div style={{ display: "flex", fontSize: 30, color: "#7d726c" }}>{t("eyebrow")}</div>
            </div>
        ),
        {
            ...size,
            fonts: [
                { name: "Cormorant", data: latin, weight: 300, style: "normal" },
                { name: "CormorantExt", data: latinExt, weight: 300, style: "normal" },
                { name: "CormorantCyrillic", data: cyrillic, weight: 300, style: "normal" },
            ],
        },
    );
}
