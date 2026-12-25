import type { Metadata } from "next";
import { Cormorant_Garamond, Jost } from "next/font/google";
import "../globals.css";
import { cn } from "@/lib/utils";
import { ThemeProvider } from "@/contexts/theme-provider";
import { NextIntlClientProvider } from "next-intl";
import { getMessages, getTranslations } from "next-intl/server";
import { locales, publicMessageNamespaces } from "@/lib/i18n";
import { siteUrl } from "@/lib/site";
import { notFound } from "next/navigation";
import { Toaster } from "sonner";
import { headers } from "next/headers";

const cormorant = Cormorant_Garamond({
    subsets: ["latin"],
    weight: ["300", "400", "500", "600"],
    style: ["normal", "italic"],
    variable: "--font-cormorant",
    display: "swap",
});

const jost = Jost({
    subsets: ["latin"],
    weight: ["300", "400", "500", "600"],
    variable: "--font-jost",
    display: "swap",
});

export async function generateMetadata({
    params,
}: {
    params: Promise<{ locale: string }>;
}): Promise<Metadata> {
    const { locale } = await params;
    if (!locales.some((entry) => entry === locale)) return {};

    const t = await getTranslations({ locale, namespace: "landing.meta" });
    const title = t("title");
    const description = t("description");

    return {
        metadataBase: new URL(siteUrl()),
        title: { default: title, template: "%s · Wedora" },
        description,
        applicationName: "Wedora",
        openGraph: { type: "website", siteName: "Wedora", locale, title, description },
        twitter: { card: "summary_large_image", title, description },
        /*
         * Private by default. Wedding pages, personal RSVP links, galleries
         * and the admin area must never show up in search results; only the
         * marketing pages opt back in.
         */
        robots: { index: false, follow: false },
    };
}

export default async function RootLayout({
                                             children,
                                             params,
                                         }: {
    children: React.ReactNode;
    params: Promise<{
        locale: string;
    }>;
}) {
    const { locale } = await params;

    // Validate that the incoming `locale` parameter is valid
    if (!locales.some((entry) => entry === locale)) {
        notFound();
    }

    /*
     * Only the namespaces guest-facing client components use are sent to
     * the browser here. The admin and couple layouts provide the full
     * catalog for their own pages (tests/i18n-parity.mjs keeps this list
     * honest).
     */
    const allMessages = await getMessages();
    const messages = Object.fromEntries(
        publicMessageNamespaces.filter((name) => name in allMessages).map((name) => [name, allMessages[name]]),
    );

    // The locale proxy assigns a fresh nonce to each page request.
    const nonce = (await headers()).get("x-nonce") ?? undefined;

    return (
        <html
            lang={locale}
            className={cn(
                cormorant.variable,
                jost.variable,
                "font-sans",
            )}
            suppressHydrationWarning
        >
        <body className="font-sans antialiased">
        <NextIntlClientProvider messages={messages}>
            <ThemeProvider
                attribute="class"
                defaultTheme="system"
                enableSystem
                nonce={nonce}
            >
                {children}
                <Toaster />
            </ThemeProvider>
        </NextIntlClientProvider>
        </body>
        </html>
    );
}
