import sharp from "sharp";
import { Worker } from "node:worker_threads";

const maxPixels = 26_000_000;
const decodeTimeoutMs = 12_000;
const maxDecoders = 2;
const maxWaiting = 12;
const maxWaitMs = 15_000;
let activeDecoders = 0;
const waiting: (() => void)[] = [];

const heicBrands = new Set(["heic", "heix", "hevc", "hevx", "heim", "heis", "hevm", "hevs", "mif1", "msf1"]);

export function isHeicBuffer(buffer: Buffer) {
    return buffer.length >= 12 && buffer.toString("ascii", 4, 8) === "ftyp" &&
        heicBrands.has(buffer.toString("ascii", 8, 12).toLowerCase());
}

function isRasterBuffer(buffer: Buffer) {
    return (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) ||
        buffer.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])) ||
        (buffer.toString("ascii", 0, 4) === "RIFF" && buffer.toString("ascii", 8, 12) === "WEBP");
}

const heicWorker = `
const { parentPort, workerData } = require("node:worker_threads");
(async () => {
    const decode = require(workerData.modulePath);
    const images = await decode.all({ buffer: Buffer.from(workerData.input) });
    try {
        if (images.length !== 1) throw new Error("Multiple HEIF images");
        const { width, height } = images[0];
        if (!Number.isInteger(width) || !Number.isInteger(height) || width <= 0 || height <= 0 ||
            width * height > workerData.maxPixels) throw new Error("Invalid HEIF dimensions");
        const { data } = await images[0].decode();
        parentPort.postMessage({ width, height, pixels: data.buffer }, [data.buffer]);
    } finally {
        images.dispose();
    }
})().catch(() => parentPort.postMessage(null));
`;

async function decodeHeic(buffer: Buffer) {
    const worker = new Worker(heicWorker, {
        eval: true,
        workerData: { input: buffer, maxPixels, modulePath: require.resolve("heic-decode") },
        resourceLimits: { maxOldGenerationSizeMb: 128 },
    });

    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
        return await new Promise<{ width: number; height: number; pixels: ArrayBuffer }>((resolve, reject) => {
            timer = setTimeout(() => reject(new Error("HEIF decoding timed out")), decodeTimeoutMs);
            worker.once("message", (result) => result
                ? resolve(result)
                : reject(new Error("Unable to decode HEIF image")));
            worker.once("error", reject);
            worker.once("exit", () => reject(new Error("HEIF decoder stopped")));
        });
    } finally {
        clearTimeout(timer);
        await worker.terminate();
    }
}

export class ImageProcessingBusy extends Error {}

/*
 * Only a few photos are decoded at once, because each needs a lot of memory.
 * Others wait briefly for their turn: a photo takes about a second, so
 * several guests uploading together all get through instead of seeing an error.
 */
async function takeDecoder() {
    if (activeDecoders < maxDecoders) {
        activeDecoders++;
        return;
    }
    if (waiting.length >= maxWaiting) throw new ImageProcessingBusy("Image processing is busy");
    await new Promise<void>((resolve, reject) => {
        const turn = () => {
            clearTimeout(timer);
            resolve();
        };
        const timer = setTimeout(() => {
            waiting.splice(waiting.indexOf(turn), 1);
            reject(new ImageProcessingBusy("Image processing is busy"));
        }, maxWaitMs);
        waiting.push(turn);
    });
}

function releaseDecoder() {
    const next = waiting.shift();
    // Hand the slot straight to the next photo, so nobody can jump the queue.
    if (next) next();
    else activeDecoders--;
}

export async function processImage(buffer: Buffer) {
    await takeDecoder();
    try {
        const isHeic = isHeicBuffer(buffer);
        if (!isHeic && !isRasterBuffer(buffer)) throw new Error("Unsupported image format");

        const decoded = isHeic ? await decodeHeic(buffer) : null;
        const image = decoded
            ? sharp(Buffer.from(decoded.pixels), { raw: { width: decoded.width, height: decoded.height, channels: 4 }, limitInputPixels: maxPixels })
            : sharp(buffer, { limitInputPixels: maxPixels, pages: 1 }).autoOrient();
        const { width, height, pages } = await image.metadata();
        if (!width || !height || width * height > maxPixels || (pages ?? 1) > 1) {
            throw new Error("Invalid image dimensions or frame count");
        }

        const original = await image.clone().resize({
            width: 1920, height: 1920, fit: "inside", withoutEnlargement: true,
        }).webp({ quality: 85 }).timeout({ seconds: 12 }).toBuffer({ resolveWithObject: true });
        const thumbnailBuffer = await image.clone()
            .resize({ width: 300, height: 300, fit: "cover", position: "attention" })
            .webp({ quality: 55 }).timeout({ seconds: 12 }).toBuffer();

        return { optimizedBuffer: original.data, thumbnailBuffer, width: original.info.width, height: original.info.height };
    } finally {
        releaseDecoder();
    }
}
