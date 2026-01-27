import { getPageImages } from "../utils/pdfImageUtils.js";

/**
 * Extract diagram images for a given page.
 * No interpretation. No OCR. No AI.
 */
export async function extractDiagramsForPage(pdfBuffer, pageNumber) {
  const images = await getPageImages(pdfBuffer, pageNumber);

  // Heuristic: diagrams are large non-text images
  return images
    .filter(img => img.width > 200 && img.height > 200)
    .map((img, i) => ({
      type: "diagram",
      page: pageNumber,
      index: i,
      width: img.width,
      height: img.height,
      buffer: img.buffer,
    }));
}
