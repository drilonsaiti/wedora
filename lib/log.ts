/*
 * Logs a failure without the data that caused it. Postgres puts whole rows
 * into an error's `details` ("Failing row contains (..., Ana, ..., nut
 * allergy)"), so raw error objects would copy guest data into the logs.
 */
export function logFailure(context: string, error: unknown) {
    const { name, code, status, message } = (error ?? {}) as Record<string, unknown>;
    const text = name === "ZodError" ? undefined : message;
    console.error(context, {
        ...(typeof name === "string" ? { name } : {}),
        ...(code !== undefined ? { code } : {}),
        ...(status !== undefined ? { status } : {}),
        ...(typeof text === "string" ? { message: text.slice(0, 200) } : {}),
    });
}
