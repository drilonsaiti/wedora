import type { Metadata } from "next";
import type { ReactNode } from "react";
import { NextIntlClientProvider } from "next-intl";
import { getMessages } from "next-intl/server";

export const metadata: Metadata = {
    title: { absolute: "Wedora" },
};

/*
 * The root layout sends only guest-facing translations to the browser.
 * Pages in this area use the whole catalog, so it is provided here.
 */
export default async function CoupleAreaLayout({ children }: { children: ReactNode }) {
    return <NextIntlClientProvider messages={await getMessages()}>{children}</NextIntlClientProvider>;
}
