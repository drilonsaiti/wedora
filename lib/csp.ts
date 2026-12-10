const isDev = process.env.NODE_ENV !== 'production'

export function buildContentSecurityPolicy(nonce: string): string {
    const supabaseOrigin = process.env.NEXT_PUBLIC_SUPABASE_URL
        ? new URL(process.env.NEXT_PUBLIC_SUPABASE_URL).origin
        : "";
    return [
        "default-src 'self'",
        // Dev needs 'unsafe-eval' and 'unsafe-inline' for Turbopack/HMR's
        // own bootstrap scripts, which aren't stable/nonce-able builds.
        // Production allows only 'self' plus this request's nonce.
        isDev
            ? "script-src 'self' 'unsafe-inline' 'unsafe-eval'"
            : `script-src 'self' 'nonce-${nonce}'`,
        // Two layouts render a per-wedding/per-demo <style> tag with
        // dynamically computed CSS custom properties (the wedding's theme
        // color) -- genuinely per-request content, so it can't be
        // hash-allowlisted; inline styles are a much lower-severity CSP
        // gap than inline scripts (no way to exfiltrate data or run
        // arbitrary logic through them), so 'unsafe-inline' here is a
        // deliberate, scoped trade-off, not an oversight.
        "style-src 'self' 'unsafe-inline'",
        // blob: for client-side photo previews (URL.createObjectURL on
        // the selected file before upload); the Supabase host for
        // storage-served photo/thumbnail images.
        `img-src 'self' blob: data: ${supabaseOrigin}`.trim(),
        "font-src 'self'",
        // next/font self-hosts the Google fonts this app uses at build
        // time (no runtime request to fonts.googleapis.com/gstatic.com),
        // and the Supabase host is for the browser Supabase client (auth
        // calls) used by the login/reset-password forms. Dev also needs
        // a websocket connection back to itself for HMR.
        isDev
            ? `connect-src 'self' ${supabaseOrigin} ws://localhost:* http://localhost:*`
            : `connect-src 'self' ${supabaseOrigin}`.trim(),
        "frame-ancestors 'none'",
        "form-action 'self'",
        "base-uri 'self'",
        "object-src 'none'",
    ].join('; ')
}