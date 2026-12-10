import { redirect } from "next/navigation";

import { getPhotosAction } from "@/actions/admin";
import { AdminDashboard } from "@/components/admin/dashboard";
import { createClient, createServiceClient } from "@/lib/supabase/server";
import { hasCoupleAccess } from "@/lib/couple-access";

export const dynamic = "force-dynamic";

type Props = {
    params: Promise<{
        weddingId: string;
    }>;
    searchParams: Promise<{
        filter?: string;
    }>;
};

export default async function CoupleWeddingPhotosPage({
                                                          params,
                                                          searchParams,
                                                      }: Props) {
    const supabase = await createClient();
    const { weddingId } = await params;

    const {
        data: { user },
    } = await supabase.auth.getUser();

    const service = createServiceClient();
    if (!user || !await hasCoupleAccess(service, user, weddingId)) redirect("/couple/login");

    const { data: wedding } = await service
        .from("weddings")
        .select("plan, addons")
        .eq("id", weddingId)
        .maybeSingle();

    const { filter } = await searchParams;

    const filters =
        filter === "favourites"
            ? { favourite: true }
            : filter === "hidden"
                ? { hidden: true }
                : filter === "unapproved"
                    ? { approved: false }
                    : undefined;

    const photoResult = await getPhotosAction(weddingId, filters, 50, 0);

    return (
        <AdminDashboard
            initialPhotos={photoResult.photos}
            initialTotal={photoResult.total ?? 0}
            adminEmail={user.email ?? ""}
            weddingId={weddingId}
            error={photoResult.error}
            activeFilter={filter}
            role="couple"
            plan={wedding?.plan}
            addons={wedding?.addons}
        />
    );
}
