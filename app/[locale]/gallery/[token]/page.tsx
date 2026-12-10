import { getGalleryPhotosAction } from "@/actions/gallery";
import { GalleryUnavailable } from "@/components/gallery/gallery-unavailable";
import { GallerySlideshow } from "./slideshow-client";

export const dynamic = "force-dynamic";

export default async function GalleryPage({ params }: { params: Promise<{ token: string }> }) {
    const { token } = await params;
    const result = await getGalleryPhotosAction(token);
    if (!result.ok) return <GalleryUnavailable reason={result.reason} />;

    return <GallerySlideshow
        initialPhotos={[...result.photos]}
        totalCount={result.totalCount ?? result.photos.length}
        nextCursor={result.nextCursor}
        label={result.label}
        eventId={result.eventId}
        showMessages={result.showMessages ?? true}
        token={token}
    />;
}
