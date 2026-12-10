import { randomInt } from "node:crypto";

const characters = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789!@#$%";

export function generateRandomPassword(length = 18): string {
    return Array.from({ length }, () => characters[randomInt(characters.length)]).join("");
}
