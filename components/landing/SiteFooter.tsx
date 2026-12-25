import {Heart} from 'lucide-react'
import {getTranslations} from 'next-intl/server'

import {Link} from '@/lib/navigation'

export async function SiteFooter() {
    const t = await getTranslations('landing')

    return (
        <footer className="px-6 py-10">
            <div
                className="mx-auto flex max-w-7xl flex-col items-center justify-between gap-6 border-t border-border/70 pt-8 lg:flex-row">
                <Link href="/" className="flex items-center gap-2">
                    <Heart
                        className="h-4 w-4 text-[hsl(var(--primary))]"
                        fill="currentColor"
                    />

                    <span className="font-serif text-lg">Wedora</span>
                </Link>

                <nav
                    aria-label="Wedora"
                    className="flex flex-wrap justify-center gap-x-6 gap-y-3 text-xs text-muted-foreground [&_a]:transition-colors [&_a:hover]:text-foreground"
                >
                    <a href="#features">{t('nav.features')}</a>
                    <a href="#pricing">{t('nav.pricing')}</a>
                    <a href="#faq">{t('faq.eyebrow')}</a>
                    <Link href="/demo">{t('nav.demo')}</Link>
                    {/* Couples who already have a wedding page had no way in from here. */}
                    <Link href="/couple/login">{t('nav.coupleLogin')}</Link>
                    <a href="mailto:contact@wedora.com">contact@wedora.com</a>
                </nav>

                <p className="text-xs text-muted-foreground">{t('footer')}</p>
            </div>
        </footer>
    )
}
