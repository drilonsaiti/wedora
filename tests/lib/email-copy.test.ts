import { describe, expect, it } from "vitest";
import { emailCopy, emailLocales } from "@/lib/email-copy";
import { locales } from "@/lib/i18n";

function keys(value: object, prefix = ""): string[] {
    return Object.entries(value).flatMap(([name, child]) =>
        typeof child === "object" && child ? keys(child, `${prefix}${name}.`) : [`${prefix}${name}`]).sort();
}

describe("email copy", () => {
    it("covers every app language", () => {
        expect([...emailLocales].sort()).toEqual([...locales].sort());
    });

    it("has the same keys in every language", () => {
        const expected = keys(emailCopy.en);
        for (const locale of emailLocales) expect(keys(emailCopy[locale])).toEqual(expected);
    });
});
