import { isCoupleOf } from "@/lib/couple-access";
import { logFailure } from "@/lib/log";
import { getSession } from "@/lib/operator";
import { getWeddingEntitlements } from "@/lib/plans";
import { createServiceClient } from "@/lib/supabase/server";

export class PhotoZipHttpError extends Error {
    status: number;
    code: string;

    constructor(status: number, code: string, message: string) {
        super(message);
        this.name = "PhotoZipHttpError";
        this.status = status;
        this.code = code;
    }
}

/** Every ZIP request passes here: operators and the wedding's own couple only. */
export async function authorizePhotoZipWedding(weddingId: string) {
    const service = createServiceClient();
    const [session, { data: wedding, error }] = await Promise.all([
        getSession(),
        service.from("weddings")
            .select("id, plan, addons, groom_email, bride_email, wedding_settings(enable_couple_login)")
            .eq("id", weddingId).maybeSingle(),
    ]);
    if (!session) throw new PhotoZipHttpError(401, "UNAUTHORIZED", "Unauthorized");
    if (error) {
        logFailure("ZIP wedding lookup error:", error);
        throw new PhotoZipHttpError(500, "WEDDING_LOOKUP_FAILED", "Unable to load wedding");
    }
    // The same answer for a missing wedding and a forbidden one.
    if (!wedding || (!session.isOperator && !isCoupleOf(session.user, weddingId, wedding))) {
        throw new PhotoZipHttpError(403, "FORBIDDEN", "Forbidden");
    }

    // Bulk photo export is a paid-plan feature (see lib/plans.ts).
    if (!getWeddingEntitlements(wedding.plan, wedding.addons).bulkPhotoExport) {
        throw new PhotoZipHttpError(
            403,
            "PLAN_DOES_NOT_INCLUDE_EXPORT",
            "Bulk photo export is not included in this wedding's plan",
        );
    }

    return { user: session.user, service };
}
