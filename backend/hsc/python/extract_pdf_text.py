#!/usr/bin/env python3
"""
Deterministic PDF text extractor for HSC-style exam/marking guide PDFs.

Goals:
- Extract text per page with PyMuPDF (fitz)
- Normalize common PDF-extraction noise (headers/footers, page numbers, hyphenation)
- Multi-pass deterministic extraction:
    1) get_text("text")
    2) if suspicious, fallback to get_text("blocks") sorted by layout
- Detect low-quality pages and optionally OCR them (fallback)
- Output JSON that downstream parsers can consume deterministically

This script is intentionally NON-AI.
OCR uses Tesseract (if installed) and is optional.
"""
from __future__ import annotations

import argparse
import json
import re
from pathlib import Path
from typing import List, Dict, Any, Optional, Tuple

import fitz  # PyMuPDF

# -----------------------
# Heuristics / thresholds
# -----------------------

# If below this -> likely scanned / bad extraction
MIN_CHARS_PER_PAGE = 150

# alpha ratio too low -> extraction garbage
MIN_ALPHA_RATIO = 0.20

# too many U+FFFD -> extraction damage
MAX_REPLACEMENT_RATIO = 0.02

# NEW: lots of CID artifacts implies broken font mapping
MAX_CID_HITS = 10
CID_RE = re.compile(r"\(cid:\d+\)", re.IGNORECASE)

# NEW: if too many lines are 1-2 chars (layout debris), treat as bad
MAX_TINY_LINE_RATIO = 0.35

# NEW: if page has many chars but very low alpha ratio, still OCR
LOW_ALPHA_HIGH_CHAR_TRIGGER = 0.12
LOW_ALPHA_HIGH_CHAR_MIN_CHARS = 700

PAGE_NUMBER_RE = re.compile(r"^\s*[-–—]?\s*\d+\s*[-–—]?\s*$")
PAGE_OF_RE = re.compile(r"\bPage\s+\d+\s+of\s+\d+\b", re.IGNORECASE)
FOOTER_NOISE_RE = re.compile(r"(©\s*\d{4}|NSW\s+Education\s+Standards\s+Authority|NESA)", re.IGNORECASE)


def normalize_text(text: str) -> str:
    """Light normalization that preserves content but reduces common noise."""
    if not text:
        return ""
    # Standardize dashes
    text = text.replace("\u2013", "-").replace("\u2014", "-")

    # Fix hyphenation across line breaks: "exam-\nination" -> "examination"
    text = re.sub(r"(\w)-\n(\w)", r"\1\2", text)

    # Convert CRLF to LF
    text = text.replace("\r\n", "\n").replace("\r", "\n")

    # Collapse multiple spaces (but keep newlines for downstream line logic)
    text = re.sub(r"[ \t]+", " ", text)

    # Strip trailing spaces per line
    text = "\n".join(line.rstrip() for line in text.split("\n"))

    return text.strip()


def split_lines(text: str) -> List[str]:
    return [ln.strip() for ln in text.split("\n") if ln.strip()]


def page_quality_metrics(text: str) -> Dict[str, float]:
    if not text:
        return {
            "chars": 0,
            "alpha_ratio": 0.0,
            "replacement_ratio": 0.0,
            "cid_hits": 0,
            "tiny_line_ratio": 0.0,
        }

    chars = len(text)
    alpha = sum(ch.isalpha() for ch in text)
    rep = text.count("\ufffd")

    lines = split_lines(text)
    tiny = sum(1 for ln in lines if len(ln) <= 2)
    tiny_ratio = tiny / max(len(lines), 1)

    cid_hits = len(CID_RE.findall(text))

    return {
        "chars": chars,
        "alpha_ratio": alpha / max(chars, 1),
        "replacement_ratio": rep / max(chars, 1),
        "cid_hits": cid_hits,
        "tiny_line_ratio": tiny_ratio,
    }


def should_ocr_page(metrics: Dict[str, float]) -> bool:
    # classic low text
    if metrics["chars"] < MIN_CHARS_PER_PAGE:
        return True

    # obvious garbage
    if metrics["replacement_ratio"] > MAX_REPLACEMENT_RATIO:
        return True

    # CID/font mapping artifacts
    if metrics.get("cid_hits", 0) > MAX_CID_HITS:
        return True

    # many tiny “debris” lines
    if metrics.get("tiny_line_ratio", 0.0) > MAX_TINY_LINE_RATIO and metrics["chars"] < 2000:
        return True

    # low alpha even though chars are high => often extracted coordinates/junk
    if metrics["alpha_ratio"] < LOW_ALPHA_HIGH_CHAR_TRIGGER and metrics["chars"] >= LOW_ALPHA_HIGH_CHAR_MIN_CHARS:
        return True

    # low alpha and not too long => likely broken
    if metrics["alpha_ratio"] < MIN_ALPHA_RATIO and metrics["chars"] < 1000:
        return True

    return False


def extract_text_pymupdf_text(doc: fitz.Document, page_index: int) -> str:
    page = doc.load_page(page_index)
    raw = page.get_text("text")
    return normalize_text(raw)


def extract_text_pymupdf_blocks(doc: fitz.Document, page_index: int) -> str:
    """
    Deterministic block-based reading order:
    - get_text("blocks") returns tuples: (x0, y0, x1, y1, "text", block_no, block_type)
    - We sort by (y0, x0) and join.
    This often fixes scrambled reading order without OCR.
    """
    page = doc.load_page(page_index)
    blocks = page.get_text("blocks") or []
    # keep only text blocks with non-empty text
    cleaned = []
    for b in blocks:
        if len(b) < 5:
            continue
        x0, y0, x1, y1, txt = b[0], b[1], b[2], b[3], b[4]
        txt = normalize_text(str(txt or ""))
        if not txt:
            continue
        cleaned.append((float(y0), float(x0), txt))

    cleaned.sort(key=lambda t: (t[0], t[1]))
    joined = "\n".join(t[2] for t in cleaned).strip()
    return normalize_text(joined)


def choose_best_extraction(text_a: str, text_b: str) -> str:
    """
    Deterministic chooser:
    - prefer the version with fewer CID hits
    - then prefer higher alpha_ratio
    - then prefer longer chars
    """
    ma = page_quality_metrics(text_a)
    mb = page_quality_metrics(text_b)

    # fewer CID hits wins
    if ma["cid_hits"] != mb["cid_hits"]:
        return text_a if ma["cid_hits"] < mb["cid_hits"] else text_b

    # higher alpha ratio wins
    if ma["alpha_ratio"] != mb["alpha_ratio"]:
        return text_a if ma["alpha_ratio"] > mb["alpha_ratio"] else text_b

    # longer wins
    if ma["chars"] != mb["chars"]:
        return text_a if ma["chars"] > mb["chars"] else text_b

    return text_a


def extract_text_pymupdf(doc: fitz.Document, page_index: int) -> str:
    """
    Multi-pass deterministic extraction:
    - Try get_text("text")
    - If suspicious, compute blocks version and choose best
    """
    t1 = extract_text_pymupdf_text(doc, page_index)
    m1 = page_quality_metrics(t1)

    # If looks suspicious, try blocks extraction
    suspicious = (
        m1["cid_hits"] > 0
        or m1["alpha_ratio"] < 0.18
        or m1["tiny_line_ratio"] > 0.30
    )

    if not suspicious:
        return t1

    t2 = extract_text_pymupdf_blocks(doc, page_index)
    return choose_best_extraction(t1, t2)


def _try_import_tesseract():
    try:
        import pytesseract  # type: ignore
        return pytesseract
    except Exception:
        return None


def ocr_page_with_tesseract(doc: fitz.Document, page_index: int, dpi: int = 300) -> str:
    """
    Rasterize a PDF page with PyMuPDF, then OCR with pytesseract.
    Requires:
      - pytesseract python package
      - tesseract binary installed and available on PATH
    """
    pytesseract = _try_import_tesseract()
    if pytesseract is None:
        raise RuntimeError("pytesseract not installed. Install with: pip install pytesseract")

    page = doc.load_page(page_index)
    zoom = dpi / 72.0
    mat = fitz.Matrix(zoom, zoom)
    pix = page.get_pixmap(matrix=mat, alpha=False)
    img_bytes = pix.tobytes("png")

    from PIL import Image
    import io
    image = Image.open(io.BytesIO(img_bytes))

    # Deterministic OCR config: treat as a block of text
    config = "--psm 6"
    text = pytesseract.image_to_string(image, lang="eng", config=config)
    return normalize_text(text)


def detect_repeated_headers_footers(pages_lines: List[List[str]]) -> Tuple[set, set]:
    """
    Detect repeated first/last lines across many pages to strip them deterministically.
    Returns (header_lines, footer_lines) sets.

    Note: conservative: only strips if looks like boilerplate.
    """
    if not pages_lines:
        return set(), set()

    header_counts: Dict[str, int] = {}
    footer_counts: Dict[str, int] = {}

    for lines in pages_lines:
        if not lines:
            continue
        head = lines[0]
        tail = lines[-1]
        header_counts[head] = header_counts.get(head, 0) + 1
        footer_counts[tail] = footer_counts.get(tail, 0) + 1

    n_pages = max(len(pages_lines), 1)

    def looks_boilerplate(s: str) -> bool:
        if FOOTER_NOISE_RE.search(s): return True
        if PAGE_OF_RE.search(s): return True
        if PAGE_NUMBER_RE.match(s): return True
        if len(s) <= 40: return True
        return False

    header_lines = {h for h, c in header_counts.items() if c / n_pages >= 0.30 and looks_boilerplate(h)}
    footer_lines = {f for f, c in footer_counts.items() if c / n_pages >= 0.30 and looks_boilerplate(f)}

    return header_lines, footer_lines


def strip_headers_footers(lines: List[str], header_lines: set, footer_lines: set) -> List[str]:
    if not lines:
        return lines

    out = [ln for ln in lines if not PAGE_OF_RE.search(ln)]
    out = [ln for ln in out if not FOOTER_NOISE_RE.search(ln)]

    # only exact-match strip for detected repeated
    if out and out[0] in header_lines:
        out = out[1:]
    if out and out[-1] in footer_lines:
        out = out[:-1]

    # remove standalone page numbers like "- 4 -"
    out = [ln for ln in out if not PAGE_NUMBER_RE.match(ln)]
    return out


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--pdf", required=True, help="Path to PDF")
    ap.add_argument("--out", required=True, help="Output JSON path")
    ap.add_argument("--ocr", default="off", help="OCR mode: off | auto | pages:0,3,4 (0-indexed)")
    ap.add_argument("--dpi", type=int, default=300, help="OCR render DPI (default 300)")
    args = ap.parse_args()

    pdf_path = Path(args.pdf)
    out_path = Path(args.out)

    doc = fitz.open(pdf_path)

    # Pass 1: extraction (with blocks fallback)
    pages_text: List[str] = []
    pages_lines: List[List[str]] = []
    pages_metrics: List[Dict[str, float]] = []

    for i in range(doc.page_count):
        txt = extract_text_pymupdf(doc, i)
        lines = split_lines(txt)
        pages_text.append(txt)
        pages_lines.append(lines)
        pages_metrics.append(page_quality_metrics(txt))

    header_lines, footer_lines = detect_repeated_headers_footers(pages_lines)

    # OCR mode parse
    ocr_mode = args.ocr.strip().lower()
    explicit_pages: Optional[set[int]] = None
    if ocr_mode.startswith("pages:"):
        explicit_pages = set()
        for part in ocr_mode.split(":", 1)[1].split(","):
            part = part.strip()
            if part:
                explicit_pages.add(int(part))

    final_pages: List[Dict[str, Any]] = []
    used_ocr_pages: List[int] = []

    for i in range(doc.page_count):
        # strip headers/footers
        lines = strip_headers_footers(pages_lines[i], header_lines, footer_lines)
        txt = "\n".join(lines).strip()

        # OCR decision based on stripped text metrics
        do_ocr = False
        if explicit_pages is not None:
            do_ocr = i in explicit_pages
        elif ocr_mode == "auto":
            do_ocr = should_ocr_page(page_quality_metrics(txt))
        else:
            do_ocr = False

        ocr_error: Optional[str] = None

        if do_ocr:
            try:
                ocr_text = ocr_page_with_tesseract(doc, i, dpi=args.dpi)
                used_ocr_pages.append(i)
                txt = ocr_text
                lines = split_lines(txt)
            except Exception as e:
                # Deterministic: keep non-OCR text, but record failure
                ocr_error = f"{type(e).__name__}: {e}"

        final_pages.append({
            "pageIndex": i,
            "text": txt,
            "lines": lines,
            "metrics": page_quality_metrics(txt),
            "ocrUsed": i in used_ocr_pages,
            "ocrError": ocr_error,
        })

    out = {
        "sourcePdf": str(pdf_path),
        "pageCount": doc.page_count,
        "ocrMode": args.ocr,
        "ocrPagesUsed": used_ocr_pages,
        "detectedHeaderLines": sorted(list(header_lines))[:10],
        "detectedFooterLines": sorted(list(footer_lines))[:10],
        "pages": final_pages,
        "fullText": "\n\n".join(p["text"] for p in final_pages if p["text"]).strip(),
    }

    out_path.parent.mkdir(parents=True, exist_ok=True)
    out_path.write_text(json.dumps(out, ensure_ascii=False, indent=2), encoding="utf-8")


if __name__ == "__main__":
    main()
