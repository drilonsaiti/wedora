import { unzipSync } from "fflate";
import { Readable } from "node:stream";
import { buffer } from "node:stream/consumers";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import { processPhotoZipJob } from "@/lib/photo-zip-job";
import { photoPaths } from "@/lib/photo-paths";
import type { PhotoZipExportRow } from "@/types/database";

const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const eventId = uuid(9_000);

/** Just enough of Supabase for one export: 7 photos of 2 MB, so two fit in a 5 MB part. */
function album({ failUploads = 0, uploadMs = 0 } = {}) {
    const photos = Array.from({ length: 7 }, (_, i) => ({
        id: uuid(i + 1), event_id: eventId, guest_name: i === 0 ? "Ana" : null, file_size: 2 * 1024 * 1024, ...photoPaths(eventId, uuid(i + 1)),
    }));
    const state = {
        job: { id: uuid(500), wedding_id: uuid(600), filter: "all", attempts: 1, lease_id: "lease", status: "processing" } as PhotoZipExportRow,
        parts: [] as { photo_count: number; last_photo_id: string; object_path: string }[],
        files: new Map<string, string[]>(),
        reserved: new Set<string>(),
    };
    const service = {
        from: (table: string) => {
            if (table === "weddings") return { select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: { plan: "unlimited", addons: [] } }) }) }) };
            if (table === "photo_zip_parts") return { select: () => ({ eq: () => ({ order: async () => ({ data: [...state.parts], error: null }) }) }) };
            if (table === "storage_deletions") return { insert: async (row: { object_path: string }) => { state.reserved.add(row.object_path); return { error: null }; } };
            if (table === "photo_zip_exports") return {
                update: (values: Partial<PhotoZipExportRow>) => ({ eq: () => ({ eq: async () => { Object.assign(state.job, values); return { error: null }; } }) }),
                select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: { attempts: state.job.attempts } }) }) }),
            };
            let after = "";
            const query: Record<string, unknown> = {
                select: () => query, eq: () => query, order: () => query, limit: () => query,
                gt: (_: string, id: string) => { after = id; return query; },
                then: (resolve: (value: unknown) => void) => resolve({ data: photos.filter((photo) => photo.id > after), error: null }),
            };
            return query;
        },
        rpc: async (_: string, args: { p_object_path: string; p_photo_count: number; p_last_photo_id: string }) => {
            state.parts.push({ photo_count: args.p_photo_count, last_photo_id: args.p_last_photo_id, object_path: args.p_object_path });
            state.reserved.delete(args.p_object_path);
            state.job.attempts = 0;
            return { data: true, error: null };
        },
        storage: {
            from: () => ({
                download: async () => ({ data: new Blob([new Uint8Array(2 * 1024 * 1024)]), error: null }),
                upload: async (path: string, body: Readable) => {
                    const zip = await buffer(body);
                    await new Promise((resolve) => setTimeout(resolve, uploadMs));
                    if (failUploads-- > 0) return { error: { message: "too large" } };
                    state.files.set(path, Object.keys(unzipSync(new Uint8Array(zip))));
                    return { error: null };
                },
            }),
        },
    };
    const run = (deadline = Date.now() + 60_000) => {
        Object.assign(state.job, { status: "processing", lease_id: "lease", attempts: state.job.attempts || 1 });
        return processPhotoZipJob(service as never, state.job, deadline, AbortSignal.timeout(20_000));
    };
    return { state, run };
}

describe("processPhotoZipJob", () => {
    beforeEach(() => { vi.stubEnv("ZIP_PART_SIZE_MB", "5"); vi.spyOn(console, "error").mockImplementation(() => {}); });
    afterEach(() => { vi.unstubAllEnvs(); vi.restoreAllMocks(); });

    it("splits an album into parts and numbers the photos across them", async () => {
        const { state, run } = album();
        expect(await run()).toEqual({ processed: true, status: "ready", count: 7 });
        expect(state.parts.map((part) => part.photo_count)).toEqual([2, 2, 2, 1]);
        expect([...state.files.values()].flat()).toEqual(["001-Ana.webp", "002.webp", "003.webp", "004.webp", "005.webp", "006.webp", "007.webp"]);
        expect(state.job).toMatchObject({ status: "ready", archive_photo_count: 7, lease_id: null });
        expect(state.reserved.size).toBe(0);
    });

    it("keeps finished parts when time runs out and continues after them", async () => {
        const { state, run } = album({ uploadMs: 60 });
        expect(await run(Date.now() + 40)).toMatchObject({ status: "queued", count: 2 });
        expect(state.job).toMatchObject({ status: "queued", lease_id: null, error_code: null });
        expect(await run()).toMatchObject({ status: "ready", count: 7 });
        expect([...state.files.values()].flat()).toHaveLength(7);
        expect(new Set([...state.files.values()].flat()).size).toBe(7);
    });

    it("retries a failed part without repeating finished ones and leaves the lost file for cleanup", async () => {
        const { state, run } = album({ failUploads: 1 });
        expect(await run()).toMatchObject({ status: "queued" });
        expect(state.job.error_code).toBe("RETRY_PENDING");
        expect(state.reserved.size).toBe(1);
        expect(await run()).toMatchObject({ status: "ready", count: 7 });
    });

    it("gives up after three attempts without progress", async () => {
        const { state, run } = album({ failUploads: 99 });
        state.job.attempts = 3;
        expect(await run()).toMatchObject({ status: "failed" });
        expect(state.job.error_code).toBe("PROCESSING_FAILED");
    });
});
