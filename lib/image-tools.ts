"use client";

/*
 * The photo libraries are only needed once a guest picks a photo, so they
 * load on demand (and are warmed while the browser is idle) instead of
 * weighing down the first paint of the upload page.
 */
import type imageCompressionType from "browser-image-compression";
import type loadImageType from "blueimp-load-image";

type ImageTools = {
    imageCompression: typeof imageCompressionType;
    loadImage: typeof loadImageType;
};

let pending: Promise<ImageTools> | undefined;

export function loadImageTools(): Promise<ImageTools> {
    const tools = pending ?? Promise.all([import("browser-image-compression"), import("blueimp-load-image")])
        .then(([compression, loader]): ImageTools => ({
            imageCompression: compression.default,
            // UMD module: bundlers expose it as the default export.
            loadImage: ((loader as { default?: unknown }).default ?? loader) as ImageTools["loadImage"],
        }))
        .catch((error: unknown) => {
            pending = undefined; // let the next attempt retry a failed chunk load
            throw error;
        });
    pending = tools;
    return tools;
}

/** Starts the download when the browser is idle; safe to call repeatedly. */
export function preloadImageTools() {
    const start = () => void loadImageTools().catch(() => {});
    if (typeof window === "undefined") return () => {};
    if ("requestIdleCallback" in window) {
        const id = window.requestIdleCallback(start, { timeout: 4000 });
        return () => window.cancelIdleCallback(id);
    }
    const id = setTimeout(start, 1500);
    return () => clearTimeout(id);
}
