import {Link} from '@/lib/navigation'
import {ArrowRight, Heart} from 'lucide-react'
import {getTranslations} from 'next-intl/server'

export async function FinalCtaSection() {
    const t = await getTranslations('landing')

    return (
        <section className="px-6 pb-10">
            <div
                className="relative mx-auto max-w-7xl overflow-hidden rounded-[2.5rem] bg-[hsl(var(--primary))] px-7 py-20 text-center text-white transition-colors dark:bg-[hsl(var(--accent))] sm:px-12 lg:py-24">
                <div
                    aria-hidden
                    className="absolute left-1/2 top-0 h-72 w-72 -translate-x-1/2 -translate-y-1/2 rounded-full bg-white/10 blur-3xl"
                />

                <div className="relative mx-auto max-w-2xl">
                    <Heart className="mx-auto mb-6 h-5 w-5" fill="currentColor"/>

                    <h2 className="font-serif text-4xl font-light tracking-tight [text-wrap:balance] sm:text-5xl">
                        {t('finalCta.title')}
                    </h2>

                    <p className="mx-auto mt-5 max-w-lg text-sm leading-7 text-white/85">
                        {t('finalCta.description')}
                    </p>

                    <div className="mt-8 flex flex-col items-center justify-center gap-3 sm:flex-row">
                        <Link
                            href="/demo"
                            className="inline-flex items-center gap-2 rounded-full bg-white px-7 py-3.5 text-sm font-medium text-[hsl(var(--ink))] transition hover:bg-white/90"
                        >
                            {t('finalCta.button')}
                            <ArrowRight className="h-4 w-4"/>
                        </Link>

                        <a
                            href="#pricing"
                            className="inline-flex items-center rounded-full border border-white/40 px-7 py-3.5 text-sm font-medium text-white transition hover:bg-white/10"
                        >
                            {t('nav.pricing')}
                        </a>
                    </div>
                </div>
            </div>
        </section>
    )
}