import { getZipStatus } from "@/lib/photo-zip-status";

export async function GET(
    _request: Request,
    { params }: { params: Promise<{ weddingId: string; exportId: string }> },
) {
    const { weddingId, exportId } = await params;
    return getZipStatus(weddingId, exportId);
}
