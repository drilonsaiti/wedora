import "server-only";

import { redirect } from "@/lib/navigation";
import { getSession } from "@/lib/operator";

/** For staff pages: returns the operator, or sends the visitor to the right place. */
export async function requireOperatorPage(locale: string) {
    const session = await getSession();
    if (session?.isOperator) return session;
    return redirect({ href: session ? "/admin/unauthorized" : "/admin/login", locale });
}
