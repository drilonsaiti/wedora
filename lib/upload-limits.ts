export const MAX_UPLOAD_BYTES = 4 * 1024 * 1024;

export function getUploadByteLimit() {
    const configured = Number(process.env.MAX_FILE_SIZE_MB);
    return configured > 0 ? Math.min(MAX_UPLOAD_BYTES, Math.floor(configured * 1024 * 1024)) : MAX_UPLOAD_BYTES;
}
