import { CoupleSeatingView } from "@/components/couple/couple-seating-view";
import { requireCouplePage } from "@/lib/couple-page";
import { loadCoupleGuests, loadTables, loadVenueElements } from "@/lib/seating-data";

type Props = {
    params: Promise<{
        weddingId: string;
    }>;
};

export const dynamic = "force-dynamic";

export default async function CoupleSeatingPage({ params }: Props) {
    const { weddingId } = await params;
    const { service } = await requireCouplePage(weddingId);

    const [guests, tables, venueElements] = await Promise.all([
        loadCoupleGuests(service, weddingId),
        loadTables(service, weddingId),
        loadVenueElements(service, weddingId),
    ]);

    return (
        <CoupleSeatingView
            guests={guests}
            tables={tables}
            venueElements={venueElements}
            weddingId={weddingId}
        />
    );
}
