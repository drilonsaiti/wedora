"use client";

import {
    type MouseEvent,
    type ReactNode,
    useCallback,
    useEffect,
    useRef,
    useState,
    useTransition,
} from "react";

import { createPortal } from "react-dom";

import Image from "next/image";
import {
    ArchiveIcon,
    Armchair,
    ArrowLeft,
    Check,
    CheckCircle,
    ChevronLeft,
    ChevronRight,
    Copy,
    Download,
    ExternalLink,
    Eye,
    EyeOff,
    Heart,
    Images,
    Link as LinkIcon,
    Loader2,
    LogOut,
    Share2,
    Trash2,
    X,
    XCircle,
} from "lucide-react";
import { useLocale, useTranslations } from "next-intl";

import {
    createGalleryTokenAction,
    deleteGalleryTokenAction,
    deletePhotoAction,
    getPhotosAction,
    getPhotoSignedUrlsAction,
    listGalleryTokensAction,
    signOutAction,
    updatePhotoAction,
} from "@/actions/admin";
import { ThemeToggle } from "@/components/theme-toggle";
import { Link, useRouter } from "@/lib/navigation";
import { cn, formatDate } from "@/lib/utils";
import type { ListedPhoto as Photo } from "@/types/database";
import { toast } from "sonner";
import { ConfirmationModal } from "@/components/ui/confirmation-modal";
import { Modal } from "@/components/ui/modal";
import { getWeddingEntitlements } from "@/lib/plans";

interface AdminDashboardProps {
    initialPhotos: Photo[];
    initialTotal: number;
    adminEmail: string;
    weddingId: string;
    weddingName?: string;
    role: "admin" | "couple";
    error?: string;
    activeFilter?: string;
    plan?: string | null;
    addons?: string[] | null;
}

interface GalleryToken {
    id: string;
    token: string;
    label: string | null;
    expires_at: string | null;
    created_at: string;
    photo_filter: string;
}

type PhotoUpdate = {
    approved?: boolean;
    hidden?: boolean;
    favourite?: boolean;
};

type PhotoFilter = "all" | "favourites";

type QueuedZipResponse = {
    status: "queued" | "processing";
    exportId: string;
    photoCount: number;
    statusUrl: string;
    retryAfterSeconds?: number;
};

type QueuedZipStatusResponse = {
    status: "queued" | "processing" | "ready" | "failed";
    photoCount?: number;
    retryAfterSeconds?: number;
    downloads?: ZipPart[];
    errorCode?: string;
};

type ZipPart = { url: string; photoCount: number; bytes: number };

const PAGE_SIZE = 50;
const ZIP_POLL_TIMEOUT_MS = 10 * 60 * 1000;

function sleep(ms: number) {
    return new Promise<void>((resolve) => {
        window.setTimeout(resolve, ms);
    });
}

function startUrlDownload(url: string) {
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.rel = "noopener";
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
}

function matchesActivePhotoFilter(photo: Photo, activeFilter?: string) {
    if (activeFilter === "favourites") {
        return photo.favourite;
    }

    if (activeFilter === "hidden") {
        return photo.hidden;
    }

    if (activeFilter === "unapproved") {
        return !photo.approved;
    }

    return true;
}

export function AdminDashboard({
                                   initialPhotos,
                                   initialTotal,
                                   adminEmail,
                                   weddingId,
                                   weddingName,
                                   role,
                                   error: initialError,
                                   activeFilter,
                                   plan,
                                   addons,
                               }: AdminDashboardProps) {
    const router = useRouter();

    const entitlements = getWeddingEntitlements(plan, addons);

    const t = useTranslations("dashboard.photos");

    const tc = useTranslations("common");

    const [, startTransition] = useTransition();

    const [photoToDelete, setPhotoToDelete] = useState<string | null>(null);

    const [galleryTokenToDelete, setGalleryTokenToDelete] = useState<
        string | null
    >(null);

    const FILTERS = [
        {
            key: undefined,
            label: t("allPhotos"),
        },
        {
            key: "favourites",
            label: t("favourites"),
        },
        {
            key: "hidden",
            label: t("hidden"),
        },
        {
            key: "unapproved",
            label: t("unapproved"),
        },
    ];

    /*
     * Photos
     */
    const [photos, setPhotos] = useState<Photo[]>(initialPhotos);

    const [total, setTotal] = useState(initialTotal);

    const [error, setError] = useState<string | undefined>(initialError);

    const [loadingMore, setLoadingMore] = useState(false);

    const [selectedPhoto, setSelectedPhoto] = useState<Photo | null>(null);

    const [signedUrls, setSignedUrls] = useState<
        Record<
            string,
            {
                thumb: string;
                original: string;
            }
        >
    >({});

    const signedUrlRequestsRef = useRef<Set<string>>(new Set());

    const [loadingUrls, setLoadingUrls] = useState<Record<string, boolean>>({});

    const [actionLoading, setActionLoading] = useState<Record<string, boolean>>(
        {},
    );

    /*
     * ZIP
     */
    const [zipLoading, setZipLoading] = useState<"all" | "favourites" | null>(
        null,
    );

    /** Files of an album too large for a single download. */
    const [zipParts, setZipParts] = useState<ZipPart[]>([]);

    const closeZipParts = useCallback(() => setZipParts([]), []);

    const [downloadLoading, setDownloadLoading] = useState<
        Record<string, boolean>
    >({});

    /*
     * Gallery sharing
     */
    const [shareOpen, setShareOpen] = useState(false);

    const [shareLoading, setShareLoading] = useState(false);

    const [shareUrl, setShareUrl] = useState<string | null>(null);

    const [galleryTokens, setGalleryTokens] = useState<GalleryToken[]>([]);

    const [loadingTokens, setLoadingTokens] = useState(false);

    const [galleryTokensError, setGalleryTokensError] = useState(false);

    const [galleryTokenDeleteLoading, setGalleryTokenDeleteLoading] = useState<
        string | null
    >(null);

    const [showCreateForm, setShowCreateForm] = useState(false);

    const [copied, setCopied] = useState(false);

    const [copying, setCopying] = useState(false);

    const [copyingTokenId, setCopyingTokenId] = useState<string | null>(null);

    const [copiedTokenId, setCopiedTokenId] = useState<string | null>(null);

    const [showMessages, setShowMessages] = useState(true);

    const [expiresInDays, setExpiresInDays] = useState("");

    const [photoFilter, setPhotoFilter] = useState<PhotoFilter>("all");

    const [galleryLabel, setGalleryLabel] = useState("Wedding Gallery");

    /*
     * Which filter tab is showing right now.
     *
     * Kept as local state -- separate from the `activeFilter`
     * prop, which only reflects the URL -- so clicking a tab
     * can update the UI immediately instead of waiting on a
     * full page navigation. See handleFilterChange below.
     */
    const [currentFilter, setCurrentFilter] = useState(activeFilter);

    const [filterSwitching, setFilterSwitching] = useState(false);

    const filterRequestIdRef = useRef(0);

    /*
     * Synchronise client state with server-side filter results.
     *
     * This still fires on the initial load and on any real navigation
     * (back/forward, a shared link with ?filter=...), and it's also what
     * the background router.replace() in handleFilterChange eventually
     * resolves into -- by then local state already matches, so this just
     * confirms it.
     *
     * Adjusted directly during render (comparing against the previous
     * props, React's documented pattern for "state that resets when a
     * prop changes") rather than in an effect, so a fresh server payload
     * lands in the same render/commit instead of a render showing stale
     * state followed by an effect-triggered re-render.
     */
    const [prevSyncProps, setPrevSyncProps] = useState({
        initialPhotos,
        initialTotal,
        initialError,
        activeFilter,
    });

    if (
        prevSyncProps.initialPhotos !== initialPhotos ||
        prevSyncProps.initialTotal !== initialTotal ||
        prevSyncProps.initialError !== initialError ||
        prevSyncProps.activeFilter !== activeFilter
    ) {
        setPrevSyncProps({
            initialPhotos,
            initialTotal,
            initialError,
            activeFilter,
        });

        setPhotos(initialPhotos);

        setTotal(initialTotal);

        setError(initialError);

        setSelectedPhoto(null);

        setCurrentFilter(activeFilter);
    }

    /*
     * Signed URLs
     */
    /*
     * Read through a ref so the callback below stays stable: otherwise
     * every arriving URL recreated it and re-armed each card's observer.
     */
    const signedUrlsRef = useRef(signedUrls);

    useEffect(() => {
        signedUrlsRef.current = signedUrls;
    }, [signedUrls]);

    const getSignedUrls = useCallback(
        async (photo: Photo) => {
            /*
             * Already loaded.
             */
            const existing = signedUrlsRef.current[photo.id];

            if (existing) {
                return existing;
            }

            /*
             * A request for this photo is already
             * running. Do not start another one.
             */
            if (signedUrlRequestsRef.current.has(photo.id)) {
                return null;
            }

            signedUrlRequestsRef.current.add(photo.id);

            setLoadingUrls((current) => ({
                ...current,
                [photo.id]: true,
            }));

            try {
                const result = await getPhotoSignedUrlsAction(photo.id);

                if (result.urls) {
                    setSignedUrls((current) => ({
                        ...current,
                        [photo.id]: result.urls!,
                    }));

                    return result.urls;
                }
            } finally {
                signedUrlRequestsRef.current.delete(photo.id);

                setLoadingUrls((current) => ({
                    ...current,
                    [photo.id]: false,
                }));
            }
        },
        [],
    );

    /*
     * Photo viewer
     */
    const openModal = async (photo: Photo) => {
        setSelectedPhoto(photo);

        await getSignedUrls(photo);
    };

    const closeModal = () => {
        setSelectedPhoto(null);
    };

    /*
     * ============================================
     * PHOTO MUTATIONS
     * ============================================
     *
     * All photo mutations use the same pattern:
     *
     * 1. snapshot current UI state
     * 2. apply optimistic state
     * 3. run the server action
     * 4. keep state + toast on success
     * 5. restore the exact snapshot + toast on failure
     */

    const showPhotoMutationSuccess = (update: PhotoUpdate) => {
        if (update.approved !== undefined) {
            toast.success(
                t(
                    update.approved
                        ? "notifications.photoApproved"
                        : "notifications.photoUnapproved",
                ),
            );

            return;
        }

        if (update.hidden !== undefined) {
            toast.success(
                t(
                    update.hidden
                        ? "notifications.photoHidden"
                        : "notifications.photoShown",
                ),
            );

            return;
        }

        if (update.favourite !== undefined) {
            toast.success(
                t(
                    update.favourite
                        ? "notifications.photoFavourited"
                        : "notifications.photoUnfavourited",
                ),
            );
        }
    };

    const handleUpdate = async (id: string, update: PhotoUpdate) => {
        if (actionLoading[id]) {
            return;
        }

        const previousIndex = photos.findIndex((photo) => photo.id === id);

        if (previousIndex === -1) {
            toast.error(t("notifications.photoUpdateFailed"));

            return;
        }

        const previousPhoto = photos[previousIndex];

        if (!previousPhoto) {
            toast.error(t("notifications.photoUpdateFailed"));

            return;
        }

        const nextPhoto: Photo = {
            ...previousPhoto,
            ...update,
        };

        const remainsVisible = matchesActivePhotoFilter(nextPhoto, currentFilter);

        const wasSelected = selectedPhoto?.id === id;

        setActionLoading((current) => ({
            ...current,
            [id]: true,
        }));

        /*
         * Optimistically update the card.
         *
         * If the mutation makes the photo no longer
         * match the current filter, remove it from the
         * visible list immediately.
         */
        setPhotos((current) =>
            current.flatMap((photo) => {
                if (photo.id !== id) {
                    return [photo];
                }

                const updatedPhoto: Photo = {
                    ...photo,
                    ...update,
                };

                return matchesActivePhotoFilter(updatedPhoto, currentFilter)
                    ? [updatedPhoto]
                    : [];
            }),
        );

        if (!remainsVisible) {
            setTotal((current) => Math.max(0, current - 1));
        }

        setSelectedPhoto((current) => {
            if (current?.id !== id) {
                return current;
            }

            /*
             * A photo leaving the active filtered
             * list also leaves the viewer.
             */
            if (!remainsVisible) {
                return null;
            }

            return {
                ...current,
                ...update,
            };
        });

        try {
            const result = await updatePhotoAction(id, weddingId, update);

            if (!result.success) {
                throw new Error(result.error ?? "Photo update failed");
            }

            showPhotoMutationSuccess(update);

            // The last visible photo left this filter: bring in the next ones.
            if (!remainsVisible && photos.length === 1) void handleLoadMore();
        } catch (mutationError) {
            console.error("Photo update error:", mutationError);

            /*
             * Restore exactly the photo that existed
             * before the optimistic mutation.
             */
            setPhotos((current) => {
                const withoutPhoto = current.filter((photo) => photo.id !== id);

                const restored = [...withoutPhoto];

                restored.splice(
                    Math.min(previousIndex, restored.length),
                    0,
                    previousPhoto,
                );

                return restored;
            });

            if (!remainsVisible) {
                setTotal((current) => current + 1);
            }

            if (wasSelected) {
                setSelectedPhoto(previousPhoto);
            }

            toast.error(t("notifications.photoUpdateFailed"));
        } finally {
            setActionLoading((current) => ({
                ...current,
                [id]: false,
            }));
        }
    };

    /*
     * Delete starts with the confirmation modal.
     */
    const handleDelete = (id: string) => {
        if (actionLoading[id]) {
            return;
        }

        setPhotoToDelete(id);
    };

    const confirmDeletePhoto = async () => {
        if (!photoToDelete) {
            return;
        }

        const id = photoToDelete;

        if (actionLoading[id]) {
            return;
        }

        const previousIndex = photos.findIndex((photo) => photo.id === id);

        const previousPhoto = previousIndex >= 0 ? photos[previousIndex] : null;

        if (!previousPhoto) {
            toast.error(t("notifications.photoDeleteFailed"));

            throw new Error("Photo not found in client state");
        }

        const wasSelected = selectedPhoto?.id === id;

        setActionLoading((current) => ({
            ...current,
            [id]: true,
        }));

        /*
         * Optimistic delete.
         */
        setPhotos((current) => current.filter((photo) => photo.id !== id));

        setTotal((current) => Math.max(0, current - 1));

        if (wasSelected) {
            setSelectedPhoto(null);
        }

        try {
            const result = await deletePhotoAction(id, weddingId);

            if (!result.success) {
                throw new Error(result.error ?? "Photo delete failed");
            }

            /*
             * Clear any now-unused signed URL state.
             */
            setSignedUrls((current) => {
                const next = {
                    ...current,
                };

                delete next[id];

                return next;
            });

            toast.success(t("notifications.photoDeleted"));

            if (photos.length === 1) void handleLoadMore();
        } catch (deleteError) {
            console.error("Delete photo error:", deleteError);

            /*
             * Roll back the optimistic deletion.
             */
            setPhotos((current) => {
                if (current.some((photo) => photo.id === id)) {
                    return current;
                }

                const restored = [...current];

                restored.splice(
                    Math.min(previousIndex, restored.length),
                    0,
                    previousPhoto,
                );

                return restored;
            });

            setTotal((current) => current + 1);

            if (wasSelected) {
                setSelectedPhoto(previousPhoto);
            }

            toast.error(t("notifications.photoDeleteFailed"));

            /*
             * Keep ConfirmationModal open on failure.
             */
            throw deleteError;
        } finally {
            setActionLoading((current) => ({
                ...current,
                [id]: false,
            }));
        }
    };

    /*
     * Download helpers
     */
    const saveBlob = useCallback((blob: Blob, filename: string) => {
        const objectUrl = URL.createObjectURL(blob);
        const anchor = document.createElement("a");

        anchor.href = objectUrl;
        anchor.download = filename;

        document.body.appendChild(anchor);
        anchor.click();
        anchor.remove();

        /*
         * Delay revocation slightly so browsers have time
         * to consume the object URL after the click.
         */
        window.setTimeout(() => {
            URL.revokeObjectURL(objectUrl);
        }, 1000);
    }, []);

    /*
     * Download one photo
     */
    const handleDownload = async (photo: Photo) => {
        if (downloadLoading[photo.id]) {
            return;
        }

        setDownloadLoading((current) => ({
            ...current,
            [photo.id]: true,
        }));

        try {
            const urls = await getSignedUrls(photo);

            if (!urls?.original) {
                throw new Error("Signed photo URL unavailable");
            }

            const response = await fetch(urls.original, {
                cache: "no-store",
            });

            if (!response.ok) {
                throw new Error(`Photo download failed with ${response.status}`);
            }

            const blob = await response.blob();

            if (blob.size === 0) {
                throw new Error("Downloaded photo was empty");
            }

            saveBlob(blob, `wedding-photo-${photo.id.slice(0, 8)}.webp`);

            toast.success(t("notifications.photoDownloaded"));
        } catch (downloadError) {
            console.error("Photo download error:", downloadError);

            toast.error(t("notifications.photoDownloadFailed"));
        } finally {
            setDownloadLoading((current) => ({
                ...current,
                [photo.id]: false,
            }));
        }
    };

    /*
     * Download ZIP
     */
    const waitForQueuedZip = async (
        statusUrl: string,
    ): Promise<QueuedZipStatusResponse> => {
        const startedAt = Date.now();

        while (Date.now() - startedAt < ZIP_POLL_TIMEOUT_MS) {
            const response = await fetch(statusUrl, {
                cache: "no-store",
            });

            const payload = (await response
                .json()
                .catch(() => null)) as QueuedZipStatusResponse | null;

            if (!response.ok) {
                throw new Error(
                    `ZIP status failed with ${response.status}: ${
                        payload?.errorCode ?? "unknown"
                    }`,
                );
            }

            if (!payload) {
                throw new Error("Invalid ZIP status response");
            }

            if (payload.status === "ready") {
                return payload;
            }

            if (payload.status === "failed") {
                throw new Error(`Queued ZIP failed: ${payload.errorCode ?? "unknown"}`);
            }

            const retrySeconds = Math.min(
                10,
                Math.max(2, payload.retryAfterSeconds ?? 2),
            );

            await sleep(retrySeconds * 1000);
        }

        throw new Error("ZIP export polling timed out");
    };

    const handleZipDownload = async (filter: "all" | "favourites") => {
        if (zipLoading) {
            return;
        }

        setZipLoading(filter);

        try {
            const url =
                `/api/admin/zip?weddingId=${weddingId}` +
                (filter === "favourites" ? "&filter=favourites" : "");

            const response = await fetch(url, {
                method: "POST",
                cache: "no-store",
            });

            /*
             * Large album: the server created/reused a queued export.
             */
            if (response.status === 202) {
                const queued = (await response.json()) as QueuedZipResponse;

                if (!queued.exportId || !queued.statusUrl) {
                    throw new Error("Invalid queued ZIP response");
                }

                toast.info(
                    t("notifications.zipQueued", {
                        count: queued.photoCount,
                    }),
                );

                let ready: QueuedZipStatusResponse;

                try {
                    ready = await waitForQueuedZip(queued.statusUrl);
                } catch (queueError) {
                    if (
                        queueError instanceof Error &&
                        queueError.message === "ZIP export polling timed out"
                    ) {
                        toast.error(t("notifications.zipExportTimedOut"));

                        return;
                    }

                    throw queueError;
                }

                if (!ready.downloads?.length) {
                    throw new Error("Queued ZIP is ready without a download URL");
                }

                // Browsers block several downloads at once, so more than one file becomes a list.
                if (ready.downloads.length > 1) {
                    setZipParts(ready.downloads);
                    return;
                }

                startUrlDownload(ready.downloads[0].url);

                toast.success(t("notifications.zipReady"));

                return;
            }

            if (!response.ok) {
                const detail = await response.json().catch(() => null);

                throw new Error(
                    `ZIP generation failed with ${response.status}: ${
                        detail?.code ?? "unknown"
                    }`,
                );
            }

            /*
             * Small album: immediate ZIP stream.
             */
            const blob = await response.blob();

            if (blob.size === 0) {
                throw new Error("Generated ZIP was empty");
            }

            const date = new Date().toISOString().slice(0, 10);

            saveBlob(blob, `wedding-photos-${filter}-${date}.zip`);

            toast.success(t("notifications.zipDownloaded"));
        } catch (zipError) {
            console.error("ZIP download error:", zipError);

            const queuedFailure =
                zipError instanceof Error &&
                zipError.message.startsWith("Queued ZIP failed:");

            toast.error(
                queuedFailure
                    ? t("notifications.zipExportFailed")
                    : t("notifications.zipDownloadFailed"),
            );
        } finally {
            setZipLoading(null);
        }
    };

    /*
     * Load more
     */
    const handleLoadMore = async () => {
        if (loadingMore || photos.length >= total) {
            return;
        }

        setLoadingMore(true);

        try {
            const filters =
                currentFilter === "favourites"
                    ? {
                        favourite: true,
                    }
                    : currentFilter === "hidden"
                        ? {
                            hidden: true,
                        }
                        : currentFilter === "unapproved"
                            ? {
                                approved: false,
                            }
                            : undefined;

            const last = photos.at(-1);

            const result = await getPhotosAction(
                weddingId,
                filters,
                PAGE_SIZE,
                last ? { createdAt: last.created_at, id: last.id } : undefined,
            );

            if (result.photos) {
                setPhotos((current) => [...current, ...result.photos]);

                if (result.total !== undefined) {
                    setTotal(result.total);
                }
            }
        } catch (loadError) {
            console.error("Load more error:", loadError);
        } finally {
            setLoadingMore(false);
        }
    };

    /*
     * Gallery links
     */
    const loadGalleryTokens = useCallback(async () => {
        setLoadingTokens(true);
        setGalleryTokensError(false);

        try {
            const result = await listGalleryTokensAction(weddingId);

            if (result.error) {
                throw new Error(result.error);
            }

            setGalleryTokens(result.tokens ?? []);

            return true;
        } catch (loadError) {
            console.error("Load gallery links error:", loadError);

            setGalleryTokensError(true);

            return false;
        } finally {
            setLoadingTokens(false);
        }
    }, [weddingId]);

    const openShareModal = () => {
        setShareOpen(true);
        setShareUrl(null);
        setCopied(false);
        setCopiedTokenId(null);
        setGalleryTokensError(false);
        setShowCreateForm(false);

        void loadGalleryTokens();
    };

    const closeShareModal = () => {
        if (shareLoading || galleryTokenDeleteLoading) {
            return;
        }

        setShareOpen(false);
        setShareUrl(null);
        setCopied(false);
        setCopiedTokenId(null);
        setShowCreateForm(false);
    };

    const handleCreateGalleryLink = async () => {
        if (shareLoading) {
            return;
        }

        setShareLoading(true);

        try {
            const result = await createGalleryTokenAction({
                weddingId,
                showMessages,
                expiresInDays: expiresInDays ? Number(expiresInDays) : undefined,
                photoFilter,
                label: galleryLabel.trim() || "Wedding Gallery",
            });

            if (!result.url) {
                throw new Error(result.error ?? "Failed to create gallery link");
            }

            setShareUrl(result.url);
            setCopied(false);

            toast.success(t("notifications.galleryLinkCreated"));

            /*
             * Refresh the list in the background so the newly
             * created link is available when the user goes back.
             */
            void loadGalleryTokens();
        } catch (createError) {
            console.error("Create gallery link error:", createError);

            toast.error(t("notifications.galleryLinkCreateFailed"));
        } finally {
            setShareLoading(false);
        }
    };

    const copyTextToClipboard = useCallback(async (value: string) => {
        if (navigator.clipboard?.writeText) {
            try {
                await navigator.clipboard.writeText(value);
                return;
            } catch (clipboardError) {
                console.warn(
                    "Clipboard API unavailable, using fallback:",
                    clipboardError,
                );
            }
        }

        /*
         * Fallback for older browsers, denied clipboard
         * permissions, and non-secure local contexts.
         */
        const textarea = document.createElement("textarea");

        textarea.value = value;
        textarea.setAttribute("readonly", "");
        textarea.style.position = "fixed";
        textarea.style.left = "-9999px";
        textarea.style.opacity = "0";

        document.body.appendChild(textarea);
        textarea.focus();
        textarea.select();

        let copiedSuccessfully = false;

        try {
            copiedSuccessfully = document.execCommand("copy");
        } finally {
            textarea.remove();
        }

        if (!copiedSuccessfully) {
            throw new Error("Clipboard copy failed");
        }
    }, []);

    const handleCopy = async () => {
        if (!shareUrl || copying) {
            return;
        }

        setCopying(true);

        try {
            await copyTextToClipboard(shareUrl);

            setCopied(true);

            toast.success(t("notifications.galleryLinkCopied"));

            window.setTimeout(() => {
                setCopied(false);
            }, 2000);
        } catch (copyError) {
            console.error("Copy gallery link error:", copyError);

            toast.error(t("notifications.galleryLinkCopyFailed"));
        } finally {
            setCopying(false);
        }
    };

    const handleCopyExistingToken = async (token: GalleryToken) => {
        if (copying || copyingTokenId) {
            return;
        }

        setCopyingTokenId(token.id);

        try {
            const url = `${window.location.origin}/gallery/${token.token}`;

            await copyTextToClipboard(url);

            setCopiedTokenId(token.id);

            toast.success(t("notifications.galleryLinkCopied"));

            window.setTimeout(() => {
                setCopiedTokenId((current) => (current === token.id ? null : current));
            }, 2000);
        } catch (copyError) {
            console.error("Copy existing gallery link error:", copyError);

            toast.error(t("notifications.galleryLinkCopyFailed"));
        } finally {
            setCopyingTokenId(null);
        }
    };

    const handleDeleteToken = (id: string) => {
        if (galleryTokenDeleteLoading) {
            return;
        }

        setGalleryTokenToDelete(id);
    };

    const confirmDeleteToken = async () => {
        if (!galleryTokenToDelete || galleryTokenDeleteLoading) {
            return;
        }

        const id = galleryTokenToDelete;
        const previousTokens = galleryTokens;

        setGalleryTokenDeleteLoading(id);

        /*
         * Optimistically remove the link. Roll back if the
         * server rejects the mutation.
         */
        setGalleryTokens((current) => current.filter((token) => token.id !== id));

        try {
            const result = await deleteGalleryTokenAction(id, weddingId);

            if (!result.success) {
                throw new Error(result.error ?? "Delete gallery link failed");
            }

            toast.success(t("notifications.galleryLinkDeleted"));
        } catch (deleteError) {
            console.error("Delete gallery link error:", deleteError);

            setGalleryTokens(previousTokens);

            toast.error(t("notifications.galleryLinkDeleteFailed"));

            /*
             * Keep ConfirmationModal open on failure.
             */
            throw deleteError;
        } finally {
            setGalleryTokenDeleteLoading(null);
        }
    };

    /*
     * Filters
     *
     * Switching tabs used to be a plain router.push(), which on
     * this force-dynamic route means: full navigation, re-run
     * the server component (re-check auth, re-query Supabase),
     * re-render, then finally show anything -- visibly slower
     * than it needs to be for what's really just "run a
     * differently-filtered query and swap a list". Instead, we
     * fetch the new filter's first page directly (the same
     * server action handleLoadMore already uses) and update the
     * UI as soon as that one query resolves, then bring the URL
     * in line in the background so the tab stays linkable/
     * bookmarkable and back/forward still works.
     */
    const handleFilterChange = (filter?: string) => {
        if (filter === currentFilter) {
            return;
        }

        const requestId = ++filterRequestIdRef.current;

        setCurrentFilter(filter);

        setFilterSwitching(true);

        setSelectedPhoto(null);

        const filters =
            filter === "favourites"
                ? {
                    favourite: true,
                }
                : filter === "hidden"
                    ? {
                        hidden: true,
                    }
                    : filter === "unapproved"
                        ? {
                            approved: false,
                        }
                        : undefined;

        void getPhotosAction(weddingId, filters, PAGE_SIZE)
            .then((result) => {
                /*
                 * A newer tab click already landed --
                 * discard this now-stale response.
                 */
                if (requestId !== filterRequestIdRef.current) {
                    return;
                }

                setPhotos(result.photos ?? []);

                setTotal(result.total ?? 0);

                setError(result.error);
            })
            .catch((filterError) => {
                if (requestId !== filterRequestIdRef.current) {
                    return;
                }

                console.error("Filter switch error:", filterError);

                setError(t("notifications.photosLoadFailed"));
            })
            .finally(() => {
                if (requestId === filterRequestIdRef.current) {
                    setFilterSwitching(false);
                }
            });

        const base =
            role === "admin"
                ? `/admin/weddings/${weddingId}/photos`
                : `/couple/weddings/${weddingId}/photos`;

        const url = filter ? `${base}?filter=${filter}` : base;

        startTransition(() => {
            router.replace(url, {
                scroll: false,
            });
        });
    };

    /*
     * Viewer navigation
     */
    const modalIndex = photos.findIndex(
        (photo) => photo.id === selectedPhoto?.id,
    );

    const goPrev = async () => {
        if (modalIndex <= 0) {
            return;
        }

        await openModal(photos[modalIndex - 1]);
    };

    const goNext = async () => {
        if (modalIndex >= photos.length - 1) {
            return;
        }

        await openModal(photos[modalIndex + 1]);
    };

    return (
        <div
            className={cn(
                "relative overflow-hidden bg-background",
                role === "admin" ? "min-h-[calc(100vh-4rem)]" : "min-h-screen",
            )}
        >
            {/* Couple ambient only */}
            {role === "couple" && (
                <div aria-hidden className="pointer-events-none absolute inset-0">
                    <div className="absolute left-1/2 top-[-320px] h-[680px] w-[920px] -translate-x-1/2 rounded-full bg-[hsl(var(--blush))]/20 blur-[150px]" />
                </div>
            )}

            {/* =====================================
                COUPLE HEADER ONLY
            ===================================== */}
            {role === "couple" && (
                <header className="sticky top-0 z-40 border-b border-border/60 bg-background/85 backdrop-blur-xl">
                    <div className="mx-auto flex h-16 max-w-7xl items-center justify-between px-4 sm:px-6">
                        {/* Brand */}
                        <Link
                            href={`/couple/weddings/${weddingId}`}
                            className="flex items-center gap-2.5"
                        >
                            <div className="flex h-8 w-8 items-center justify-center rounded-full bg-[hsl(var(--primary))] text-white shadow-sm">
                                <Heart className="h-3.5 w-3.5" fill="currentColor" />
                            </div>

                            <span className="font-serif text-xl tracking-tight text-foreground">
                Wedora
              </span>
                        </Link>

                        <div className="flex items-center gap-1 sm:gap-2">
                            <ThemeToggle />

                            <Link
                                href={`/couple/weddings/${weddingId}/seating`}
                                aria-label={t("seating")}
                                className="flex h-9 items-center gap-2 rounded-full px-3 text-xs font-medium text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground sm:px-4"
                            >
                                <Armchair className="h-3.5 w-3.5" strokeWidth={1.6} />

                                <span className="hidden sm:inline">{t("seating")}</span>
                            </Link>

                            {entitlements.publicGallery && (
                                <button
                                    type="button"
                                    onClick={openShareModal}
                                    aria-label={t("shareGallery")}
                                    className="flex h-9 items-center gap-2 rounded-full px-3 text-xs font-medium text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground sm:px-4"
                                >
                                    <Share2 className="h-3.5 w-3.5" strokeWidth={1.6} />

                                    <span className="hidden md:inline">{t("shareGallery")}</span>
                                </button>
                            )}

                            {entitlements.bulkPhotoExport && (
                                <ZipMenu
                                    zipLoading={zipLoading}
                                    onDownload={handleZipDownload}
                                    compact
                                />
                            )}

                            <button
                                type="button"
                                onClick={() => void signOutAction(role)}
                                aria-label={tc("logout")}
                                className="flex h-9 w-9 items-center justify-center rounded-full border border-border/70 bg-card text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground sm:w-auto sm:px-3"
                            >
                                <LogOut className="h-3.5 w-3.5" strokeWidth={1.6} />

                                <span className="ml-2 hidden lg:inline">{tc("logout")}</span>
                            </button>
                        </div>
                    </div>
                </header>
            )}

            {/* =====================================
                PAGE
            ===================================== */}
            <main className="relative z-10 mx-auto max-w-7xl px-4 py-8 sm:px-6 sm:py-10">
                {/* Heading */}
                <div className="mb-8">
                    {/* Admin navigation */}
                    {role === "admin" && (
                        <Link
                            href={`/admin/weddings/${weddingId}`}
                            className="mb-6 inline-flex items-center gap-2 text-xs font-medium text-muted-foreground transition-colors hover:text-foreground"
                        >
                            <ArrowLeft className="h-3.5 w-3.5" strokeWidth={1.6} />

                            {t("backToWedding")}
                        </Link>
                    )}

                    <div className="flex flex-col justify-between gap-6 lg:flex-row lg:items-end">
                        <div>
                            {role === "admin" && weddingName && (
                                <p className="mb-3 text-[10px] font-medium uppercase tracking-[0.2em] text-[hsl(var(--primary))]">
                                    {weddingName}
                                </p>
                            )}

                            <h1 className="font-serif text-4xl font-light tracking-[-0.025em] text-foreground sm:text-5xl">
                                {t("title")}
                            </h1>

                            {role === "admin" ? (
                                <p className="mt-3 max-w-xl text-sm leading-6 text-muted-foreground">
                                    {t("description")}
                                </p>
                            ) : (
                                adminEmail && (
                                    <p className="mt-3 text-xs text-muted-foreground">
                                        {adminEmail}
                                    </p>
                                )
                            )}
                        </div>

                        <div className="flex flex-wrap items-center gap-2">
                            {/* Count */}
                            <div className="rounded-full border border-border/70 bg-card px-4 py-2.5 text-xs text-muted-foreground shadow-sm">
                                {t("photoCount", {
                                    count: total,
                                })}
                            </div>

                            {/* Admin actions */}
                            {role === "admin" && (
                                <>
                                    {entitlements.publicGallery && (
                                        <button
                                            type="button"
                                            onClick={openShareModal}
                                            className="btn-secondary justify-center"
                                        >
                                            <Share2 className="h-4 w-4" />

                                            {t("shareGallery")}
                                        </button>
                                    )}

                                    {entitlements.bulkPhotoExport && (
                                        <ZipMenu
                                            zipLoading={zipLoading}
                                            onDownload={handleZipDownload}
                                        />
                                    )}
                                </>
                            )}
                        </div>
                    </div>
                </div>

                {/* =====================================
                    FILTERS
                ===================================== */}
                <div className="mb-7 flex items-center gap-2 overflow-x-auto pb-1">
                    {FILTERS.map(({ key, label }) => {
                        const active = currentFilter === key || (!currentFilter && !key);

                        return (
                            <button
                                key={label}
                                type="button"
                                onClick={() => handleFilterChange(key)}
                                className={cn(
                                    "flex shrink-0 items-center gap-1.5 rounded-full border px-4 py-2 text-[11px] font-medium transition",
                                    active
                                        ? "border-foreground bg-foreground text-background shadow-sm"
                                        : "border-border/70 bg-card text-muted-foreground hover:border-foreground/15 hover:text-foreground",
                                )}
                            >
                                {active && filterSwitching && (
                                    <Loader2 className="h-3 w-3 animate-spin" />
                                )}

                                {label}
                            </button>
                        );
                    })}
                </div>

                {/* Error */}
                {error && (
                    <div
                        role="alert"
                        className="mb-6 rounded-2xl border border-destructive/15 bg-destructive/[0.06] px-4 py-3.5"
                    >
                        <p className="text-xs leading-5 text-destructive">{error}</p>
                    </div>
                )}

                {/* Empty */}
                {photos.length === 0 && total === 0 && (
                    <div className="rounded-[2rem] border border-border/60 bg-card/70 px-6 py-20 text-center shadow-sm backdrop-blur">
                        <div className="mx-auto mb-5 flex h-12 w-12 items-center justify-center rounded-xl bg-secondary">
                            <Images
                                className="h-5 w-5 text-muted-foreground"
                                strokeWidth={1.5}
                            />
                        </div>

                        <h2 className="font-serif text-2xl font-light text-foreground">
                            {t("noPhotos")}
                        </h2>

                        <p className="mx-auto mt-2 max-w-sm text-sm leading-6 text-muted-foreground">
                            {t("noPhotosMatchingFilter")}
                        </p>
                    </div>
                )}

                {/* Photos */}
                {photos.length > 0 && (
                    <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 sm:gap-4 lg:grid-cols-4 xl:grid-cols-5">
                        {photos.map((photo, index) => (
                            <PhotoCard
                                key={photo.id}
                                photo={photo}
                                thumbnailUrl={signedUrls[photo.id]?.thumb ?? photo.thumbUrl ?? undefined}
                                isLoadingUrl={loadingUrls[photo.id]}
                                isActionLoading={actionLoading[photo.id]}
                                onOpen={() => void openModal(photo)}
                                onUpdate={handleUpdate}
                                onDelete={handleDelete}
                                onUrlNeeded={getSignedUrls}
                                eager={index === 0}
                            />
                        ))}
                    </div>
                )}

                {/* Load more */}
                {photos.length < total && (
                    <div className="mt-12 flex justify-center">
                        <button
                            type="button"
                            onClick={() => void handleLoadMore()}
                            disabled={loadingMore}
                            className="btn-secondary min-w-[180px] justify-center"
                        >
                            {loadingMore ? (
                                <>
                                    <Loader2 className="h-4 w-4 animate-spin" />

                                    {tc("loading")}
                                </>
                            ) : (
                                t("loadMore")
                            )}
                        </button>
                    </div>
                )}
            </main>

            {/* =====================================
                PHOTO VIEWER
            ===================================== */}
            {selectedPhoto && (
                <PhotoModal
                    photo={selectedPhoto}
                    urls={signedUrls[selectedPhoto.id]}
                    isLoadingUrl={loadingUrls[selectedPhoto.id]}
                    isActionLoading={actionLoading[selectedPhoto.id]}
                    isDownloadLoading={downloadLoading[selectedPhoto.id]}
                    hasPrev={modalIndex > 0}
                    hasNext={modalIndex < photos.length - 1}
                    onClose={closeModal}
                    onPrev={() => void goPrev()}
                    onNext={() => void goNext()}
                    onUpdate={handleUpdate}
                    onDelete={handleDelete}
                    onDownload={handleDownload}
                />
            )}

            {/* =====================================
                SHARE GALLERY
            ===================================== */}
            {shareOpen && (
                <ShareGalleryModal
                    shareUrl={shareUrl}
                    setShareUrl={setShareUrl}
                    onClose={closeShareModal}
                    galleryTokens={galleryTokens}
                    loadingTokens={loadingTokens}
                    galleryTokensError={galleryTokensError}
                    showCreateForm={showCreateForm}
                    setShowCreateForm={setShowCreateForm}
                    galleryLabel={galleryLabel}
                    setGalleryLabel={setGalleryLabel}
                    photoFilter={photoFilter}
                    setPhotoFilter={setPhotoFilter}
                    showMessages={showMessages}
                    setShowMessages={setShowMessages}
                    expiresInDays={expiresInDays}
                    setExpiresInDays={setExpiresInDays}
                    shareLoading={shareLoading}
                    copied={copied}
                    copying={copying}
                    copyingTokenId={copyingTokenId}
                    copiedTokenId={copiedTokenId}
                    deletingTokenId={galleryTokenDeleteLoading}
                    onCopy={() => void handleCopy()}
                    onCopyToken={(token) => void handleCopyExistingToken(token)}
                    onRetryTokens={() => void loadGalleryTokens()}
                    onCreate={() => void handleCreateGalleryLink()}
                    onDeleteToken={handleDeleteToken}
                />
            )}
            <Modal open={zipParts.length > 0} onClose={closeZipParts}>
                <h2 className="pr-10 font-serif text-3xl font-light tracking-tight text-foreground">
                    {t("zipParts.title")}
                </h2>
                <p className="mt-3 text-sm leading-6 text-muted-foreground">
                    {t("zipParts.description", {
                        photos: zipParts.reduce((sum, part) => sum + part.photoCount, 0),
                        parts: zipParts.length,
                    })}
                </p>
                <ul className="mt-6 max-h-[50vh] divide-y divide-border/60 overflow-y-auto rounded-2xl border border-border/70">
                    {zipParts.map((part, index) => (
                        <li key={part.url} className="flex items-center justify-between gap-4 px-4 py-3">
                            <div className="min-w-0">
                                <p className="text-sm font-medium text-foreground">
                                    {t("zipParts.file", { number: index + 1 })}
                                </p>
                                <p className="mt-0.5 text-xs text-muted-foreground">
                                    {t("zipParts.details", {
                                        count: part.photoCount,
                                        size: Math.max(1, Math.round(part.bytes / 1_000_000)),
                                    })}
                                </p>
                            </div>
                            <a
                                href={part.url}
                                rel="noopener"
                                className="btn-secondary min-h-11 shrink-0"
                                aria-label={`${t("download")}: ${t("zipParts.file", { number: index + 1 })}`}
                            >
                                <Download className="h-4 w-4" aria-hidden />
                                {t("download")}
                            </a>
                        </li>
                    ))}
                </ul>
            </Modal>

            <ConfirmationModal
                open={photoToDelete !== null}
                onOpenChange={(open) => {
                    if (!open) {
                        setPhotoToDelete(null);
                    }
                }}
                variant="destructive"
                title={t("confirmations.deletePhoto.title")}
                description={t("confirmations.deletePhoto.description")}
                confirmLabel={t("confirmations.deletePhoto.confirm")}
                cancelLabel={tc("cancel")}
                loading={photoToDelete ? Boolean(actionLoading[photoToDelete]) : false}
                onConfirm={confirmDeletePhoto}
            />

            {/* =====================================
    DELETE GALLERY LINK CONFIRMATION
===================================== */}
            <ConfirmationModal
                open={galleryTokenToDelete !== null}
                onOpenChange={(open) => {
                    if (!open) {
                        setGalleryTokenToDelete(null);
                    }
                }}
                variant="destructive"
                title={t("confirmations.deleteGalleryLink.title")}
                description={t("confirmations.deleteGalleryLink.description")}
                confirmLabel={t("confirmations.deleteGalleryLink.confirm")}
                cancelLabel={tc("cancel")}
                loading={galleryTokenDeleteLoading !== null}
                onConfirm={confirmDeleteToken}
            />
        </div>
    );
}

/*
 * ============================================
 * ZIP MENU
 * ============================================
 */
function ZipMenu({
                     zipLoading,
                     onDownload,
                     compact = false,
                 }: {
    zipLoading: "all" | "favourites" | null;
    onDownload: (filter: "all" | "favourites") => Promise<void>;
    compact?: boolean;
}) {
    const t = useTranslations("dashboard.photos");

    const [open, setOpen] = useState(false);

    return (
        <div className="relative">
            <button
                type="button"
                disabled={zipLoading !== null}
                onClick={() => setOpen((current) => !current)}
                aria-label={t("downloadZip")}
                className={cn(
                    compact
                        ? "flex h-9 items-center gap-2 rounded-full px-3 text-xs font-medium text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground disabled:opacity-50 sm:px-4"
                        : "btn-secondary justify-center disabled:opacity-50",
                )}
            >
                {zipLoading ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                    <ArchiveIcon className="h-4 w-4" strokeWidth={1.6} />
                )}

                <span className={cn(compact ? "hidden lg:inline" : "hidden sm:inline")}>
          {zipLoading ? t("preparingZip") : t("downloadZip")}
        </span>
            </button>

            {open && (
                <>
                    {/* Click-away layer */}
                    <button
                        type="button"
                        aria-label="Close download menu"
                        className="fixed inset-0 z-20 cursor-default"
                        onClick={() => setOpen(false)}
                    />

                    <div className="absolute right-0 top-full z-30 mt-2 w-52 overflow-hidden rounded-2xl border border-border/70 bg-card p-1.5 shadow-xl">
                        <button
                            type="button"
                            onClick={() => {
                                setOpen(false);

                                void onDownload("all");
                            }}
                            disabled={zipLoading !== null}
                            className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2.5 text-left text-xs text-foreground transition-colors hover:bg-secondary"
                        >
                            <Download className="h-3.5 w-3.5 text-muted-foreground" />

                            {t("allPhotos")}
                        </button>

                        <button
                            type="button"
                            onClick={() => {
                                setOpen(false);

                                void onDownload("favourites");
                            }}
                            disabled={zipLoading !== null}
                            className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2.5 text-left text-xs text-foreground transition-colors hover:bg-secondary"
                        >
                            <Heart className="h-3.5 w-3.5 text-muted-foreground" />

                            {t("onlyFavourites")}
                        </button>
                    </div>
                </>
            )}
        </div>
    );
}

/*
 * ============================================
 * PHOTO CARD
 * ============================================
 */
function PhotoCard({
                       photo,
                       thumbnailUrl,
                       isLoadingUrl,
                       isActionLoading,
                       onOpen,
                       onUpdate,
                       onDelete,
                       onUrlNeeded,
                       eager = false,
                   }: {
    photo: Photo;
    thumbnailUrl?: string;
    isLoadingUrl?: boolean;
    isActionLoading?: boolean;
    onOpen: () => void;
    onUpdate: (id: string, update: PhotoUpdate) => void;
    onDelete: (id: string) => void;
    onUrlNeeded: (photo: Photo) => void;
    eager?: boolean;
}) {
    const t = useTranslations("dashboard.photos");

    const cardRef = useRef<HTMLDivElement>(null);

    useEffect(() => {
        const element = cardRef.current;

        if (!element || thumbnailUrl) {
            return;
        }

        const requestUrl = () => {
            onUrlNeeded(photo);
        };

        if (typeof IntersectionObserver === "undefined") {
            requestUrl();
            return;
        }

        const observer = new IntersectionObserver(
            (entries) => {
                if (entries[0]?.isIntersecting) {
                    requestUrl();

                    observer.disconnect();
                }
            },
            {
                rootMargin: "300px",
            },
        );

        observer.observe(element);

        return () => {
            observer.disconnect();
        };
    }, [photo, thumbnailUrl, onUrlNeeded]);

    return (
        <div
            ref={cardRef}
            className={cn(
                /*
                 * Thumbnails are generated server-side as a
                 * plain 300x300 square (lib/sharp.ts, `fit:
                 * "cover"` with content-aware "attention"
                 * cropping) -- so this box has to be square
                 * too. It used to be a 4:5 portrait box, which
                 * made object-cover crop the *already-cropped*
                 * square thumbnail a second time, dumbly (no
                 * attention weighting), often slicing right
                 * through whatever the server-side crop had
                 * deliberately kept (a face, most often).
                 */
                "group relative aspect-square overflow-hidden rounded-[1.4rem] bg-muted",
                photo.hidden && "opacity-50",
            )}
            onMouseEnter={() => {
                onUrlNeeded(photo);
            }}
        >
            {/* Photo */}
            {thumbnailUrl ? (
                <Image
                    unoptimized
                    src={thumbnailUrl}
                    alt={photo.guest_name ?? "Wedding photo"}
                    fill
                    loading={eager ? "eager" : "lazy"}
                    sizes="(max-width: 640px) 50vw, (max-width: 1024px) 33vw, (max-width: 1280px) 25vw, 20vw"
                    className="cursor-pointer object-cover transition-transform duration-700 ease-out group-hover:scale-[1.035]"
                    onClick={onOpen}
                />
            ) : (
                <button
                    type="button"
                    aria-label={t("loadPhoto")}
                    onClick={() => onUrlNeeded(photo)}
                    className="absolute inset-0 w-full bg-muted"
                >
                    <div className="absolute inset-0 shimmer" />

                    {isLoadingUrl && (
                        <Loader2 className="absolute left-1/2 top-1/2 z-10 h-5 w-5 -translate-x-1/2 -translate-y-1/2 animate-spin text-muted-foreground" />
                    )}
                </button>
            )}

            {/* Open overlay */}
            {thumbnailUrl && (
                <button
                    type="button"
                    aria-label={t("openPhoto")}
                    onClick={onOpen}
                    className="absolute inset-0 bg-gradient-to-t from-black/50 via-transparent to-black/10 opacity-0 transition-opacity duration-300 sm:group-hover:opacity-100"
                />
            )}

            {/* Status */}
            <div className="pointer-events-none absolute left-3 top-3 flex gap-1.5">
                {photo.favourite && (
                    <div className="flex h-7 w-7 items-center justify-center rounded-full border border-white/10 bg-black/30 text-white backdrop-blur-md">
                        <Heart className="h-3.5 w-3.5 fill-current" />
                    </div>
                )}

                {photo.hidden && (
                    <div className="flex h-7 w-7 items-center justify-center rounded-full border border-white/10 bg-black/30 text-white backdrop-blur-md">
                        <EyeOff className="h-3.5 w-3.5" />
                    </div>
                )}

                {!photo.approved && (
                    <div className="flex h-7 w-7 items-center justify-center rounded-full border border-white/10 bg-black/30 text-white backdrop-blur-md">
                        <XCircle className="h-3.5 w-3.5" />
                    </div>
                )}
            </div>

            {/* Quick actions */}
            <div className="absolute right-3 top-3 flex gap-1.5 opacity-100 transition duration-200 sm:-translate-y-1 sm:opacity-0 sm:group-hover:translate-y-0 sm:group-hover:opacity-100">
                <QuickActionBtn
                    label={photo.favourite ? t("unfavourite") : t("favourite")}
                    onClick={(event) => {
                        event.stopPropagation();

                        onUpdate(photo.id, {
                            favourite: !photo.favourite,
                        });
                    }}
                    loading={isActionLoading}
                    active={photo.favourite}
                >
                    <Heart
                        className={cn("h-3.5 w-3.5", photo.favourite && "fill-current")}
                    />
                </QuickActionBtn>

                <QuickActionBtn
                    label={photo.hidden ? t("show") : t("hide")}
                    onClick={(event) => {
                        event.stopPropagation();

                        onUpdate(photo.id, {
                            hidden: !photo.hidden,
                        });
                    }}
                    loading={isActionLoading}
                >
                    {photo.hidden ? (
                        <Eye className="h-3.5 w-3.5" />
                    ) : (
                        <EyeOff className="h-3.5 w-3.5" />
                    )}
                </QuickActionBtn>

                <QuickActionBtn
                    label={t("deletePermanently")}
                    onClick={(event) => {
                        event.stopPropagation();

                        onDelete(photo.id);
                    }}
                    loading={isActionLoading}
                    danger
                >
                    <Trash2 className="h-3.5 w-3.5" />
                </QuickActionBtn>
            </div>

            {/* Guest name */}
            {photo.guest_name && (
                <div className="pointer-events-none absolute inset-x-0 bottom-0 px-4 pb-4 opacity-100 transition duration-300 sm:translate-y-2 sm:opacity-0 sm:group-hover:translate-y-0 sm:group-hover:opacity-100">
                    <p className="truncate text-left text-xs font-medium text-white drop-shadow">
                        {photo.guest_name}
                    </p>
                </div>
            )}
        </div>
    );
}

/*
 * ============================================
 * QUICK PHOTO ACTION
 * ============================================
 */
function QuickActionBtn({
                            children,
                            label,
                            onClick,
                            loading,
                            active,
                            danger,
                        }: {
    children: ReactNode;
    label: string;
    onClick: (event: MouseEvent<HTMLButtonElement>) => void;
    loading?: boolean;
    active?: boolean;
    danger?: boolean;
}) {
    return (
        <button
            type="button"
            aria-label={label}
            title={label}
            onClick={onClick}
            disabled={loading}
            className={cn(
                "flex h-8 w-8 items-center justify-center rounded-full border border-white/10 bg-black/30 text-white backdrop-blur-md transition-colors disabled:opacity-50",
                active && "bg-white text-black hover:bg-white/90",
                !active && !danger && "hover:bg-white/20",
                danger && "hover:bg-destructive/80 hover:text-white",
            )}
        >
            {loading ? <Loader2 className="h-3 w-3 animate-spin" /> : children}
        </button>
    );
}

/*
 * ============================================
 * PHOTO VIEWER
 * ============================================
 */
function PhotoModal({
                        photo,
                        urls,
                        isLoadingUrl,
                        isActionLoading,
                        isDownloadLoading,
                        hasPrev,
                        hasNext,
                        onClose,
                        onPrev,
                        onNext,
                        onUpdate,
                        onDelete,
                        onDownload,
                    }: {
    photo: Photo;
    urls?: {
        thumb: string;
        original: string;
    };
    isLoadingUrl?: boolean;
    isActionLoading?: boolean;
    isDownloadLoading?: boolean;
    hasPrev: boolean;
    hasNext: boolean;
    onClose: () => void;
    onPrev: () => void;
    onNext: () => void;
    onUpdate: (id: string, update: PhotoUpdate) => void;
    onDelete: (id: string) => void;
    onDownload: (photo: Photo) => void;
}) {
    const t = useTranslations("dashboard.photos");

    const locale = useLocale();

    /*
     * Keyboard navigation
     */
    useEffect(() => {
        const handleKeyDown = (event: KeyboardEvent) => {
            if (event.key === "Escape") {
                onClose();
            }

            if (event.key === "ArrowLeft" && hasPrev) {
                onPrev();
            }

            if (event.key === "ArrowRight" && hasNext) {
                onNext();
            }
        };

        window.addEventListener("keydown", handleKeyDown);

        const previousOverflow = document.body.style.overflow;

        document.body.style.overflow = "hidden";

        return () => {
            window.removeEventListener("keydown", handleKeyDown);

            document.body.style.overflow = previousOverflow;
        };
    }, [hasPrev, hasNext, onClose, onPrev, onNext]);

    /*
     * Rendered through a portal straight onto <body>.
     *
     * The admin layout wraps page content in a div with its
     * own `z-index: 10` (to sit above a decorative background),
     * which -- because setting z-index creates a new stacking
     * context -- caps EVERY descendant's stacking at that layer
     * no matter what z-index they claim for themselves. This
     * modal's own `z-50` was therefore still being painted
     * *underneath* the admin nav bar's `z-50` sticky header,
     * which lives outside that wrapper: the top of the photo
     * and its controls rendered hidden behind the nav instead
     * of on top of everything, as a real fullscreen viewer
     * needs to. Portaling to `document.body` escapes that
     * trapped stacking context entirely.
     */
    return createPortal(
        <div
            className="fixed inset-0 z-50 flex bg-[#090909] text-white"
            onClick={onClose}
        >
            {/* Main viewer */}
            <div
                className="relative min-w-0 flex-1"
                onClick={(event) => event.stopPropagation()}
            >
                {/* Ambient */}
                {urls?.original && (
                    <div
                        aria-hidden
                        className="pointer-events-none absolute inset-0 opacity-20"
                    >
                        <Image
                            unoptimized
                            src={urls.original}
                            alt=""
                            fill
                            sizes="100vw"
                            className="scale-110 object-cover blur-[90px]"
                        />

                        <div className="absolute inset-0 bg-black/50" />
                    </div>
                )}

                {/* Top controls */}
                <div className="absolute inset-x-0 top-0 z-20 flex items-center justify-between p-4 sm:p-6">
                    <button
                        type="button"
                        onClick={onClose}
                        aria-label={t("close")}
                        className="flex h-10 w-10 items-center justify-center rounded-full border border-white/10 bg-black/25 text-white backdrop-blur-md transition-colors hover:bg-white/15 lg:hidden"
                    >
                        <X className="h-4 w-4" />
                    </button>

                    <button
                        type="button"
                        onClick={() => onDownload(photo)}
                        disabled={isDownloadLoading}
                        aria-label={t("download")}
                        className="ml-auto flex h-10 w-10 items-center justify-center rounded-full border border-white/10 bg-black/25 text-white backdrop-blur-md transition-colors hover:bg-white/15 disabled:cursor-not-allowed disabled:opacity-50"
                    >
                        {isDownloadLoading ? (
                            <Loader2 className="h-4 w-4 animate-spin" />
                        ) : (
                            <Download className="h-4 w-4" />
                        )}
                    </button>
                </div>

                {/* Image */}
                <div className="relative flex h-full min-h-screen items-center justify-center px-3 pb-[310px] pt-16 lg:min-h-0 lg:pb-3 lg:pr-3 lg:pt-3">
                    {urls?.original ? (
                        <Image
                            unoptimized
                            key={photo.id}
                            src={urls.original}
                            alt={photo.guest_name ?? "Wedding photo"}
                            fill
                            priority
                            sizes="(max-width: 1024px) 100vw, 75vw"
                            className="object-contain px-3 py-16 lg:py-8"
                        />
                    ) : isLoadingUrl ? (
                        <Loader2 className="h-6 w-6 animate-spin text-white/50" />
                    ) : (
                        <div className="h-52 w-52 rounded-3xl bg-white/5" />
                    )}

                    {hasPrev && (
                        <button
                            type="button"
                            onClick={onPrev}
                            aria-label="Previous photo"
                            className="absolute left-3 top-1/2 z-10 flex h-11 w-11 -translate-y-1/2 items-center justify-center rounded-full border border-white/10 bg-black/25 text-white backdrop-blur-md transition-colors hover:bg-white/15 sm:left-6"
                        >
                            <ChevronLeft className="h-5 w-5" />
                        </button>
                    )}

                    {hasNext && (
                        <button
                            type="button"
                            onClick={onNext}
                            aria-label="Next photo"
                            className="absolute right-3 top-1/2 z-10 flex h-11 w-11 -translate-y-1/2 items-center justify-center rounded-full border border-white/10 bg-black/25 text-white backdrop-blur-md transition-colors hover:bg-white/15 lg:right-6"
                        >
                            <ChevronRight className="h-5 w-5" />
                        </button>
                    )}
                </div>
            </div>

            {/* Details */}
            <aside
                className="fixed inset-x-0 bottom-0 z-30 max-h-[48vh] overflow-y-auto rounded-t-[2rem] border-t border-border/70 bg-card p-6 text-foreground shadow-2xl lg:static lg:max-h-none lg:w-[340px] lg:shrink-0 lg:rounded-none lg:border-l lg:border-t-0 lg:p-7"
                onClick={(event) => event.stopPropagation()}
            >
                <div className="flex items-start justify-between gap-4">
                    <div className="min-w-0">
                        <h2 className="truncate font-serif text-2xl font-light tracking-tight">
                            {photo.guest_name ?? t("anonymousGuest")}
                        </h2>

                        <p className="mt-1 text-xs text-muted-foreground">
                            {formatDate(photo.created_at, locale)}
                        </p>
                    </div>

                    <button
                        type="button"
                        onClick={onClose}
                        aria-label={t("close")}
                        className="hidden h-9 w-9 shrink-0 items-center justify-center rounded-full border border-border/70 text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground lg:flex"
                    >
                        <X className="h-4 w-4" />
                    </button>
                </div>

                {/* Message */}
                {photo.message && (
                    <div className="mt-6 rounded-2xl border border-border/60 bg-secondary/35 p-4">
                        <p className="text-sm leading-6 text-foreground/80">
                            {photo.message}
                        </p>
                    </div>
                )}

                {/* Status */}
                {(photo.favourite || photo.hidden || !photo.approved) && (
                    <div className="mt-5 flex flex-wrap gap-2">
                        {photo.favourite && (
                            <StatusBadge
                                icon={<Heart className="h-3 w-3 fill-current" />}
                                label={t("favourites")}
                            />
                        )}

                        {photo.hidden && (
                            <StatusBadge
                                icon={<EyeOff className="h-3 w-3" />}
                                label={t("hidden")}
                            />
                        )}

                        {!photo.approved && (
                            <StatusBadge
                                icon={<XCircle className="h-3 w-3" />}
                                label={t("unapproved")}
                            />
                        )}
                    </div>
                )}

                <div className="my-6 h-px bg-border/60" />

                {/* Actions */}
                <div className="space-y-1">
                    <ActionButton
                        onClick={() =>
                            onUpdate(photo.id, {
                                favourite: !photo.favourite,
                            })
                        }
                        loading={isActionLoading}
                        active={photo.favourite}
                        icon={
                            <Heart
                                className={cn("h-4 w-4", photo.favourite && "fill-current")}
                            />
                        }
                        label={photo.favourite ? t("unfavourite") : t("favourite")}
                    />

                    <ActionButton
                        onClick={() =>
                            onUpdate(photo.id, {
                                hidden: !photo.hidden,
                            })
                        }
                        loading={isActionLoading}
                        active={photo.hidden}
                        icon={
                            photo.hidden ? (
                                <Eye className="h-4 w-4" />
                            ) : (
                                <EyeOff className="h-4 w-4" />
                            )
                        }
                        label={photo.hidden ? t("show") : t("hide")}
                    />

                    <ActionButton
                        onClick={() =>
                            onUpdate(photo.id, {
                                approved: !photo.approved,
                            })
                        }
                        loading={isActionLoading}
                        active={!photo.approved}
                        icon={
                            photo.approved ? (
                                <XCircle className="h-4 w-4" />
                            ) : (
                                <CheckCircle className="h-4 w-4" />
                            )
                        }
                        label={photo.approved ? t("unapprove") : t("approve")}
                    />

                    <ActionButton
                        onClick={() => onDownload(photo)}
                        loading={isDownloadLoading}
                        icon={<Download className="h-4 w-4" />}
                        label={t("download")}
                    />

                    <ActionButton
                        onClick={() => onDelete(photo.id)}
                        loading={isActionLoading}
                        icon={<Trash2 className="h-4 w-4" />}
                        label={t("deletePermanently")}
                        danger
                    />
                </div>

                {/* Metadata */}
                <div className="mt-6 border-t border-border/60 pt-5">
                    <div className="space-y-1 text-[10px] text-muted-foreground">
                        {photo.width && photo.height && (
                            <p>
                                {photo.width} × {photo.height} px
                            </p>
                        )}

                        {photo.file_size != null && (
                            <p>{(photo.file_size / 1024).toFixed(0)} KB</p>
                        )}
                    </div>
                </div>
            </aside>
        </div>,
        document.body,
    );
}

/*
 * ============================================
 * STATUS BADGE
 * ============================================
 */
function StatusBadge({ icon, label }: { icon: ReactNode; label: string }) {
    return (
        <span className="inline-flex items-center gap-1.5 rounded-full bg-secondary px-2.5 py-1 text-[10px] font-medium text-muted-foreground">
      {icon}

            {label}
    </span>
    );
}

/*
 * ============================================
 * PHOTO ACTION
 * ============================================
 */
function ActionButton({
                          onClick,
                          loading,
                          icon,
                          label,
                          danger,
                          active,
                      }: {
    onClick: () => void;
    loading?: boolean;
    icon: ReactNode;
    label: string;
    danger?: boolean;
    active?: boolean;
}) {
    return (
        <button
            type="button"
            onClick={onClick}
            disabled={loading}
            className={cn(
                "flex w-full items-center gap-3 rounded-xl px-3.5 py-3 text-sm font-medium transition-colors disabled:opacity-50",
                danger
                    ? "text-destructive hover:bg-destructive/[0.07]"
                    : active
                        ? "bg-secondary text-foreground"
                        : "text-foreground hover:bg-secondary",
            )}
        >
      <span className="flex h-7 w-7 shrink-0 items-center justify-center">
        {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : icon}
      </span>

            {label}
        </button>
    );
}

/*
 * ============================================
 * SHARE GALLERY
 * ============================================
 */
function ShareGalleryModal({
                               shareUrl,
                               setShareUrl,
                               onClose,
                               galleryTokens,
                               loadingTokens,
                               galleryTokensError,
                               showCreateForm,
                               setShowCreateForm,
                               galleryLabel,
                               setGalleryLabel,
                               photoFilter,
                               setPhotoFilter,
                               showMessages,
                               setShowMessages,
                               expiresInDays,
                               setExpiresInDays,
                               shareLoading,
                               copied,
                               copying,
                               copyingTokenId,
                               copiedTokenId,
                               deletingTokenId,
                               onCopy,
                               onCopyToken,
                               onRetryTokens,
                               onCreate,
                               onDeleteToken,
                           }: {
    shareUrl: string | null;
    setShareUrl: (value: string | null) => void;
    onClose: () => void;
    galleryTokens: GalleryToken[];
    loadingTokens: boolean;
    galleryTokensError: boolean;
    showCreateForm: boolean;
    setShowCreateForm: (value: boolean) => void;
    galleryLabel: string;
    setGalleryLabel: (value: string) => void;
    photoFilter: PhotoFilter;
    setPhotoFilter: (value: PhotoFilter) => void;
    showMessages: boolean;
    setShowMessages: (value: boolean) => void;
    expiresInDays: string;
    setExpiresInDays: (value: string) => void;
    shareLoading: boolean;
    copied: boolean;
    copying: boolean;
    copyingTokenId: string | null;
    copiedTokenId: string | null;
    deletingTokenId: string | null;
    onCopy: () => void;
    onCopyToken: (token: GalleryToken) => void;
    onRetryTokens: () => void;
    onCreate: () => void;
    onDeleteToken: (id: string) => void;
}) {
    const t = useTranslations("dashboard.photos");

    useEffect(() => {
        const previousOverflow = document.body.style.overflow;

        document.body.style.overflow = "hidden";

        const handleKeyDown = (event: KeyboardEvent) => {
            if (event.key === "Escape" && !shareLoading && !deletingTokenId) {
                onClose();
            }
        };

        window.addEventListener("keydown", handleKeyDown);

        return () => {
            document.body.style.overflow = previousOverflow;

            window.removeEventListener("keydown", handleKeyDown);
        };
    }, [onClose, shareLoading, deletingTokenId]);

    return (
        <div
            className="fixed inset-0 z-50 flex items-end justify-center bg-black/45 backdrop-blur-md sm:items-center sm:p-6"
            onClick={() => {
                if (!shareLoading && !deletingTokenId) {
                    onClose();
                }
            }}
        >
            <div
                role="dialog"
                aria-modal="true"
                className="w-full max-w-md overflow-hidden rounded-t-[2rem] border border-border/70 bg-card shadow-2xl sm:rounded-[2rem]"
                onClick={(event) => event.stopPropagation()}
            >
                {/* Header */}
                <div className="flex items-start justify-between border-b border-border/60 px-6 py-6">
                    <div className="pr-6">
                        <h2 className="font-serif text-3xl font-light tracking-tight text-foreground">
                            {t("shareGallery")}
                        </h2>

                        <p className="mt-2 max-w-xs text-xs leading-5 text-muted-foreground">
                            {t("shareGalleryDescription")}
                        </p>
                    </div>

                    <button
                        type="button"
                        onClick={onClose}
                        disabled={shareLoading || deletingTokenId !== null}
                        aria-label="Close"
                        className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-border/70 text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground disabled:cursor-not-allowed disabled:opacity-50"
                    >
                        <X className="h-4 w-4" />
                    </button>
                </div>

                <div className="max-h-[72vh] overflow-y-auto p-6">
                    {!shareUrl ? (
                        <>
                            {!showCreateForm ? (
                                <div className="space-y-5">
                                    {/* Existing links */}
                                    {loadingTokens ? (
                                        <div className="flex justify-center py-12">
                                            <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
                                        </div>
                                    ) : galleryTokensError ? (
                                        <div className="rounded-2xl border border-destructive/15 bg-destructive/[0.05] px-5 py-7 text-center">
                                            <p className="text-sm font-medium text-foreground">
                                                {t("galleryLinksLoadFailed")}
                                            </p>

                                            <button
                                                type="button"
                                                onClick={onRetryTokens}
                                                className="mt-4 inline-flex items-center justify-center rounded-full border border-border/70 bg-card px-4 py-2 text-xs font-medium text-foreground transition-colors hover:bg-secondary"
                                            >
                                                {t("retry")}
                                            </button>
                                        </div>
                                    ) : galleryTokens.length === 0 ? (
                                        <div className="py-8 text-center">
                                            <div className="mx-auto mb-4 flex h-11 w-11 items-center justify-center rounded-xl bg-secondary">
                                                <LinkIcon
                                                    className="h-4 w-4 text-muted-foreground"
                                                    strokeWidth={1.5}
                                                />
                                            </div>

                                            <p className="text-sm text-muted-foreground">
                                                {t("noGalleryLinks")}
                                            </p>
                                        </div>
                                    ) : (
                                        <div className="space-y-2">
                                            {galleryTokens.map((token) => (
                                                <div
                                                    key={token.id}
                                                    className="flex items-center justify-between gap-3 rounded-2xl border border-border/60 bg-background p-3.5"
                                                >
                                                    <div className="min-w-0">
                                                        <p className="truncate text-sm font-medium text-foreground">
                                                            {token.label ?? "Wedding Gallery"}
                                                        </p>

                                                        <p className="mt-1 truncate text-[10px] text-muted-foreground">
                                                            {token.expires_at
                                                                ? t("expires", {
                                                                    date: formatDate(token.expires_at),
                                                                })
                                                                : t("neverExpires")}

                                                            {token.photo_filter === "favourites" &&
                                                                ` · ${t("favouritesOnly")}`}
                                                        </p>
                                                    </div>

                                                    <div className="flex shrink-0 gap-1">
                                                        <button
                                                            type="button"
                                                            onClick={() => onCopyToken(token)}
                                                            disabled={
                                                                copying ||
                                                                copyingTokenId !== null ||
                                                                deletingTokenId !== null
                                                            }
                                                            aria-label={t("copyLink")}
                                                            className="flex h-8 w-8 items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground disabled:cursor-not-allowed disabled:opacity-50"
                                                        >
                                                            {copyingTokenId === token.id ? (
                                                                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                                                            ) : copiedTokenId === token.id ? (
                                                                <Check className="h-3.5 w-3.5" />
                                                            ) : (
                                                                <Copy className="h-3.5 w-3.5" />
                                                            )}
                                                        </button>

                                                        <button
                                                            type="button"
                                                            onClick={() => onDeleteToken(token.id)}
                                                            disabled={
                                                                deletingTokenId !== null ||
                                                                copying ||
                                                                copyingTokenId !== null
                                                            }
                                                            aria-label={t(
                                                                "confirmations.deleteGalleryLink.confirm",
                                                            )}
                                                            className="flex h-8 w-8 items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-destructive/[0.08] hover:text-destructive disabled:cursor-not-allowed disabled:opacity-50"
                                                        >
                                                            {deletingTokenId === token.id ? (
                                                                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                                                            ) : (
                                                                <Trash2 className="h-3.5 w-3.5" />
                                                            )}
                                                        </button>
                                                    </div>
                                                </div>
                                            ))}
                                        </div>
                                    )}

                                    <button
                                        type="button"
                                        onClick={() => setShowCreateForm(true)}
                                        className="btn-primary w-full justify-center"
                                    >
                                        <LinkIcon className="h-4 w-4" />

                                        {t("createNewGalleryLink")}
                                    </button>
                                </div>
                            ) : (
                                /*
                                 * CREATE LINK
                                 */
                                <div className="space-y-5">
                                    {/* Name */}
                                    <div>
                                        <label htmlFor="gallery-label" className="label-wedding">
                                            {t("linkName")}
                                        </label>

                                        <input
                                            id="gallery-label"
                                            type="text"
                                            value={galleryLabel}
                                            onChange={(event) => setGalleryLabel(event.target.value)}
                                            placeholder={t("linkNamePlaceholder")}
                                            className="input-wedding"
                                            maxLength={60}
                                        />
                                    </div>

                                    {/* Photos */}
                                    <div>
                                        <label className="label-wedding">{t("whichPhotos")}</label>

                                        <div className="grid grid-cols-2 gap-2">
                                            <button
                                                type="button"
                                                onClick={() => setPhotoFilter("all")}
                                                className={cn(
                                                    "flex items-center justify-center gap-2 rounded-xl border px-4 py-3 text-xs font-medium transition",
                                                    photoFilter === "all"
                                                        ? "border-foreground bg-foreground text-background"
                                                        : "border-border/70 bg-background text-muted-foreground hover:text-foreground",
                                                )}
                                            >
                                                <Images className="h-4 w-4" />

                                                {t("allPhotos")}
                                            </button>

                                            <button
                                                type="button"
                                                onClick={() => setPhotoFilter("favourites")}
                                                className={cn(
                                                    "flex items-center justify-center gap-2 rounded-xl border px-4 py-3 text-xs font-medium transition",
                                                    photoFilter === "favourites"
                                                        ? "border-foreground bg-foreground text-background"
                                                        : "border-border/70 bg-background text-muted-foreground hover:text-foreground",
                                                )}
                                            >
                                                <Heart className="h-4 w-4" />

                                                {t("onlyFavourites")}
                                            </button>
                                        </div>

                                        <p className="mt-2 text-[10px] leading-4 text-muted-foreground">
                                            {t("filterNote")}
                                        </p>
                                    </div>

                                    {/* Messages */}
                                    <label className="flex cursor-pointer items-start justify-between gap-4 rounded-2xl border border-border/60 bg-secondary/30 p-4">
                                        <div>
                                            <p className="text-sm font-medium text-foreground">
                                                {t("showMessagesTitle")}
                                            </p>

                                            <p className="mt-1 text-xs leading-5 text-muted-foreground">
                                                {t("showMessagesDescription")}
                                            </p>
                                        </div>

                                        <input
                                            type="checkbox"
                                            checked={showMessages}
                                            onChange={(event) =>
                                                setShowMessages(event.target.checked)
                                            }
                                            className="mt-1 h-4 w-4 shrink-0 accent-[hsl(var(--primary))]"
                                        />
                                    </label>

                                    {/* Expiration */}
                                    <div>
                                        <label
                                            htmlFor="gallery-expiration"
                                            className="label-wedding"
                                        >
                                            {t("linkExpiresAfter")}
                                        </label>

                                        <select
                                            id="gallery-expiration"
                                            value={expiresInDays}
                                            onChange={(event) => setExpiresInDays(event.target.value)}
                                            className="input-wedding"
                                        >
                                            <option value="">{t("never")}</option>

                                            <option value="7">{t("days7")}</option>

                                            <option value="30">{t("days30")}</option>

                                            <option value="90">{t("days90")}</option>

                                            <option value="365">{t("year1")}</option>
                                        </select>
                                    </div>

                                    <button
                                        type="button"
                                        onClick={onCreate}
                                        disabled={shareLoading}
                                        className="btn-primary w-full justify-center"
                                    >
                                        {shareLoading ? (
                                            <>
                                                <Loader2 className="h-4 w-4 animate-spin" />

                                                {t("creatingLink")}
                                            </>
                                        ) : (
                                            <>
                                                <LinkIcon className="h-4 w-4" />

                                                {t("createLink")}
                                            </>
                                        )}
                                    </button>

                                    <button
                                        type="button"
                                        onClick={() => setShowCreateForm(false)}
                                        className="w-full text-center text-xs font-medium text-muted-foreground transition-colors hover:text-foreground"
                                    >
                                        {t("backToGalleryList")}
                                    </button>
                                </div>
                            )}
                        </>
                    ) : (
                        /*
                         * LINK READY
                         */
                        <div className="space-y-5">
                            <div className="rounded-2xl border border-border/60 bg-secondary/30 p-4">
                                <p className="text-[10px] font-medium uppercase tracking-[0.16em] text-muted-foreground">
                                    {t("galleryLink")}
                                </p>

                                <p className="mt-2 break-all font-mono text-xs leading-5 text-foreground">
                                    {shareUrl}
                                </p>
                            </div>

                            <div className="flex gap-2">
                                <button
                                    type="button"
                                    onClick={onCopy}
                                    disabled={copying}
                                    className={cn(
                                        "btn-primary flex-1 justify-center disabled:cursor-not-allowed disabled:opacity-60",
                                        copied && "bg-foreground text-background hover:opacity-90",
                                    )}
                                >
                                    {copying ? (
                                        <>
                                            <Loader2 className="h-4 w-4 animate-spin" />

                                            {t("copyingLink")}
                                        </>
                                    ) : copied ? (
                                        <>
                                            <Check className="h-4 w-4" />

                                            {t("linkCopied")}
                                        </>
                                    ) : (
                                        <>
                                            <Copy className="h-4 w-4" />

                                            {t("copyLink")}
                                        </>
                                    )}
                                </button>

                                <a
                                    href={shareUrl}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    aria-label="Open gallery"
                                    className="btn-secondary px-4"
                                >
                                    <ExternalLink className="h-4 w-4" />
                                </a>
                            </div>

                            <button
                                type="button"
                                onClick={() => {
                                    setShareUrl(null);

                                    setShowCreateForm(false);
                                }}
                                className="w-full text-center text-xs font-medium text-muted-foreground transition-colors hover:text-foreground"
                            >
                                {t("backToGalleryLinks")}
                            </button>
                        </div>
                    )}
                </div>
            </div>
        </div>
    );
}
