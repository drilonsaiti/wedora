import assert from "node:assert/strict";
import { readFile, readdir } from "node:fs/promises";

function paths(record, prefix = "") {
    return Object.entries(record).flatMap(([name, value]) =>
        value && typeof value === "object" ? paths(value, prefix + name + ".") : [prefix + name]);
}

const keys = async (file) => paths(JSON.parse(await readFile("messages/" + file, "utf8"))).sort();
const expected = await keys("en.json");
for (const file of (await readdir("messages")).filter((name) => name.endsWith(".json") && name !== "en.json")) {
    const actual = await keys(file);
    const missing = expected.filter((key) => !actual.includes(key));
    const extra = actual.filter((key) => !expected.includes(key));
    assert.deepEqual({ missing, extra }, { missing: [], extra: [] }, file + " differs from English");
}

// Check literal calls where a translator has a single static namespace in the file.
const signatures = /\bconst\s+(\w+)\s*=\s*(?:await\s+)?(?:useTranslations|getTranslations)\s*\(\s*(?:['"]([^'"]+)['"]|\{[^{}]*?namespace:\s*['"]([^'"]+)['"])/g;
const calls = /\b([\w$]+)\(\s*(['"])([^'"\r\n]+)\2/g;
const catalog = new Set(expected);
const missingCalls = new Set();
for (const dir of ["app", "components"]) {
    for (const file of (await readdir(dir, { recursive: true })).filter((name) => name.endsWith(".tsx"))) {
        const source = await readFile(`${dir}/${file}`, "utf8");
        const provenNamespaces = new Map();
        for (const [, binding, direct, option] of source.matchAll(signatures)) {
            const namespace = direct ?? option;
            if (!provenNamespaces.has(binding)) provenNamespaces.set(binding, namespace);
            else if (provenNamespaces.get(binding) !== namespace) provenNamespaces.set(binding, null);
        }

        for (const [, binding, , key] of source.matchAll(calls)) {
            const namespace = provenNamespaces.get(binding);
            if (namespace && !catalog.has(`${namespace}.${key}`)) {
                missingCalls.add(`${dir}/${file}: ${namespace}.${key}`);
            }
        }
    }
}
assert.deepEqual([...missingCalls], [], "Some translation calls refer to missing keys");
console.log("Translation keys match across all seven locales, and literal calls resolve to catalog entries.");
