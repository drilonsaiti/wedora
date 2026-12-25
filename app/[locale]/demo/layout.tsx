import type {Metadata} from 'next';
import {getTranslations} from 'next-intl/server';
import {weddingThemeCss} from '@/lib/theme';
import {demoWedding} from '@/lib/demo-wedding';

// The demo uses sample data only, so it may be indexed like the landing page.
export const metadata: Metadata = {
    title: 'Demo',
    robots: {index: true, follow: true},
};

export default async function DemoLayout({
                                             children
                                         }: {
    children: React.ReactNode;
}) {
    const t = await getTranslations('wedding');

    const themeHue = demoWedding.wedding_settings.theme_hue;
    const themeCss = weddingThemeCss(themeHue);

    return (
        <div style={{['--theme-override' as string]: '1'}}>
            <style
                dangerouslySetInnerHTML={{__html: themeCss}}
            />

            <div
                className="fixed top-0 left-0 right-0 z-[60] bg-[hsl(var(--ink))] text-white text-center text-[10px] uppercase tracking-widest py-1.5 font-sans"
            >
                {t('demo.banner')}
            </div>

            <div className="pt-6">
                {children}
            </div>
        </div>
    );
}