import type {Metadata} from 'next';
import {getTranslations} from 'next-intl/server';
import {weddingThemeCss} from '@/lib/theme';
import {getWeddingBySlug} from '@/lib/public-wedding';
import {notFound} from 'next/navigation';

/*
 * Guests share the wedding link in chats, so the preview should show the
 * couple's names instead of a generic title. The page itself stays out of
 * search engines (the root layout sets noindex).
 */
export async function generateMetadata({
                                           params,
                                       }: {
    params: Promise<{ locale: string; slug: string }>;
}): Promise<Metadata> {
    const {locale, slug} = await params;
    const wedding = await getWeddingBySlug(slug);
    if (!wedding) return {};

    const t = await getTranslations({locale, namespace: 'wedding'});
    const title = `${wedding.bride_name} & ${wedding.groom_name}`;
    const description = t('welcome');

    return {
        title,
        description,
        openGraph: {title, description},
        twitter: {title, description},
    };
}

export default async function WeddingLayout({
                                                children,
                                                params,
                                            }: {
    children: React.ReactNode;
    params: Promise<{ slug: string }>;
}) {
    const {slug} = await params
    const wedding = await getWeddingBySlug(slug);

    if (!wedding || !wedding.wedding_settings) {
        notFound()
    }

    const themeHue = wedding.wedding_settings.theme_hue ?? 355;
    const themeCss = weddingThemeCss(themeHue);

    return (
        <div style={{['--theme-override' as string]: '1'}}>
            <style dangerouslySetInnerHTML={{__html: themeCss}}/>
            {children}
        </div>
    );
}