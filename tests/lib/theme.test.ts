import { describe, expect, it } from "vitest";
import { generateWeddingDarkTheme, generateWeddingTheme, weddingThemeCss } from "@/lib/theme";

describe("wedding theme", () => {
    it("keeps the hue and clamps out-of-range values", () => {
        expect(generateWeddingTheme(205)["--primary"]).toBe("205 36% 46%");
        expect(generateWeddingTheme(999)["--primary"]).toBe("360 36% 46%");
        expect(generateWeddingDarkTheme(-5)["--primary"]).toBe("0 48% 66%");
    });

    it("uses a lighter main color and a deep accent in dark mode", () => {
        const lightness = (value: string) => Number(value.split(" ")[2].replace("%", ""));
        const light = generateWeddingTheme(150);
        const dark = generateWeddingDarkTheme(150);

        expect(lightness(dark["--primary"])).toBeGreaterThan(lightness(light["--primary"]));
        expect(lightness(dark["--accent"])).toBeLessThan(30);
        expect(lightness(dark["--blush"])).toBeLessThan(40);
    });

    it("scopes dark values to the .dark class so they win over the light :root rule", () => {
        const css = weddingThemeCss(150);
        const [lightRule, darkRule] = css.split(":root.dark");

        expect(lightRule).toContain(":root { --primary: 150 36% 46%;");
        expect(darkRule).toContain("--primary: 150 48% 66%;");
        expect(darkRule).not.toContain("--dark:");
        expect(css).not.toMatch(/[<>]/);
    });
});
