import { createHmac } from "node:crypto";
import { isIP } from "node:net";

import { getLoginRateLimitSecret } from "@/lib/login-rate-limit";
import type { createServiceClient } from "@/lib/supabase/server";

type HeaderReader = Pick<Headers, "get">;

/*
 * One IPv6 customer is handed at least a /64: billions of addresses to
 * rotate through. Counting single addresses would give every request a fresh
 * budget, so IPv6 is counted per /64 network and IPv4 per address.
 */
function networkOf(address: string): string | null {
    if (isIP(address) === 4) return address;
    if (isIP(address) !== 6 || address.includes("%")) return null;

    const [head, tail] = new URL(`http://[${address}]`).hostname.slice(1, -1).split("::");
    const groups = head ? head.split(":") : [];
    const rest = tail ? tail.split(":") : [];
    const full = tail === undefined
        ? groups
        : [...groups, ...Array<string>(8 - groups.length - rest.length).fill("0"), ...rest];

    // ::ffff:203.0.113.7 is an IPv4 client written as IPv6.
    if (full.slice(0, 5).every((group) => group === "0") && full[5] === "ffff") {
        const [high, low] = [parseInt(full[6], 16), parseInt(full[7], 16)];
        return [high >> 8, high & 255, low >> 8, low & 255].join(".");
    }
    return full.slice(0, 4).join(":") + "::/64";
}

/** The network a request comes from, or null without a trusted ingress header. */
export function getClientNetwork(headers: HeaderReader): string | null {
    const header = process.env.VERCEL
        ? "x-vercel-forwarded-for"
        : process.env.TRUSTED_CLIENT_IP_HEADER;
    const address = header ? headers.get(header)?.trim() : null;
    return address ? networkOf(address) : null;
}

export async function consumeRequestBudget(
    service: ReturnType<typeof createServiceClient>,
    scope: string,
    limit: number,
    seconds: number,
): Promise<number> {
    const secret = getLoginRateLimitSecret();

    const { data, error } = await service.rpc("consume_login_rate_bucket", {
        p_key_hash: createHmac("sha256", secret).update(scope).digest("hex"),
        p_limit: limit,
        p_window_seconds: seconds,
    });
    if (error || typeof data !== "number") throw new Error("Request limiter is unavailable");
    return data;
}
