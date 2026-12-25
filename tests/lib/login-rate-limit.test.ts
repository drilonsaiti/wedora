import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import {
    getLoginRateLimitSecret,
    hashLoginRateLimitKey,
    normalizeLoginEmail,
} from '@/lib/login-rate-limit'

import { getClientNetwork } from '@/lib/request-rate-limit'

describe('normalizeLoginEmail', () => {
    it('lowercases and trims', () => {
        expect(normalizeLoginEmail('  Sara@Example.com ')).toBe('sara@example.com')
    })
})

describe('hashLoginRateLimitKey', () => {
    it('is deterministic for the same value and secret', () => {
        expect(hashLoginRateLimitKey('login:admin:email:a@b.com', 'secret')).toBe(
            hashLoginRateLimitKey('login:admin:email:a@b.com', 'secret')
        )
    })

    it('differs when the secret differs (not just a plain hash of the value)', () => {
        expect(hashLoginRateLimitKey('same-value', 'secret-a')).not.toBe(
            hashLoginRateLimitKey('same-value', 'secret-b')
        )
    })

    it('differs when the value differs', () => {
        expect(hashLoginRateLimitKey('value-a', 'secret')).not.toBe(
            hashLoginRateLimitKey('value-b', 'secret')
        )
    })
})

function makeHeaders(values: Record<string, string>) {
    const lower = Object.fromEntries(
        Object.entries(values).map(([key, value]) => [key.toLowerCase(), value])
    )

    return {
        get: (name: string) => lower[name.toLowerCase()] ?? null,
    }
}

describe("trusted IP", () => {
    afterEach(() => vi.unstubAllEnvs());

    it("uses the Vercel-provided address", () => {
        vi.stubEnv("VERCEL", "1");
        expect(getClientNetwork(makeHeaders({
            "x-vercel-forwarded-for": "198.51.100.30", "x-forwarded-for": "198.51.100.31",
        }))).toBe("198.51.100.30");
    });

    it("only accepts the configured self-hosted proxy header and a single address", () => {
        vi.stubEnv("VERCEL", "");
        vi.stubEnv("TRUSTED_CLIENT_IP_HEADER", "x-trusted-ip");
        expect(getClientNetwork(makeHeaders({ "x-forwarded-for": "203.0.113.12" }))).toBeNull();
        expect(getClientNetwork(makeHeaders({ "x-trusted-ip": "203.0.113.12, 192.0.2.1" }))).toBeNull();
        expect(getClientNetwork(makeHeaders({ "x-trusted-ip": "not-an-address" }))).toBeNull();
    });

    it("counts IPv6 per network, so rotating addresses inside it does not help", () => {
        vi.stubEnv("VERCEL", "1");
        const network = (address: string) => getClientNetwork(makeHeaders({ "x-vercel-forwarded-for": address }));
        expect(network("2001:db8:1:2::1")).toBe("2001:db8:1:2::/64");
        expect(network("2001:0DB8:0001:0002:ffff:abcd:0:9")).toBe("2001:db8:1:2::/64");
        expect(network("2001:db8::10")).toBe("2001:db8:0:0::/64");
        expect(network("2001:db8:1:3::1")).toBe("2001:db8:1:3::/64");
        expect(network("::1")).toBe("0:0:0:0::/64");
        expect(network("::ffff:203.0.113.7")).toBe("203.0.113.7");
        expect(network("fe80::1%eth0")).toBeNull();
    });
});

describe('getLoginRateLimitSecret', () => {
    const originalLoginSecret = process.env.LOGIN_RATE_LIMIT_SECRET
    const originalServiceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY

    beforeEach(() => {
        delete process.env.LOGIN_RATE_LIMIT_SECRET
        delete process.env.SUPABASE_SERVICE_ROLE_KEY
    })

    afterEach(() => {
        if (originalLoginSecret === undefined) {
            delete process.env.LOGIN_RATE_LIMIT_SECRET
        } else {
            process.env.LOGIN_RATE_LIMIT_SECRET = originalLoginSecret
        }

        if (originalServiceRoleKey === undefined) {
            delete process.env.SUPABASE_SERVICE_ROLE_KEY
        } else {
            process.env.SUPABASE_SERVICE_ROLE_KEY = originalServiceRoleKey
        }
    })

    it('throws when neither env var is set', () => {
        expect(() => getLoginRateLimitSecret()).toThrow('Missing LOGIN_RATE_LIMIT_SECRET')
    })

    it('prefers LOGIN_RATE_LIMIT_SECRET over SUPABASE_SERVICE_ROLE_KEY when both are set', () => {
        process.env.LOGIN_RATE_LIMIT_SECRET = 'dedicated-secret'
        process.env.SUPABASE_SERVICE_ROLE_KEY = 'service-role-key'

        expect(getLoginRateLimitSecret()).toBe('dedicated-secret')
    })

    it('falls back to SUPABASE_SERVICE_ROLE_KEY when no dedicated secret is set', () => {
        process.env.SUPABASE_SERVICE_ROLE_KEY = 'service-role-key'

        expect(getLoginRateLimitSecret()).toBe('service-role-key')
    })
})