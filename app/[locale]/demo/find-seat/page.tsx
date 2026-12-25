import { BottomNav } from "@/components/bottom-nav";
import { FindSeatClient } from "@/components/find-seat-client";
import { demoGuests, demoTables, demoVenueElements, demoWedding } from "@/lib/demo-wedding";

export default function DemoFindSeatPage() {
    return (
        <>
            <FindSeatClient guests={demoGuests} tables={demoTables} venueElements={demoVenueElements}
                groomName={demoWedding.groom_name} brideName={demoWedding.bride_name} />
            <BottomNav slug="demo" enableFindSeat enablePhotoUpload />
        </>
    );
}
