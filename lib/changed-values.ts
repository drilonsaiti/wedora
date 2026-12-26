/*
 * The fields a person changed in a form. Forms send only these, so saving
 * can never put back an old value that someone else has changed meanwhile,
 * and never write a default for something that was not loaded.
 */
export function changedValues<T extends object>(before: T, after: T): Partial<T> {
    const changes: Partial<T> = {};
    for (const key of Object.keys(after) as (keyof T)[]) {
        if (JSON.stringify(after[key]) !== JSON.stringify(before[key])) changes[key] = after[key];
    }
    return changes;
}
