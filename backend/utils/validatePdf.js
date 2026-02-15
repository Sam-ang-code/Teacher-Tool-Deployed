/**
 * Validate that a file buffer is actually a PDF by checking magic bytes.
 * PDF files always start with "%PDF" (hex: 25 50 44 46).
 *
 * @param {Buffer} buf - File buffer to validate
 * @returns {boolean} true if valid PDF
 */
export function isPdf(buf) {
    if (!buf || buf.length < 4) return false;
    // %PDF magic bytes
    return buf[0] === 0x25 && buf[1] === 0x50 && buf[2] === 0x44 && buf[3] === 0x46;
}

/**
 * Validate uploaded file is a real PDF (MIME + magic bytes).
 * Throws if invalid.
 *
 * @param {Buffer} buf - File buffer
 * @param {string} [mimetype] - Optional MIME type from multer
 * @throws {Error} if file is not a valid PDF
 */
export function assertPdf(buf, mimetype) {
    if (mimetype && mimetype !== "application/pdf") {
        throw new Error("File must be a PDF (invalid MIME type)");
    }
    if (!isPdf(buf)) {
        throw new Error("File must be a PDF (invalid file header)");
    }
}
