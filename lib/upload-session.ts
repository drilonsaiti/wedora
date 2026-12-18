import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";

import { readSecret } from "@/lib/secrets";

export const uploadCookie = "wedora_upload";
export const uploadSessionSeconds = 7 * 24 * 60 * 60;

function secret() {
    const value = readSecret("UPLOAD_RATE_LIMIT_SECRET") ?? readSecret("SUPABASE_SERVICE_ROLE_KEY");
    if (!value) throw new Error("Upload authentication is unavailable");
    return value;
}

export function hashUploadRateKey(value: string) {
    return createHmac("sha256", secret()).update(value).digest("hex");
}

export function createUploadSession() {
    const id = randomBytes(16).toString("hex");
    const expiresAt = Math.floor(Date.now() / 1000) + uploadSessionSeconds;
    const value = id + "." + expiresAt;
    return value + "." + hashUploadRateKey("upload-cookie:" + value);
}

export function readUploadSession(value?: string) {
    const match = /^([0-9a-f]{32})\.(\d{10})\.([0-9a-f]{64})$/.exec(value ?? "");
    if (!match) return null;
    const [, id, expiry, digest] = match;
    if (Number(expiry) <= Math.floor(Date.now() / 1000)) return null;
    const expected = hashUploadRateKey("upload-cookie:" + id + "." + expiry);
    return timingSafeEqual(Buffer.from(digest, "hex"), Buffer.from(expected, "hex")) ? id : null;
}
