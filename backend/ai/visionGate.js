/**
 * Hard gate for using vision on assessment import.
 * Vision is expensive and must be justified.
 */

export function needsVision(question, pageMeta = {}) {
    // Rule A: language implies a diagram
    if (/\b(graph|diagram|sketch|shown|figure)\b/i.test(question.prompt)) {
        return true;
    }

    // Rule B: PDF page contains images
    if (pageMeta.hasImages === true) {
        return true;
    }

    // Rule C: scanned / low-text page
    if (pageMeta.isScanned === true) {
        return true;
    }

    return false;
}
