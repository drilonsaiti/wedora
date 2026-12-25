export const locales = ['en', 'de', 'fr', 'it', 'tr', 'sq', 'mk'] as const;
export const defaultLocale = 'en' as const;

export type Locale = (typeof locales)[number];

export const localeNames: Record<Locale, string> = {
    en: 'English',
    de: 'Deutsch',
    fr: 'Français',
    it: 'Italiano',
    tr: 'Türkçe',
    sq: 'Shqip',
    mk: 'Македонски'
};


/*
 * Top-level message namespaces that client components on guest-facing and
 * marketing pages read. Everything else (dashboard, admin forms, login…)
 * is only sent to the browser inside the admin and couple areas.
 */
export const publicMessageNamespaces = [
    'common',
    'errors',
    'gallery',
    'guestLink',
    'pricing',
    'seating',
    'validation',
    'wedding',
] as const;
