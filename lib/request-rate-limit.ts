import { createHmac } from "node:crypto";
import { isIP } from "node:net";

import { getLoginRateLimitSecret } from "@/lib/login-rate-limit";
import type { createServiceClient } from "@/lib/supabase/server";

type HeaderReader = Pick<Headers, "get">;

export function getTrustedClientIp(headers: HeaderReader): string | null {
    const header = process.env.VERCEL
        ? "x-vercel-forwarded-for"
        : process.env.TRUSTED_CLIENT_IP_HEADER;
    const address = header ? headers.get(header)?.trim() : null;
    return address && isIP(address) ? address : null;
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

