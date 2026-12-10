export function photoPaths(eventId: string, photoId: string) {
    return {
        original_path: `${eventId}/${photoId}/original.webp`,
        thumbnail_path: `${eventId}/${photoId}/thumbnail.webp`,
    };
}

export function hasCanonicalPhotoPaths(photo: {
    event_id: string;
    id: string;
    original_path: string;
    thumbnail_path: string;
}) {
    const expected = photoPaths(photo.event_id, photo.id);
    return expected.original_path === photo.original_path && expected.thumbnail_path === photo.thumbnail_path;
}
