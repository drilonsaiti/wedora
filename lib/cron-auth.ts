import { createHash, timingSafeEqual } from "node:crypto";

import { readBearerSecret } from "@/lib/secrets";

/*
 * True when the request carries "Bearer <secret>" for one of the named
 * environment variables. Unset, placeholder or too-short secrets never
 * match, so a copied .env.example cannot open these endpoints.
 */
export function hasCronSecret(request: Request, ...secretNames: string[]) {
    const authorization = request.headers.get("authorization");
    if (!authorization || authorization.length > 1024) return false;
    const hash = (value: string) => createHash("sha256").update(value).digest();
    const candidate = hash(authorization);
    return secretNames.some((name) => {
        const secret = readBearerSecret(name);
        return Boolean(secret) && timingSafeEqual(candidate, hash(`Bearer ${secret}`));
    });
}
