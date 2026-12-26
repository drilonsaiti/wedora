/*
 * CSV downloads for the guest lists. Browser only.
 * Values that a spreadsheet would run as a formula get a leading apostrophe:
 * guests choose their own notes.
 */
export function escapeCsvField(value: string): string {
    if (/^(?:[\t\r\n]|\s*[=+@-])/.test(value)) value = "'" + value;
    if (/[",\n\r]/.test(value)) {
        return `"${value.replace(/"/g, '""')}"`;
    }

    return value;
}

export const buildCsv = (rows: string[][]) =>
    rows.map((row) => row.map(escapeCsvField).join(",")).join("\r\n");

export function downloadCsv(filename: string, rows: string[][]) {
    /*
     * Leading BOM helps Excel correctly detect UTF-8 when the
     * file is reopened there instead of guessing Latin-1.
     */
    const blob = new Blob(["\uFEFF", buildCsv(rows)], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
}
