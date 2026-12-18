/*
 * Reading secrets from the environment safely.
 *
 * Two mistakes are easy to ship: leaving a variable set to "" (which used
 * to block the fallback key, because `??` keeps empty strings), and copying
 * a placeholder from .env.example into production, where anyone who has
 * read the example knows the value.
 */

const placeholderPattern = /your|change.?me|placeholder|example|replace.?with/i;

/** Shortest bearer secret accepted for scheduler endpoints. */
export const MIN_BEARER_SECRET_LENGTH = 16;

const warned = new Set<string>();

function warnOnce(name: string, reason: string) {
    if (warned.has(name)) return;
    warned.add(name);
    console.error(`${name} is ignored: ${reason}. Set it to a long random value (e.g. openssl rand -base64 32).`);
}

/** A set, non-placeholder value, or undefined. */
export function readSecret(name: string): string | undefined {
    const value = process.env[name]?.trim();
    if (!value) return undefined;
    if (placeholderPattern.test(value)) {
        warnOnce(name, "it still has the placeholder value from .env.example");
        return undefined;
    }
    return value;
}

/** Like readSecret, but also long enough to guard an endpoint on its own. */
export function readBearerSecret(name: string): string | undefined {
    const value = readSecret(name);
    if (value && value.length < MIN_BEARER_SECRET_LENGTH) {
        warnOnce(name, `it is shorter than ${MIN_BEARER_SECRET_LENGTH} characters`);
        return undefined;
    }
    return value;
}
