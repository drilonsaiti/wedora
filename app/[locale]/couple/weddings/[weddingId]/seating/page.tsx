import {redirect} from 'next/navigation'

import {getGuests, getTables, getVenueElements,} from '@/actions/seating'
import {CoupleSeatingView} from '@/components/couple/couple-seating-view'
import { createClient, createServiceClient } from "@/lib/supabase/server";
import { hasCoupleAccess } from "@/lib/couple-access";

type Props = {
    params: Promise<{
        weddingId: string
    }>
}

export const dynamic = 'force-dynamic'

export default async function CoupleSeatingPage({
                                                    params,
                                                }: Props) {
    const {weddingId} = await params
    const supabase = await createClient()

    const {
        data: {user},
    } = await supabase.auth.getUser()

    const service = createServiceClient();
    if (!user || !await hasCoupleAccess(service, user, weddingId)) redirect("/couple/login");

    const [
        guests,
        tables,
        venueElements,
    ] = await Promise.all([
        getGuests(weddingId),
        getTables(weddingId),
        getVenueElements(
            weddingId
        ),
    ])

    return (
        <CoupleSeatingView
            guests={guests ?? []}
            tables={tables ?? []}
            venueElements={
                venueElements ?? []
            }
            weddingId={weddingId}
        />
    )
}