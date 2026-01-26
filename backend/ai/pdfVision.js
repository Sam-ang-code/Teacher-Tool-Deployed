// backend/ai/pdfVision.js
// Robust Parallel Smart Batching for PDF Assessment Import
import OpenAI from "openai";
import { pdf } from "pdf-to-img";


const MG_SCAN_BATCH_SIZE = 3; // Marking guide pages to scan at once
const MG_EXTRACT_CONCURRENCY = 2; // Marking extraction is heavier; keep lower
const MG_CONTEXT_PAGES = 2; // Include next page to catch overflow



// Lazy-initialized OpenAI client
let client = null;
function getClient() {
    if (!client) {
        client = new OpenAI({ apiKey: process.env.OPENAI_API_KEY });
    }
    return client;
}

export const MAX_FILE_SIZE = 25 * 1024 * 1024;
const SCAN_BATCH_SIZE = 4; // Pages to scan at once for structure
const EXTRACTION_CONCURRENCY = 3; // Max simultaneous extraction requests

/**
 * Convert PDF buffer to base64 images
 * Uses scale 1.0 to minimize token usage
 */
async function pdfToImages(pdfBuffer, scale = 1.0) {
  const images = [];
  const document = await pdf(pdfBuffer, { scale });
  for await (const page of document) images.push(page.toString("base64"));
  return images;
}


/**
 * PASS 1: Extract "marking entries" from EACH marking guide page.
 * Output: Map(number -> { maxPoints, type, markingGuide })
 */
async function buildMarkingGuideMap(markingImages) {
    const results = await runWithConcurrency(
        markingImages.map((img, idx) => ({ image: img, pageNum: idx + 1 })),
        async ({ image, pageNum }) => {
            console.log(`[Marking Import] Processing marking page ${pageNum}/${markingImages.length}...`);
            return await extractMarkingFromPage(image, pageNum);
        },
        MG_EXTRACT_CONCURRENCY

    );

    const flat = results.flat();
    const map = new Map();

    for (const entry of flat) {
        const key = normalizeNumber(entry.number);
        if (!key) continue;

        // Keep the "best" one if duplicates appear (prefer the one with criteria text)
        if (!map.has(key)) {
            map.set(key, entry);
        } else {
            const prev = map.get(key);
            const prevScore =
                (prev?.markingGuide?.criteriaText ? 2 : 0) +
                (prev?.markingGuide?.sampleAnswer ? 1 : 0) +
                (Array.isArray(prev?.markingGuide?.alsoAccept) && prev.markingGuide.alsoAccept.length ? 1 : 0);

            const nextScore =
                (entry?.markingGuide?.criteriaText ? 2 : 0) +
                (entry?.markingGuide?.sampleAnswer ? 1 : 0) +
                (Array.isArray(entry?.markingGuide?.alsoAccept) && entry.markingGuide.alsoAccept.length ? 1 : 0);

            if (nextScore > prevScore) map.set(key, entry);
        }
    }

    return map;
}

/**
 * Marking page -> returns [{number, maxPoints, type, markingGuide}]
 */
async function extractMarkingFromPage(pageImage, pageNum) {
  const systemPrompt = `You are extracting MARKING GUIDE entries from page ${pageNum} of a marking guide PDF.

TASK:
- Identify any question numbers/subparts referenced on this page (e.g., "11", "11a", "14d").
- For each referenced question/subpart, extract:
  - maxPoints / marks (if stated)
  - marking criteria text (how marks are awarded)
  - sample answer / worked solution text (if present)
  - also-accept alternatives (if explicitly stated)

NUMBERING RULES:
- Output numbers like "11a" not "(a)" alone.
- Normalize "11(a)" -> "11a"
- If a page contains only general rubric for a whole section (e.g., "Your answer will be assessed on..."), output ONE entry:
  { number: "SECTION_GENERAL", ... } with that rubric in criteriaText.

Return ONLY JSON matching the schema.`;

  try {
    const response = await getClient().responses.create({
      model: "gpt-5",
      instructions: systemPrompt,
      input: [
        {
          role: "user",
          content: [
            { type: "input_text", text: `Extract marking entries from this marking guide page ${pageNum}. Return ONLY JSON.` },
            { type: "input_image", image_url: `data:image/png;base64,${pageImage}` },
          ],
        },
      ],
      max_output_tokens: 2500,
      text: {
        format: {
          type: "json_schema",
          name: "marking_entries",
          schema: {
            type: "object",
            additionalProperties: false,
            properties: {
              entries: {
                type: "array",
                items: {
                  type: "object",
                  additionalProperties: false,
                  properties: {
                    number: { type: "string" },
                    maxPoints: { type: ["number", "null"] },
                    type: { type: ["string", "null"], enum: ["mcq", "short", "extended", null] },
                    markingGuide: {
                      type: "object",
                      additionalProperties: false,
                      properties: {
                        criteriaText: { type: "string" },
                        sampleAnswer: { type: "string" },
                        alsoAccept: { type: "array", items: { type: "string" } }
                      },
                      required: ["criteriaText", "sampleAnswer", "alsoAccept"]
                    }
                  },
                  required: ["number", "maxPoints", "type", "markingGuide"]
                }
              }
            },
            required: ["entries"]
          }
        }
      }
    });

    const blocks = response.output?.flatMap((o) => o.content || []) || [];

    let raw = blocks.find((b) => b.type === "json")?.json;
    if (!raw) {
      raw = blocks
        .filter((b) => b.type === "output_text")
        .map((b) => b.text)
        .join("");
    }

    if (!raw) {
      console.error("[Marking Import] Output blocks:", JSON.stringify(blocks, null, 2));
      throw new Error("No JSON returned (no json or output_text blocks)");
    }

    const parsed = typeof raw === "string" ? JSON.parse(raw) : raw;
    const entries = Array.isArray(parsed.entries) ? parsed.entries : [];

    return entries.map((e) => ({
      number: String(e.number || "").trim(),
      maxPoints: Number.isFinite(Number(e.maxPoints)) ? Number(e.maxPoints) : undefined,
      type: ["mcq", "short", "extended"].includes(e.type) ? e.type : undefined,
      markingGuide: {
        criteriaText: e.markingGuide?.criteriaText || "",
        sampleAnswer: e.markingGuide?.sampleAnswer || "",
        alsoAccept: Array.isArray(e.markingGuide?.alsoAccept) ? e.markingGuide.alsoAccept : [],
      },
    }));
  } catch (err) {
    console.error(`[Marking Import] Failed to extract marking page ${pageNum}:`, err?.message || err);
    return [];
  }
}


function letterToChoiceIndex(letter) {
  const L = String(letter || "").trim().toUpperCase();
  if (L === "A") return 0;
  if (L === "B") return 1;
  if (L === "C") return 2;
  if (L === "D") return 3;
  return null;
}

// Extract a single MCQ answer letter from marking guide sampleAnswer text.
// Examples it handles: "B", "(B)", "Answer: B", "Option B", "B.", "B)"
function extractMcqAnswerLetter(text) {
  const s = String(text || "").trim();
  if (!s) return null;

  // If it's literally just a letter
  if (/^[ABCD]$/i.test(s)) return s.toUpperCase();

  // Common patterns
  const m =
    s.match(/\b(?:answer|ans)\s*[:\-]?\s*\(?([ABCD])\)?\b/i) ||
    s.match(/\boption\s*\(?([ABCD])\)?\b/i) ||
    s.match(/^\s*\(?\s*([ABCD])\s*\)?\s*[\.\):\-]?\s*$/i) ||
    s.match(/\b\(?([ABCD])\)?\b/i);

  return m ? m[1].toUpperCase() : null;
}


/**
 * Join paper questions with marking map.
 * - If marking exists for the question: attach it.
 * - If not: leave it blank (but do NOT overwrite paper-extracted fields).
 * - Optional: attach SECTION_GENERAL rubric to extended/short if question-specific missing.
 */
function attachMarkingToQuestions(questions, markingMap) {
  const sectionGeneral = markingMap.get("section_general");

  return (questions || []).map((q) => {
    const key = normalizeNumber(q.number);
    const m = markingMap.get(key);

    const merged = { ...q };

    // Ensure markingGuide exists
    merged.markingGuide = merged.markingGuide || {
      criteriaText: "",
      sampleAnswer: "",
      alsoAccept: [],
    };

    if (m) {
      if (Number.isFinite(m.maxPoints)) merged.maxPoints = m.maxPoints;
      if (m.type) merged.type = m.type;

      // Merge markingGuide text (prefer marking guide if it has content)
      if (m.markingGuide?.criteriaText) {
        merged.markingGuide.criteriaText =
          m.markingGuide.criteriaText || merged.markingGuide.criteriaText || "";
      }
      if (m.markingGuide?.sampleAnswer) {
        merged.markingGuide.sampleAnswer =
          m.markingGuide.sampleAnswer || merged.markingGuide.sampleAnswer || "";
      }

      const alsoA = new Set([
        ...(Array.isArray(merged.markingGuide.alsoAccept) ? merged.markingGuide.alsoAccept : []),
        ...(Array.isArray(m.markingGuide?.alsoAccept) ? m.markingGuide.alsoAccept : []),
      ]);
      merged.markingGuide.alsoAccept = Array.from(alsoA);

      // ✅ NEW: If MCQ marking only gives letter, infer correctChoiceIndex
      if (merged.type === "mcq" && (merged.correctChoiceIndex == null)) {
        const letter = extractMcqAnswerLetter(merged.markingGuide.sampleAnswer);
        const idx = letterToChoiceIndex(letter);

        // Only set if it looks valid AND we have choices (optional but safer)
        if (idx != null) {
          merged.correctChoiceIndex = idx;
        }
      }
    } else if (sectionGeneral && !merged.markingGuide?.criteriaText) {
      // fallback: general rubric (common in English-style marking guides)
      merged.markingGuide.criteriaText = sectionGeneral.markingGuide?.criteriaText || "";
    }

    return merged;
  });
}

/**
 * Main Entry Point: Build Assessment from Images
 * Uses PAGE-BY-PAGE extraction for maximum accuracy
 */
// === Assessment Import: Build Assessment from Images (GPT-5 via Responses API) ===

export async function buildAssessmentFromImages(paperBuffer, markingBuffer, options = {}) {
    const { title = "Imported Exam", subject = "Unknown" } = options;

    validateFileSize(paperBuffer.length);
    if (markingBuffer) validateFileSize(markingBuffer.length);

    console.log("[Assessment Import] Converting PDFs to images.");
    const paperImages = await pdfToImages(paperBuffer, 1.0);

    let markingImages = [];
    if (markingBuffer) {
        markingImages = await pdfToImages(markingBuffer, 1.6);
    }

    console.log(
        `[Assessment Import] Paper: ${paperImages.length} pages, Marking: ${markingImages.length} pages`
    );

    // ✅ PASS 1: Build a marking map from the marking guide PDF (number -> markingGuide/maxPoints/type)
    let markingMap = new Map();
    if (markingImages.length > 0) {
        console.log("[Assessment Import] Building marking guide index (marking PDF pass)...");
        markingMap = await buildMarkingGuideMap(markingImages);
        console.log(`[Assessment Import] Marking guide entries indexed: ${markingMap.size}`);
    }

    console.log("[Assessment Import] Extracting questions from paper (paper PDF pass)...");

    // ✅ PASS 2: Extract questions from the paper PDF (paper only)
    const pageResults = await runWithConcurrency(
        paperImages.map((img, idx) => ({ image: img, pageNum: idx + 1 })),
        async ({ image, pageNum }) => {
            console.log(`[Assessment Import] Processing page ${pageNum}/${paperImages.length}.`);
            return await extractQuestionsFromPage(image, pageNum); // ✅ no markingImages here
        },
        MG_EXTRACT_CONCURRENCY

    );

    const allQuestions = pageResults.flat();
    console.log(`[Assessment Import] Raw extraction: ${allQuestions.length} question entries`);

    const deduped = deduplicateQuestions(allQuestions);
    console.log(`[Assessment Import] After deduplication: ${deduped.length} unique questions`);

    if (deduped.length === 0) {
        throw new Error(
            "Import produced 0 questions. Extraction likely failed (check logs above for OpenAI error) or the PDF pages contain no questions."
        );
    }

    // ✅ JOIN: Attach marking guide info by question number
    const merged = attachMarkingToQuestions(deduped, markingMap);

    // Sort naturally: 1, 1a, 1b, 2, 2a...
    merged.sort((a, b) => parseQuestionNumber(a.number) - parseQuestionNumber(b.number));

    // Sort naturally (1, 1a, 1b, 2, 2a, etc.)
    deduped.sort((a, b) => parseQuestionNumber(a.number) - parseQuestionNumber(b.number));


    console.log(`[Assessment Import] Final questions: ${merged.map(q => q.number).join(", ")}`);

    return { title, subject, questions: merged };
}


/**
 * Extract questions from a single page (GPT-5, Responses API)
 */
async function extractQuestionsFromPage(pageImage, pageNum) {
    // Debug / cost-safe mode: only the page image
    // Once stable, you can add markingImages.slice(0, 1) back in selectively.
    const images = [pageImage];

    const systemPrompt = `You are extracting exam questions from page ${pageNum} of an exam paper.

TASK: Extract ALL questions and sub-parts visible on this page.

CRITICAL NUMBERING - READ CAREFULLY:
When the PDF shows:
  "Question 1" followed by "(a)" then "(b)" on separate lines
The output labels MUST be: "1a", "1b" (NOT just "a" or "b" or "1", "2")

ALWAYS combine the main question number with the subsection letter:
- PDF shows "Question 25" then "(a)" on next line → Output: "25a"
- PDF shows "Q1" then "a)" then "b)" → Output: "1a", "1b"
- PDF shows "1." then "a." then "b." → Output: "1a", "1b"

NEVER output standalone letters like "a", "b", "c" as question numbers.
NEVER output standalone numbers for subsections that should have letters.

TRACKING THE PARENT QUESTION:
- Remember the most recent main question number on the page
- If you see "(a)" or "a)" or "a." with no number, it belongs to that parent question
- Combine them: parent "25" + subsection "a" = output "25a"

QUESTION TYPE DETECTION:
- "mcq": Has options A, B, C, D. Extract choices array and correctChoiceIndex (0=A, 1=B, 2=C, 3=D)
- "short": 1-3 marks, brief answer required
- "extended": 4+ marks, detailed response/essay/proof

MARKING GUIDE:
- If marking scheme is visible in the provided image(s), extract criteria and points.

If this page has no questions (e.g., formula sheet, instructions), return {"questions": []}.

Output JSON:
{
  "questions": [
    {
      "number": "25a",
      "type": "short",
      "prompt": "Full question text",
      "maxPoints": 2,
      "markingGuide": {
        "criteriaText": "How to award marks",
        "sampleAnswer": "Model answer",
        "alsoAccept": []
      },
      "choices": [],
      "correctChoiceIndex": null
    }
  ]
}`;


    try {
        const response = await getClient().responses.create({
            model: "gpt-5",
            instructions: systemPrompt, // ✅ put system prompt here
            input: [
                {
                    role: "user",
                    content: [
                        { type: "input_text", text: `Extract all questions from page ${pageNum}. Return ONLY JSON.` },
                        ...images.map(img => ({
                            type: "input_image",
                            image_url: `data:image/png;base64,${img}`, // ✅ string
                            // detail: "auto", // optional if supported
                        }))
                    ]
                }
            ],
            max_output_tokens: 6000,
            text: {
                format: {
                    type: "json_schema",
                    additionalProperties: false,
                    name: "page_questions",
                    schema: {
                        type: "object",
                        additionalProperties: false,
                        properties: {
                            questions: {
                                type: "array",
                                items: {
                                    type: "object",
                                    additionalProperties: false,
                                    properties: {
                                        number: { type: "string" },
                                        type: { type: "string", enum: ["mcq", "short", "extended"] },
                                        prompt: { type: "string" },
                                        maxPoints: { type: "number" },
                                        markingGuide: {
                                            type: "object",
                                            additionalProperties: false,
                                            properties: {
                                                criteriaText: { type: "string" },
                                                sampleAnswer: { type: "string" },
                                                alsoAccept: { type: "array", items: { type: "string" } }
                                            },
                                            required: ["criteriaText", "sampleAnswer", "alsoAccept"]
                                        },
                                        choices: { type: "array", items: { type: "string" } },
                                        correctChoiceIndex: { type: ["number", "null"] }
                                    },
                                    required: [
                                        "number",
                                        "type",
                                        "prompt",
                                        "maxPoints",
                                        "markingGuide",
                                        "choices",
                                        "correctChoiceIndex"
                                    ]
                                }
                            }
                        },
                        required: ["questions"]
                    }

                }
            }
        });

        // ✅ Robust GPT-5 Responses API parsing (REQUIRED)
        const blocks = response.output?.flatMap(o => o.content || []) || [];

        // Debug once if needed
        console.log(
            `[Assessment Import] Page ${pageNum} GPT blocks:`,
            blocks.map(b => b.type)
        );

        // 1) Prefer structured JSON output
        let raw = blocks.find(b => b.type === "json")?.json;

        // 2) Fallback to output_text
        if (!raw) {
            raw = blocks
                .filter(b => b.type === "output_text")
                .map(b => b.text)
                .join("");
        }

        // 3) Hard fail if nothing returned
        if (!raw) {
            console.error(
                `[Assessment Import] No usable output on page ${pageNum}`,
                JSON.stringify(blocks, null, 2)
            );
            throw new Error("No JSON returned (no json or output_text blocks)");
        }

        // 4) Parse safely
        const parsed = typeof raw === "string" ? JSON.parse(raw) : raw;

        return (parsed.questions || []).map(q => normalizeQuestion(q));

    } catch (err) {
        console.error(`[Assessment Import] Failed to extract page ${pageNum}:`);
        console.error("ERR message:", err?.message);
        console.error("ERR name:", err?.name);
        console.error("ERR stack:", err?.stack);

        // dump error object safely (shows hidden fields)
        try {
            console.error("ERR raw:", JSON.stringify(err, Object.getOwnPropertyNames(err), 2));
        } catch (e) {
            console.error("ERR raw stringify failed");
        }

        return [];
    }

}

/**
 * Deduplicate questions by number, keeping the most complete version
 */
function deduplicateQuestions(questions) {
    const map = new Map();

    for (const q of questions) {
        const key = String(q.number || "")
            .toLowerCase()
            .replace(/\s+/g, "");

        const existing = map.get(key);

        if (!existing) {
            map.set(key, q);
        } else {
            const existingScore =
                (existing.prompt?.length || 0) + (existing.markingGuide?.criteriaText?.length || 0);
            const newScore = (q.prompt?.length || 0) + (q.markingGuide?.criteriaText?.length || 0);

            if (newScore > existingScore) {
                map.set(key, q);
            }
        }
    }

    return Array.from(map.values());
}


/**
 * MARKING GUIDE MATCHING (2-pass)
 * 1) Scan marking guide pages to build an index: questionNumber -> page indices
 * 2) For each indexed page, ask GPT-5 to extract the marking guide for the questions that appear there
 * 3) Merge back into extracted paper questions
 */
async function attachMarkingGuidesToQuestions(questions, markingImages) {
    const qKeys = questions
        .map(q => normalizeKey(q.number))
        .filter(Boolean);

    if (qKeys.length === 0) return;
    if (!markingImages?.length) return;

    // Build marking-guide index: questionNumber -> [pageIndex...]
    const index = await scanMarkingGuideIndex(markingImages);

    // Group questions by first marking-guide page they appear on
    const pageToNums = new Map();
    for (const q of questions) {
        const key = normalizeKey(q.number);
        const pages = index.get(key);
        if (!pages?.length) continue;
        const page = pages[0]; // first occurrence is enough in most marking guides
        if (!pageToNums.has(page)) pageToNums.set(page, new Set());
        pageToNums.get(page).add(q.number);
    }

    const pageEntries = Array.from(pageToNums.entries())
        .sort((a, b) => a[0] - b[0])
        .map(([pageIdx, set]) => ({ pageIdx, numbers: Array.from(set) }));

    // Extract marking in parallel (low concurrency)
    const results = await runWithConcurrency(
        pageEntries,
        async ({ pageIdx, numbers }) => {
            const imgs = [];
            for (let i = 0; i < MG_CONTEXT_PAGES; i++) {
                const idx = pageIdx + i;
                if (idx >= 0 && idx < markingImages.length) imgs.push(markingImages[idx]);
            }
            if (imgs.length === 0) return [];

            return await extractMarkingForNumbers(numbers, imgs, pageIdx);
        },
        MG_EXTRACT_CONCURRENCY
    );

    const flat = results.flat();

    // Merge into questions
    const byKey = new Map(questions.map(q => [normalizeKey(q.number), q]));
    for (const m of flat) {
        const q = byKey.get(normalizeKey(m.number));
        if (!q) continue;

        q.markingGuide = q.markingGuide || { criteriaText: "", sampleAnswer: "", alsoAccept: [] };

        // Only overwrite if the new info is better (non-empty)
        if (m.criteriaText && m.criteriaText.trim().length > (q.markingGuide.criteriaText?.length || 0)) {
            q.markingGuide.criteriaText = m.criteriaText;
        }
        if (m.sampleAnswer && m.sampleAnswer.trim().length > (q.markingGuide.sampleAnswer?.length || 0)) {
            q.markingGuide.sampleAnswer = m.sampleAnswer;
        }
        if (Array.isArray(m.alsoAccept) && m.alsoAccept.length > 0) {
            const existing = new Set(q.markingGuide.alsoAccept || []);
            for (const a of m.alsoAccept) existing.add(a);
            q.markingGuide.alsoAccept = Array.from(existing);
        }
        if (Number.isFinite(Number(m.maxPoints)) && Number(m.maxPoints) > 0) {
            // If paper extract didn't set it, let marking guide fill it
            if (!q.maxPoints || q.maxPoints === 1) q.maxPoints = Number(m.maxPoints);
        }
    }
}

function normalizeKey(s) {
    return String(s || "")
        .toLowerCase()
        .replace(/\s+/g, "")
        .replace(/[.)]/g, "")     // remove ')' '.' etc
        .replace(/\(/g, "")       // remove '('
        .trim();
}

async function scanMarkingGuideIndex(markingImages) {
    const index = new Map();

    for (let i = 0; i < markingImages.length; i += MG_SCAN_BATCH_SIZE) {
        const chunk = markingImages.slice(i, i + MG_SCAN_BATCH_SIZE);
        const found = await scanMarkingGuideChunk(chunk, i);

        for (const item of found) {
            const pageIdx = item.pageIndex;
            for (const num of item.numbers) {
                const key = normalizeKey(num);
                if (!key) continue;
                if (!index.has(key)) index.set(key, []);
                index.get(key).push(pageIdx);
            }
        }
    }

    // Sort page lists
    for (const [k, pages] of index.entries()) {
        pages.sort((a, b) => a - b);
        index.set(k, Array.from(new Set(pages)));
    }
    return index;
}

async function scanMarkingGuideChunk(images, globalStartIndex) {
    const input = [
        {
            role: "system",
            content: [
                {
                    type: "text",
                    text:
                        `You are scanning a MARKING GUIDE (answers/criteria) PDF.

Task:
For EACH page image provided, list the question numbers (including subsections like 11a, 14b, etc.) that have marking info on that page.

Rules:
- Use labels like "11a", "11b", "14c". If the page shows "(a)" under "Question 11", output "11a".
- If a page has no marking for questions, output an empty list for that page.

Return ONLY JSON matching the schema.`
                }
            ]
        },
        {
            role: "user",
            content: [
                { type: "text", text: "Scan these marking guide pages." },
                ...images.map(img => ({
                    type: "image_url",
                    image_url: { url: `data:image/png;base64,${img}`, detail: "auto" }
                }))
            ]
        }
    ];

    const response = await getClient().responses.create({
        model: "gpt-5",
        input,
        max_output_tokens: 900,
        text: {
            format: {
                type: "json_schema",
                name: "mg_scan",
                schema: {
                    type: "object",
                    additionalProperties: false,
                    properties: {
                        pages: {
                            type: "array",
                            items: {
                                type: "object",
                                additionalProperties: false,
                                properties: {
                                    pageOffset: { type: "number" },
                                    numbers: { type: "array", items: { type: "string" } }
                                },
                                required: ["pageOffset", "numbers"]
                            }
                        }
                    },
                    required: ["pages"]
                }
            }
        }
    });

    const parsed = parseResponsesJson(response);
    const pages = parsed.pages || [];

    return pages.map(p => ({
        pageIndex: globalStartIndex + p.pageOffset,
        numbers: p.numbers || []
    }));
}

async function extractMarkingForNumbers(numbers, markingImagesSlice, pageIdx) {
    const wanted = numbers.join(", ");

    const input = [
        {
            role: "system",
            content: [
                {
                    type: "text",
                    text:
                        `You are extracting MARKING CRITERIA and SAMPLE ANSWERS from a marking guide.

Extract marking info ONLY for these question labels:
${wanted}

For each label:
- criteriaText: how marks are awarded (bullets ok)
- sampleAnswer: model answer if present
- alsoAccept: acceptable alternatives if mentioned
- maxPoints: total marks if stated (else null)

Return ONLY JSON matching schema.`
                }
            ]
        },
        {
            role: "user",
            content: [
                { type: "text", text: `Extract marking info for: ${wanted}` },
                ...markingImagesSlice.map(img => ({
                    type: "image_url",
                    image_url: { url: `data:image/png;base64,${img}`, detail: "high" }
                }))
            ]
        }
    ];

    const response = await getClient().responses.create({
        model: "gpt-5",
        input,
        max_output_tokens: 1400,
        text: {
            format: {
                type: "json_schema",
                name: "mg_extract",
                schema: {
                    type: "object",
                    additionalProperties: false,
                    properties: {
                        items: {
                            type: "array",
                            items: {
                                type: "object",
                                additionalProperties: false,
                                properties: {
                                    number: { type: "string" },
                                    criteriaText: { type: "string" },
                                    sampleAnswer: { type: "string" },
                                    alsoAccept: { type: "array", items: { type: "string" } },
                                    maxPoints: { type: ["number", "null"] }
                                },
                                required: ["number", "criteriaText", "sampleAnswer", "alsoAccept", "maxPoints"]
                            }
                        }
                    },
                    required: ["items"]
                }
            }
        }
    });

    const parsed = parseResponsesJson(response);
    return parsed.items || [];
}

/**
 * Robust parse for Responses API:
 * - Prefer json blocks (structured)
 * - Else concatenate output_text blocks and JSON.parse
 */
function parseResponsesJson(response) {
    const blocks = response.output?.flatMap(o => o.content || []) || [];

    // Prefer structured json output if present
    let raw = blocks.find(b => b.type === "json")?.json;

    // Else fall back to output_text blocks
    if (!raw) {
        raw = blocks
            .filter(b => b.type === "output_text")
            .map(b => b.text)
            .join("");
    }

    if (!raw) {
        console.error("Output blocks:", JSON.stringify(blocks, null, 2));
        throw new Error("No JSON returned (no json or output_text blocks)");
    }

    return typeof raw === "string" ? JSON.parse(raw) : raw;
}


/**
 * Scan structure in batches to avoid token limits and "0 questions" issue
 */
async function scanStructureBatched(images) {
    const findings = [];

    // Split into chunks of SCAN_BATCH_SIZE
    const chunks = [];
    for (let i = 0; i < images.length; i += SCAN_BATCH_SIZE) {
        chunks.push({
            startIndex: i,
            images: images.slice(i, i + SCAN_BATCH_SIZE)
        });
    }

    // Run scans sequentially (scanning is fast/cheap) or parallel
    // Using simple loop to map global page numbers correctly
    for (const chunk of chunks) {
        const batchFindings = await scanBatch(chunk.images, chunk.startIndex);
        findings.push(...batchFindings);
    }

    return findings;
}

async function scanBatch(images, globalStartIndex) {
    const imageContent = images.map(img => ({
        type: "image_url",
        image_url: { url: `data:image/png;base64,${img}`, detail: "auto" }
    }));

    const systemPrompt = `You are scanning an exam paper to find STARTING PAGES of MAIN questions.

TASK: Identify any NEW MAIN question numbers that START on these pages.
Main questions: "1", "2", "3", "Question 1", "Q5".
IGNORE subsections like (a), (b), (i). 
IGNORE headers, footers, formula sheets.

Output JSON:
{
  "starts": [
    { "number": "1", "pageOffset": 0 }, // Starts on 1st page of this batch
    { "number": "2", "pageOffset": 2 }  // Starts on 3rd page of this batch
  ]
}

If no NEW main questions start here, return {"starts": []}.`;

    try {
        const response = await getClient().chat.completions.create({
            model: "gpt-4o",
            messages: [
                { role: "system", content: systemPrompt },
                { role: "user", content: [{ type: "text", text: "Identify question starts." }, ...imageContent] }
            ],
            response_format: { type: "json_object" },
        });

        const parsed = JSON.parse(response.choices[0].message.content);
        const starts = parsed.starts || [];

        // Map back to global page index
        return starts.map(s => ({
            number: s.number,
            startPage: globalStartIndex + s.pageOffset
        }));
    } catch (err) {
        console.error(`[Assessment Import] Scan batch failed for page ${globalStartIndex}:`, err.message);
        return [];
    }
}

/**
 * Extract a single question group (Main Q + Subsections) + Rubric
 */
async function extractQuestionGroup(group, markingImages) {
    const allImages = [...group.pages, ...markingImages];
    const imageContent = allImages.map(img => ({
        type: "image_url",
        image_url: { url: `data:image/png;base64,${img}`, detail: "high" } // High detail for extraction
    }));

    const systemPrompt = `You are extracting Question ${group.mainNumber} and ALL its parts from an exam paper.

TASK: Extract Question ${group.mainNumber} and all sub-parts from the provided images.

CRITICAL NUMBERING RULES:
- Main question: "${group.mainNumber}"
- Subsections use parent number: "${group.mainNumber}a", "${group.mainNumber}b", "${group.mainNumber}c"
- Sub-subsections: "${group.mainNumber}a(i)", "${group.mainNumber}a(ii)"
- NEVER use sequential "1, 2, 3" for subsections - they must include parent number!

WRONG: "1", "2", "3" for subsections of Question ${group.mainNumber}
CORRECT: "${group.mainNumber}a", "${group.mainNumber}b", "${group.mainNumber}c"

QUESTION TYPE DETECTION:
- "mcq": Has options A, B, C, D or similar multiple choices. Extract choices array.
- "short": 1-3 marks, requires brief answer (word, phrase, short sentence, calculation result)
- "extended": 4+ marks, requires detailed response, essay, multi-step proof, or explanation

For MCQs:
- Extract "choices" as array: ["Option A text", "Option B text", "Option C text", "Option D text"]
- Set "correctChoiceIndex": 0 for A, 1 for B, 2 for C, 3 for D (if answer is in marking scheme)

MARKING GUIDE EXTRACTION:
- Extract criteria from the marking scheme images provided
- Include point allocation (e.g., "1 mark for method, 1 mark for correct answer")
- Include sample/model answers when available
- Include alternative acceptable answers in "alsoAccept" array

MATH & EQUATIONS:
- Preserve mathematical notation as clearly as possible
- Use standard notation: x², √, ∫, π, ≤, ≥, ≠
- For fractions, use format like "3/4" or "\\frac{3}{4}"

Output JSON:
{
  "questions": [
    {
      "number": "${group.mainNumber}a",
      "type": "mcq" | "short" | "extended",
      "prompt": "Full question text including any context",
      "maxPoints": number,
      "markingGuide": {
        "criteriaText": "How to award marks",
        "sampleAnswer": "Model answer",
        "alsoAccept": ["Alternative answer 1", "Alternative answer 2"]
      },
      "choices": ["A option", "B option", "C option", "D option"],
      "correctChoiceIndex": 0 | 1 | 2 | 3 | null
    }
  ]
}`;

    try {
        const response = await getClient().chat.completions.create({
            model: "gpt-4o",
            messages: [
                { role: "system", content: systemPrompt },
                { role: "user", content: [{ type: "text", text: `Extract Question ${group.mainNumber}.` }, ...imageContent] }
            ],
            response_format: {
                type: "json_schema",
                json_schema: {
                    name: "question_extraction",
                    schema: {
                        type: "object",
                        properties: {
                            questions: {
                                type: "array",
                                items: {
                                    type: "object",
                                    properties: {
                                        number: { type: "string" },
                                        type: { type: "string", enum: ["mcq", "short", "extended"] },
                                        prompt: { type: "string" },
                                        maxPoints: { type: "number" },
                                        markingGuide: {
                                            type: "object",
                                            properties: {
                                                criteriaText: { type: "string" },
                                                sampleAnswer: { type: "string" },
                                                alsoAccept: { type: "array", items: { type: "string" } }
                                            },
                                            required: ["criteriaText", "sampleAnswer", "alsoAccept"]
                                        },
                                        choices: { type: "array", items: { type: "string" } },
                                        correctChoiceIndex: { type: ["number", "null"] }
                                    },
                                    required: ["number", "type", "prompt", "maxPoints", "markingGuide", "choices", "correctChoiceIndex"]
                                }
                            }
                        },
                        required: ["questions"]
                    }
                }
            },
            temperature: 0
        });

        const parsed = JSON.parse(response.choices[0].message.content);
        return (parsed.questions || []).map(q => normalizeQuestion(q, group.mainNumber));
    } catch (err) {
        console.error(`[Assessment Import] Failed to extract Q${group.mainNumber}:`, err.message);
        return [];
    }
}

/**
 * Fallback: Single Request Mode
 */
async function processSingleRequest(paperImages, markingImages, title, subject) {
    // ... [Same logic as before but with reduced scale from pdfToImages]
    // Consolidating code for brevity, assuming similar to previous "Single Request" implementation
    // but using the prompt structure requested.

    // For now, let's keep it simple: if scan fails, try one big request for everything.
    const allImages = [...paperImages, ...markingImages];
    const imageContent = allImages.map(img => ({
        type: "image_url",
        image_url: { url: `data:image/png;base64,${img}`, detail: "auto" }
    }));

    const systemPrompt = `Extract ALL questions from this exam paper with sub-parts.

CRITICAL NUMBERING:
- Main questions: "1", "2", "3"
- Subsections include parent: "1a", "1b", "2a", "2b"
- NEVER use "1", "2", "3" for subsections - use "1a", "1b" format

QUESTION TYPES:
- "mcq": Multiple choice with options A, B, C, D. Extract choices array and correctChoiceIndex (0=A, 1=B, etc.)
- "short": 1-3 marks, brief answers
- "extended": 4+ marks, detailed responses

Extract marking criteria when visible.

Output JSON: { "questions": [...] }`;

    // (Using simplified prompt for fallback)
    try {
        const response = await getClient().chat.completions.create({
            model: "gpt-4o",
            messages: [
                { role: "system", content: systemPrompt },
                { role: "user", content: [{ type: "text", text: "Extract all questions." }, ...imageContent] }
            ],
            response_format: { type: "json_object" }, // Using object mode for flexibility in fallback
            temperature: 0
        });
        // Note: Ideally use Schema, but for fallback JSON mode is safer if schema token limit is risky
        const parsed = JSON.parse(response.choices[0].message.content);
        // Expecting { questions: [...] } structure
        return {
            title,
            subject,
            questions: (parsed.questions || []).map(q => normalizeQuestion(q))
        };
    } catch (err) {
        console.error("Fallback single request failed:", err);
        return { title, subject, questions: [] };
    }
}

/**
 * Helper: Run tasks with concurrency limit
 */
async function runWithConcurrency(items, taskFn, limit) {
    const results = [];
    const executing = [];

    for (const item of items) {
        const p = Promise.resolve().then(() => taskFn(item));
        results.push(p);

        if (limit <= items.length) {
            const e = p.then(() => executing.splice(executing.indexOf(e), 1));
            executing.push(e);
            if (executing.length >= limit) {
                await Promise.race(executing);
            }
        }
    }

    return Promise.all(results);
}

function normalizeNumber(n) {
    return String(n || "")
        .trim()
        .replace(/\s+/g, "")
        .replace(/[()]/g, "")
        .toLowerCase(); // "11(a)" -> "11a"
}



function normalizeQuestion(q, defaultNum) {
    return {
        number: q.number || defaultNum || "0",
        type: ["mcq", "short", "extended"].includes(q.type) ? q.type : "short",
        prompt: String(q.prompt || "").trim(),
        maxPoints: Number.isFinite(Number(q.maxPoints)) ? Number(q.maxPoints) : 1,
        markingGuide: {
            criteriaText: q.markingGuide?.criteriaText || "",
            sampleAnswer: q.markingGuide?.sampleAnswer || "",
            alsoAccept: Array.isArray(q.markingGuide?.alsoAccept) ? q.markingGuide.alsoAccept : []
        },
        choices: Array.isArray(q.choices) ? q.choices : [],
        correctChoiceIndex: q.correctChoiceIndex ?? null
    };
}

function parseQuestionNumber(num) {
    if (!num) return 9999;
    const match = String(num).match(/^(\d+)/);
    const mainNum = match ? parseInt(match[1]) : 9999;

    // Support both "11a" and "11(a)" styles
    const subMatch =
        String(num).match(/\(([a-z])\)/i) ||
        String(num).match(/^\d+\s*([a-z])$/i);

    const subOffset = subMatch ? (subMatch[1].toLowerCase().charCodeAt(0) - 96) * 0.01 : 0;
    return mainNum + subOffset;
}



// Validations and Exports
export function validateFileSize(size) {
    if (size > MAX_FILE_SIZE) {
        const maxMB = Math.round(MAX_FILE_SIZE / (1024 * 1024));
        throw new Error(`File too large. Max ${maxMB}MB.`);
    }
}

export async function extractStudentAnswers(pdfBuffer, assessment) {
    // Keeping existing extraction logic (it works well)
    // Just ensuring we use the updated pdfToImages with scale 1.0
    const images = await pdfToImages(pdfBuffer, 1.0);
    if (images.length === 0) throw new Error("No pages found.");

    const numQuestions = assessment.questions.length;
    const imageContent = images.slice(0, 10).map(img => ({
        type: "image_url",
        image_url: { url: `data:image/png;base64,${img}`, detail: "high" }
    }));

    const response = await getClient().chat.completions.create({
        model: "gpt-4o",
        messages: [
            { role: "system", content: `Extract exactly ${numQuestions} student answers in order. Empty string if blank.` },
            { role: "user", content: [{ type: "text", text: `Extract ${numQuestions} answers.` }, ...imageContent] }
        ],
        response_format: {
            type: "json_schema",
            json_schema: {
                name: "student_answers",
                schema: {
                    type: "object",
                    properties: { answers: { type: "array", items: { type: "string" } } },
                    required: ["answers"]
                }
            }
        }
    });

    const parsed = JSON.parse(response.choices[0].message.content);
    return {
        answers: parsed.answers || [],
        pageCount: images.length,
        anyFilled: (parsed.answers || []).some(a => a)
    };
}
