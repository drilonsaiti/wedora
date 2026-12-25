"use server";

import { revalidatePath, updateTag } from "next/cache";
import { z } from "zod";

import { getOperator } from "@/lib/operator";
import { floorPlanTag } from "@/lib/public-seating";
import type { createServiceClient } from "@/lib/supabase/server";
import { generateRandomPassword } from "@/lib/generate-password";
import { getWeddingEntitlements } from "@/lib/plans";
import { createWeddingSchema, updateWeddingSchema, type CreateWeddingInput } from "@/schemas";
import type { Json } from "@/types/database";

async function provisionCouple(
    service: ReturnType<typeof createServiceClient>,
    weddingId: string,
    contacts: { email: string | null | undefined; role: "groom" | "bride" }[],
) {
    const credentials: { email: string; password: string; role: "groom" | "bride" }[] = [];
    const failedEmails: string[] = [];
    for (const { email, role } of contacts) {
        if (!email) continue;

        const password = generateRandomPassword();
        const { data, error } = await service.auth.admin.createUser({
            email,
            password,
            email_confirm: true,
            app_metadata: { role: "couple", wedding_id: weddingId, couple_role: role, must_change_password: true },
        });

        if (error || !data.user) failedEmails.push(email);
        else credentials.push({ email, password, role });
    }
    return { credentials, failedEmails: failedEmails.length ? failedEmails : undefined };
}

function invalidateWedding(slug: string | null) {
    if (slug) updateTag(`wedding-${slug}`);
    revalidatePath("/[locale]/admin/weddings", "page");
    revalidatePath("/[locale]/admin/weddings/[weddingId]", "layout");
}

export async function createWedding(input: CreateWeddingInput) {
    const parsed = createWeddingSchema.safeParse(input);
    if (!parsed.success) return { success: false as const, error: "Invalid wedding details" };

    const actor = await getOperator();
    if (!actor) return { success: false as const, error: "Access denied" };

    const {
        groom_name, bride_name, groom_email, bride_email, slug, wedding_date, plan, addons,
        photo_retention_days, theme_hue, enable_find_seat, enable_photo_upload,
        auto_approve_uploads, max_photos_total, max_photos_per_guest, notification_locale,
    } = parsed.data;
    const { storageDays } = getWeddingEntitlements(plan, addons);
    const { data: weddingId, error } = await actor.service.rpc("save_wedding_configuration", {
        p_wedding_id: null,
        p_actor_id: actor.user.id,
        p_wedding: { groom_name, bride_name, groom_email, bride_email: bride_email || null, slug, wedding_date, plan, addons },
        p_settings: {
            theme_hue, enable_find_seat, enable_photo_upload, auto_approve_uploads, notification_locale,
            max_photos_total: max_photos_total ?? null,
            max_photos_per_guest: max_photos_per_guest ?? null,
            photo_retention_days: Math.min(photo_retention_days ?? storageDays, storageDays),
        },
    });

    if (error || !weddingId) {
        return { success: false as const, error: error?.code === "23505" ? "This wedding URL is already in use" : "Unable to create wedding" };
    }

    const result = await provisionCouple(actor.service, weddingId, [
        { email: groom_email, role: "groom" }, { email: bride_email, role: "bride" },
    ]);
    if (result.credentials.length) {
        const { error } = await actor.service.from("wedding_settings")
            .update({ enable_couple_login: true }).eq("wedding_id", weddingId);
        if (error) result.failedEmails = [...(result.failedEmails ?? []), ...result.credentials.map(({ email }) => email)];
    }
    invalidateWedding(slug);
    return { success: true as const, weddingId, ...result };
}

export async function updateWedding(weddingId: string, input: Partial<CreateWeddingInput>) {
    const parsed = updateWeddingSchema.safeParse(input);
    if (!parsed.success || !z.string().uuid().safeParse(weddingId).success) {
        return { success: false as const, error: "Invalid wedding details" };
    }
    const actor = await getOperator();
    if (!actor) return { success: false as const, error: "Access denied" };

    const { data: current } = await actor.service.from("weddings")
        .select("slug, groom_email, bride_email, plan, addons")
        .eq("id", weddingId).maybeSingle();
    if (!current) return { success: false as const, error: "Wedding not found" };

    const values = parsed.data;
    const wedding: Record<string, Json> = {};
    for (const key of ["groom_name", "bride_name", "groom_email", "bride_email", "wedding_date", "plan", "addons"] as const) {
        const value = values[key];
        if (Object.hasOwn(input, key) && value !== undefined) wedding[key] = key === "bride_email" ? value || null : value;
    }

    const settings: Record<string, Json> = {};
    for (const key of ["theme_hue", "enable_find_seat", "enable_photo_upload", "auto_approve_uploads",
        "max_photos_total", "max_photos_per_guest", "notification_locale"] as const) {
        const value = values[key];
        if (Object.hasOwn(input, key) && value !== undefined) settings[key] = value;
    }
    if (Object.hasOwn(wedding, "plan") || Object.hasOwn(wedding, "addons") || values.photo_retention_days !== undefined) {
        const { storageDays } = getWeddingEntitlements(
            Object.hasOwn(wedding, "plan") ? values.plan : current.plan,
            Object.hasOwn(wedding, "addons") ? values.addons : current.addons,
        );
        settings.photo_retention_days = Math.min(values.photo_retention_days ?? storageDays, storageDays);
    }

    const { error } = await actor.service.rpc("save_wedding_configuration", {
        p_wedding_id: weddingId,
        p_actor_id: actor.user.id,
        p_wedding: wedding,
        p_settings: settings,
    });
    if (error) return { success: false as const, error: "Unable to update wedding" };

    const result = await provisionCouple(actor.service, weddingId, [
        { email: values.groom_email?.toLowerCase() !== current.groom_email?.toLowerCase() ? values.groom_email : null, role: "groom" },
        { email: values.bride_email?.toLowerCase() !== current.bride_email?.toLowerCase() ? values.bride_email : null, role: "bride" },
    ]);
    invalidateWedding(current.slug);
    return { success: true as const, ...result };
}

export async function eraseWedding(weddingId: string, slug: string) {
    if (!z.string().uuid().safeParse(weddingId).success || !/^[a-z0-9-]{3,60}$/.test(slug)) return { success: false };
    const actor = await getOperator();
    if (!actor) return { success: false };
    const { data, error } = await actor.service.rpc("erase_wedding", {
        p_wedding_id: weddingId, p_actor_id: actor.user.id, p_slug: slug,
    });
    if (error || !data) return { success: false };
    updateTag(floorPlanTag(weddingId));
    invalidateWedding(slug);
    return { success: true };
}
