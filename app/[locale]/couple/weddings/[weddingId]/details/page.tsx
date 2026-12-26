import { CoupleDetailsForm } from "@/components/couple/couple-details-form";
import { CoupleHeader } from "@/components/couple/couple-header";
import { requireCouplePage } from "@/lib/couple-page";

export const dynamic = "force-dynamic";

export default async function CoupleDetailsPage({ params }: { params: Promise<{ weddingId: string }> }) {
    const { weddingId } = await params;
    const { name, date, slug, settings } = await requireCouplePage(weddingId);

    return (
        <div className="min-h-screen bg-background">
            <CoupleHeader weddingId={weddingId} current="details" />
            <CoupleDetailsForm
                weddingId={weddingId}
                name={name}
                date={date}
                slug={slug}
                details={{
                    venue_name: settings.venue_name ?? "",
                    venue_address: settings.venue_address ?? "",
                    // Postgres returns "16:00:00"; the time field wants "16:00".
                    event_time: settings.event_time?.slice(0, 5) ?? "",
                    program: settings.program ?? "",
                    rsvp_deadline: settings.rsvp_deadline ?? "",
                }}
            />
        </div>
    );
}
