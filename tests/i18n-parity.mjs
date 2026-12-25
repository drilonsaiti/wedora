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

/*
 * Guest-facing pages only receive publicMessageNamespaces in the browser
 * (app/[locale]/layout.tsx). Walk every module those pages can load and
 * make sure none of them reads a namespace outside that list.
 */
import { existsSync, statSync } from "node:fs";
import path from "node:path";

const publicNamespaces = new Set(
    /publicMessageNamespaces\s*=\s*\[([^\]]*)\]/.exec(await readFile("lib/i18n.ts", "utf8"))[1]
        .match(/['"]([^'"]+)['"]/g).map((name) => name.slice(1, -1)),
);
const resolveImport = (from, specifier) => {
    const base = specifier.startsWith("@/") ? specifier.slice(2)
        : specifier.startsWith(".") ? path.join(path.dirname(from), specifier) : null;
    if (!base) return null;
    for (const candidate of [base, `${base}.tsx`, `${base}.ts`, `${base}/index.tsx`, `${base}/index.ts`]) {
        if (existsSync(candidate) && statSync(candidate).isFile()) return path.normalize(candidate);
    }
    return null;
};
const privateArea = /^app\/\[locale\]\/(admin|couple)\//;
const entries = (await readdir("app/[locale]", { recursive: true }))
    .map((name) => `app/[locale]/${name}`.replaceAll("\\", "/"))
    .filter((name) => /\.tsx?$/.test(name) && !privateArea.test(name));
const seen = new Set();
const outsidePublicList = new Set();
const queue = [...entries];
while (queue.length) {
    const file = queue.pop();
    if (seen.has(file)) continue;
    seen.add(file);
    const source = await readFile(file, "utf8");
    for (const [, namespace] of source.matchAll(/useTranslations\(\s*(?:['"]([^'"]*)['"])?\s*\)/g)) {
        const root = namespace?.split(".")[0];
        if (!root || !publicNamespaces.has(root)) outsidePublicList.add(`${file}: ${namespace ?? "(whole catalog)"}`);
    }
    for (const [, specifier] of source.matchAll(/(?:from|import)\s*\(?\s*['"]([^'"]+)['"]/g)) {
        const target = resolveImport(file, specifier);
        if (target && !seen.has(target)) queue.push(target);
    }
}
assert.deepEqual([...outsidePublicList], [],
    "Guest-facing code reads a namespace missing from publicMessageNamespaces in lib/i18n.ts");

console.log("Translation keys match across all seven locales, literal calls resolve to catalog entries, and guest-facing pages only use public namespaces.");
