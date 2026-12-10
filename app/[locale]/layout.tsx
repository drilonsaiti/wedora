import type { Metadata } from "next";
import { Cormorant_Garamond, Geist, Jost } from "next/font/google";
import "../globals.css";
import { cn } from "@/lib/utils";
import { ThemeProvider } from "@/contexts/theme-provider";
import { NextIntlClientProvider } from "next-intl";
import { getMessages } from "next-intl/server";
import { locales } from "@/lib/i18n";
import { notFound } from "next/navigation";
import { Toaster } from "sonner";
import { headers } from "next/headers";

const geist = Geist({ subsets: ["latin"], variable: "--font-sans" });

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

export const metadata: Metadata = {
    title: "Wedding Photos",
    description: "Share your wedding memories",
};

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

    // Providing all messages to the client
    // side is the easiest way to get started
    const messages = await getMessages();

    // The locale proxy assigns a fresh nonce to each page request.
    const nonce = (await headers()).get("x-nonce") ?? undefined;

    return (
        <html
            lang={locale}
            className={cn(
                cormorant.variable,
                jost.variable,
                "font-sans",
                geist.variable,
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
