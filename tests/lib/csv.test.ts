import { describe, expect, it } from "vitest";
import { buildCsv } from "@/lib/csv";

describe("CSV download", () => {
    it("quotes separators and line breaks", () => {
        expect(buildCsv([["Ana", "O'Brien, Jr."], ["Say \"hi\"", "line\nbreak"]]))
            .toBe('Ana,"O\'Brien, Jr."\r\n"Say ""hi""","line\nbreak"');
    });

    it("never lets a guest's note run as a formula", () => {
        for (const note of ["=HYPERLINK(\"http://x\")", "+1", "-1", "@SUM(A1)", " =1+1", "\t=1"]) {
            expect(buildCsv([[note]]).replace(/^"/, "")[0]).toBe("'");
        }
    });
});
