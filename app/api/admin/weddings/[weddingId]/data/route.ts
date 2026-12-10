import { Readable } from "node:stream";
import { z } from "zod";
import { getOperator } from "@/lib/operator";

export const maxDuration = 120;

export async function GET(request: Request, { params }: { params: Promise<{ weddingId: string }> }) {
    const operator = await getOperator();
    if (!operator) return new Response(null, { status: 403 });
    const { weddingId } = await params;
    if (!z.string().uuid().safeParse(weddingId).success) return new Response(null, { status: 400 });
    const { service } = operator;
    const { data: wedding } = await service.from("weddings")
        .select("id, slug, groom_name, bride_name, groom_email, bride_email, wedding_date, wedding_settings(*)")
        .eq("id", weddingId).maybeSingle();
    if (!wedding) return new Response(null, { status: 404 });

    const pages = {
        guests: (after: string) => service.from("guests")
            .select("id, first_name, last_name, table_id, seat_id, rsvp_status, rsvp_party_size, rsvp_note, rsvp_responded_at")
            .eq("wedding_id", weddingId).gt("id", after).order("id").limit(200),
        tables: (after: string) => service.from("tables").select("*, table_seats(*)")
            .eq("wedding_id", weddingId).gt("id", after).order("id").limit(200),
        venue: (after: string) => service.from("venue_elements").select("*")
            .eq("wedding_id", weddingId).gt("id", after).order("id").limit(200),
        photos: (after: string) => service.from("photos")
            .select("id, guest_name, message, approved, hidden, is_public, favourite, created_at")
            .eq("wedding_id", weddingId).gt("id", after).order("id").limit(200),
    };

    async function* exportData() {
        yield '{"wedding":' + JSON.stringify(wedding);
        for (const [section, page] of Object.entries(pages)) {
            yield ',"' + section + '":[';
            let cursor = "00000000-0000-0000-0000-000000000000";
            let first = true;
            while (true) {
                request.signal.throwIfAborted();
                const { data, error } = await page(cursor);
                if (error || !data) throw new Error("Wedding export could not be completed");
                for (const row of data) {
                    yield (first ? "" : ",") + JSON.stringify(row);
                    first = false;
                    cursor = row.id;
                }
                if (data.length < 200) break;
            }
            yield ']';
        }
        yield '}';
    }

    return new Response(Readable.toWeb(Readable.from(exportData(), { objectMode: false })) as ReadableStream<Uint8Array>, {
        headers: { "Content-Type": "application/json", "Cache-Control": "private, no-store",
            "Content-Disposition": 'attachment; filename="wedding-data.json"' },
    });
}
