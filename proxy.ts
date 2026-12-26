import { randomBytes } from "node:crypto";
import { createServerClient, type CookieOptions } from "@supabase/ssr";
import { type NextRequest, NextResponse } from "next/server";
import createI18nMiddleware from "next-intl/middleware";

import type { Database } from "@/types/database";
import { isCouplePage } from "@/lib/couple-pages";
import { defaultLocale, locales } from "@/lib/i18n";
import { createUploadSession, readUploadSession, uploadCookie, uploadSessionSeconds } from "@/lib/upload-session";
import { buildContentSecurityPolicy } from "@/lib/csp";

const localize = createI18nMiddleware({ locales, defaultLocale, localePrefix: "always" });
const localePrefix = new RegExp(`^/(${locales.join("|")})(?=/|$)`);
const protectedPath = /^\/(admin|couple)\/weddings(?:\/|$)/;
// Wedding pages where guests search or upload; they share one signed browser session for rate limits.
const guestPage = /^\/(?!(?:admin|couple|demo|gallery|success)(?:\/|$))[^/]+(?:\/(?:find-seat|upload))?$/;

export async function proxy(request: NextRequest) {
    const locale = request.nextUrl.pathname.match(localePrefix)?.[1];
    const path = request.nextUrl.pathname.replace(localePrefix, "") || "/";
    const nonce = randomBytes(18).toString("base64");
    const policy = buildContentSecurityPolicy(nonce);
    request.headers.set("x-nonce", nonce);
    request.headers.set("Content-Security-Policy", policy);

    const pendingCookies: { name: string; value: string; options: CookieOptions }[] = [];
    let response: NextResponse | undefined;
    if (locale && /^\/(admin|couple)(?:\/|$)/.test(path)) {
        const auth = createServerClient<Database>(
            process.env.NEXT_PUBLIC_SUPABASE_URL!,
            process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
            {
                cookieOptions: { secure: request.nextUrl.protocol === "https:" },
                cookies: {
                    getAll: () => request.cookies.getAll(),
                    setAll(cookies) {
                        for (const cookie of cookies) {
                            request.cookies.set(cookie.name, cookie.value);
                            pendingCookies.push(cookie);
                        }
                    },
                },
            },
        );
        // Runs for every prefetched link too, a dozen at a time. With Supabase's
        // asymmetric signing keys the token is verified here, without a
        // request. This only redirects early: pages ask Supabase Auth again themselves.
        const { data } = await auth.auth.getClaims();
        const role = data?.claims.app_metadata?.role;
        if (protectedPath.test(path) && (!data || (path.startsWith("/couple/") && role !== "couple"))) {
            const destination = request.nextUrl.clone();
            destination.pathname = `/${locale}/${path.startsWith("/couple/") ? "couple" : "admin"}/login`;
            // Links in emails lead to a page; open it after the login.
            const page = path.match(/^\/couple\/weddings\/[^/]+\/([^/]+)$/)?.[1];
            destination.search = isCouplePage(page) ? `?next=${page}` : "";
            response = NextResponse.redirect(destination);
        }
    }
    if (!response && /%25/i.test(path)) {
        // An encoded "%" is never part of a real address. next-intl decodes it once
        // too often, which answered 500; show the normal "not found" page instead.
        const missing = request.nextUrl.clone();
        missing.pathname = `/${locale ?? defaultLocale}/-`;
        response = NextResponse.rewrite(missing, { request: { headers: request.headers } });
    }
    response ??= localize(request);
    if (locale && request.method === "GET" && guestPage.test(path) &&
        !readUploadSession(request.cookies.get(uploadCookie)?.value)) {
        response.cookies.set(uploadCookie, createUploadSession(), {
            maxAge: uploadSessionSeconds, httpOnly: true, sameSite: "lax", path: "/",
            secure: process.env.NODE_ENV === "production",
        });
    }
    response.headers.set("Content-Security-Policy", policy);
    if (/^\/gallery\/|^\/[^/]+\/g\//.test(path)) {
        response.headers.set("Referrer-Policy", "no-referrer");
        response.headers.set("Cache-Control", "private, no-store");
        response.headers.set("X-Robots-Tag", "noindex, nofollow");
    }
    for (const { name, value, options } of pendingCookies) response.cookies.set(name, value, options);
    return response;
}

export const config = {
    matcher: ["/", "/((?!api(?:/|$)|_next(?:/|$)|.*\\..*).*)"],
};
