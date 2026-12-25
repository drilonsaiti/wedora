import type { Metadata } from "next";
import { headers } from "next/headers";
import { getTranslations } from "next-intl/server";

import { PricingSection } from "@/components/pricing-section";
import { SiteHeader } from "@/components/landing/SiteHeader";
import { HeroSection } from "@/components/landing/HeroSection";
import { ValueSection } from "@/components/landing/ValueSection";
import { FeaturesSection } from "@/components/landing/FeaturesSection";
import { HowItWorksSection } from "@/components/landing/HowItWorksSection";
import { FaqSection } from "@/components/landing/FaqSection";
import { FinalCtaSection } from "@/components/landing/FinalCtaSection";
import { SiteFooter } from "@/components/landing/SiteFooter";
import { TIER_PRICES } from "@/lib/pricing-tiers";
import { languageAlternates, siteUrl } from "@/lib/site";

type Props = { params: Promise<{ locale: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
    const { locale } = await params;

    return {
        alternates: { canonical: `/${locale}`, languages: languageAlternates() },
        openGraph: { url: `/${locale}` },
        // The marketing page is the one place search engines are welcome.
        robots: { index: true, follow: true },
    };
}

export default async function PortfolioLandingPage({ params }: Props) {
    const { locale } = await params;
    const t = await getTranslations({ locale, namespace: "landing.meta" });
    const nonce = (await headers()).get("x-nonce") ?? undefined;

    const prices = Object.values(TIER_PRICES);
    const structuredData = {
        "@context": "https://schema.org",
        "@type": "SoftwareApplication",
        name: "Wedora",
        applicationCategory: "LifestyleApplication",
        operatingSystem: "Web",
        url: `${siteUrl()}/${locale}`,
        inLanguage: locale,
        description: t("description"),
        offers: {
            "@type": "AggregateOffer",
            priceCurrency: "EUR",
            lowPrice: Math.min(...prices),
            highPrice: Math.max(...prices),
            offerCount: prices.length,
        },
    };

    return (
        <main className="min-h-screen overflow-hidden bg-background text-foreground">
            <script
                type="application/ld+json"
                nonce={nonce}
                // "<" is escaped so translated text can never close the script element.
                dangerouslySetInnerHTML={{ __html: JSON.stringify(structuredData).replace(/</g, "\\u003c") }}
            />

            <SiteHeader />
            <HeroSection />
            <ValueSection />
            <FeaturesSection />
            <HowItWorksSection />

            <section id="pricing" className="scroll-mt-24 px-6 py-24 lg:py-32">
                <PricingSection />
            </section>

            <FaqSection />
            <FinalCtaSection />
            <SiteFooter />
        </main>
    );
}
