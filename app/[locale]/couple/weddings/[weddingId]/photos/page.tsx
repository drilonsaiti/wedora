import { getPhotosAction } from "@/actions/admin";
import { AdminDashboard } from "@/components/admin/dashboard";
import { requireCouplePage } from "@/lib/couple-page";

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
    const { weddingId } = await params;
    const { user, plan, addons } = await requireCouplePage(weddingId);

    const { filter } = await searchParams;

    const filters =
        filter === "favourites"
            ? { favourite: true }
            : filter === "hidden"
                ? { hidden: true }
                : filter === "unapproved"
                    ? { approved: false }
                    : undefined;

    const photoResult = await getPhotosAction(weddingId, filters, 50);

    return (
        <AdminDashboard
            initialPhotos={photoResult.photos}
            initialTotal={photoResult.total ?? 0}
            adminEmail={user.email ?? ""}
            weddingId={weddingId}
            error={photoResult.error}
            activeFilter={filter}
            role="couple"
            plan={plan}
            addons={addons}
        />
    );
}
