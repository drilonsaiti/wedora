import { createHash, timingSafeEqual } from "node:crypto";

export function hasCronSecret(request: Request, ...secrets: (string | undefined)[]) {
    const authorization = request.headers.get("authorization");
    if (!authorization || authorization.length > 1024) return false;
    const hash = (value: string) => createHash("sha256").update(value).digest();
    const candidate = hash(authorization);
    return secrets.some((secret) => Boolean(secret) && timingSafeEqual(candidate, hash(`Bearer ${secret}`)));
}
