import { getZipStatus } from "@/lib/photo-zip-status";

export async function GET(request: Request, { params }: { params: Promise<{ exportId: string }> }) {
    const { exportId } = await params;
    return getZipStatus(new URL(request.url).searchParams.get("weddingId"), exportId);
}
