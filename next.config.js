const createNextIntlPlugin = require('next-intl/plugin');

const withNextIntl = createNextIntlPlugin();

const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL
    ? new URL(process.env.NEXT_PUBLIC_SUPABASE_URL)
    : null;

/** @type {import('next').NextConfig} */
const nextConfig = {
    serverExternalPackages: ["heic-decode"],
    images: {
        remotePatterns: supabaseUrl ? [{
            protocol: supabaseUrl.protocol.slice(0, -1),
            hostname: supabaseUrl.hostname,
            port: supabaseUrl.port,
            pathname: '/storage/v1/object/**',
        }] : [],
    },
    experimental: {
        serverActions: {
            bodySizeLimit: '4352kb',
        },
    },
    async headers() {
        return [
            {
                source: '/:path*',
                headers: [
                    { key: 'X-Frame-Options', value: 'DENY' },
                    { key: 'X-Content-Type-Options', value: 'nosniff' },
                    { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
                    { key: 'Permissions-Policy', value: 'camera=(self), microphone=(), geolocation=()' },
                ],
            },
        ]
    },
}

module.exports = withNextIntl(nextConfig)