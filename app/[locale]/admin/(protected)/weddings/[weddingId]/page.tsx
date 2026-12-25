import { SeatingManagement } from "@/components/admin/seating-management";
import { requireOperatorPage } from "@/lib/operator-page";
import { bucketRsvpResponsesByDay } from "@/lib/rsvp-trend";
import { loadGuests, loadTables, loadVenueElements } from "@/lib/seating-data";
import { notFound } from "next/navigation";

type Props = {
    params: Promise<{
        locale: string;
        weddingId: string;
    }>;
};

export default async function WeddingDashboardPage({ params }: Props) {
    const { locale, weddingId } = await params;
    const { service } = await requireOperatorPage(locale);

    const [{ data: wedding }, guests, tables, venueElements] = await Promise.all([
        service.from("weddings").select("id, groom_name, bride_name, slug, plan, addons").eq("id", weddingId).maybeSingle(),
        loadGuests(service, weddingId),
        loadTables(service, weddingId),
        loadVenueElements(service, weddingId),
    ]);
    if (!wedding) notFound();

    return (
        <SeatingManagement
            wedding={wedding}
            locale={locale}
            initialGuests={guests}
            initialTables={tables}
            initialVenueElements={venueElements}
            rsvpTrend={bucketRsvpResponsesByDay(guests)}
        />
    );
}
