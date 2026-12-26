const letters: Record<string, string> = {
    а: "a", б: "b", в: "v", г: "g", д: "d", ѓ: "gj", ђ: "dj", е: "e", ж: "zh", з: "z", ѕ: "dz", и: "i", ј: "j",
    к: "k", л: "l", љ: "lj", м: "m", н: "n", њ: "nj", о: "o", п: "p", р: "r", с: "s", т: "t", ќ: "kj", ћ: "c",
    у: "u", ф: "f", х: "h", ц: "c", ч: "ch", џ: "dz", ш: "sh", ы: "y", ю: "ju", я: "ja",
    ı: "i", đ: "dj", ø: "o", ł: "l", ß: "ss", æ: "ae", œ: "oe",
};

/** Web address for a couple: "Марија-Ѓорѓи" becomes "marija-gjorgji", "Işıl & Çağrı" becomes "isil-cagri". */
export function slugify(value: string): string {
    return value.toLowerCase().normalize("NFC")
        .replace(/[^\u0000-\u007f]/g, (letter) => letters[letter] ?? letter)
        .normalize("NFD").replace(/\p{M}/gu, "")
        .replace(/['’`]/g, "")
        .replace(/[^a-z0-9]+/g, "-")
        .slice(0, 60)
        .replace(/^-+|-+$/g, "");
}
