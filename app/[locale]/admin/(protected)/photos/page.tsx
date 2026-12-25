import { redirect } from "next/navigation";

import { requireOperatorPage } from "@/lib/operator-page";

export const dynamic = "force-dynamic";

/** Old address: goes to the operator's only wedding, or to the list. */
export default async function LegacyRedirectPage({ params }: { params: Promise<{ locale: string }> }) {
    const { user, service } = await requireOperatorPage((await params).locale);
    const { data: weddings } = await service.from("weddings").select("id").eq("owner_user_id", user.id).limit(2);
    redirect(weddings?.length === 1 ? `/admin/weddings/${weddings[0].id}/photos` : "/admin/weddings");
}
