import {getRequestConfig} from 'next-intl/server';
import {locales} from '@/lib/i18n';

export default getRequestConfig(async ({requestLocale}) => {
    let locale = await requestLocale;

    // Validate that the incoming `locale` parameter is valid
    if (!locale || !locales.includes(locale as any)) {
        locale = 'en';
    }

    return {
        locale,
        // One fixed zone, so dates format identically on the server and in every browser.
        timeZone: 'UTC',
        messages: (await import(`@/messages/${locale}.json`)).default
    };
});
