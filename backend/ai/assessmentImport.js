// backend/ai/assessmentImport.js
import OpenAI from "openai";

// Lazy-initialized OpenAI client
let client = null;
function getClient() {
  if (!client) {
    client = new OpenAI({ apiKey: process.env.OPENAI_API_KEY });
  }
  return client;
}

/**
 * Build an Assessment-like object from raw exam + marking guideline text.
 *
 * params = {
 *   title: string,
 *   subject?: string,
 *   paperText: string,
 *   markingGuidelinesText?: string
 * }
 *
 * Returns:
 *   { title, subject, questions: [...] }
 */
export async function buildAssessmentFromText(params) {
  const { title, subject, paperText, markingGuidelinesText } = params;

  const systemPrompt = `
You are converting an exam into structured JSON for an auto-marking system.

You are given:
- the exam paper text
- the official marking guidelines text (rubric)

CRITICAL: Preserve the EXACT question numbers from the original exam paper.

Output JSON:
{
  "title": string,
  "subject": string,
  "questions": [
    {
      "number": string (MUST match the original question number exactly - see examples below),
      "type": "mcq" | "short" | "extended",
      "prompt": string (the question text),
      "rubric": string (brief marking notes for legacy support),
      "maxPoints": number,
      "markingGuide": {
        "criteriaText": string (detailed marking criteria from rubric),
        "sampleAnswer": string (model answer if provided),
        "alsoAccept": string[] (alternative acceptable answers)
      },
      "choices": string[] (for MCQ only),
      "correctChoiceIndex": number | null (for MCQ - 0-based: A=0, B=1, C=2, D=3)
    }
  ]
}

CRITICAL - Question Number Format:
- Copy the question number EXACTLY as it appears in the exam paper
- Examples:
  * "Question 29" with part "(a)" → number: "29(a)"
  * "Question 29" with part "(b)" → number: "29(b)"  
  * "Question 31" (no parts) → number: "31"
  * "Q1" with "(i)" → number: "1(i)"
  * "1." with "(a)" → number: "1(a)"
- DO NOT renumber sequentially (1, 2, 3, 4...)
- DO NOT drop the parent question number

Rules for markingGuide:
- criteriaText: Extract specific marking criteria from the rubric
- sampleAnswer: Include model answer if rubric provides one
- alsoAccept: List alternative acceptable answers

Rules for questions:
- maxPoints should match official marks from the paper
- For MCQ: extract all choices and identify correct answer index
- If information is unknown, use null or empty string
- Respond with VALID JSON only.
`;

  const userPrompt = `
Title: ${title}
Subject: ${subject || "Unknown"}

=== EXAM PAPER TEXT ===
${paperText}

=== MARKING GUIDELINES TEXT (rubric - extract criteria from here) ===
${markingGuidelinesText || "None provided."}
`.trim();

  const completion = await getClient().chat.completions.create({
    model: "gpt-4o-mini",
    temperature: 0,
    messages: [
      { role: "system", content: systemPrompt },
      { role: "user", content: userPrompt },
    ],
    response_format: {
      type: "json_schema",
      json_schema: {
        name: "assessment_import",
        schema: {
          type: "object",
          additionalProperties: false,
          properties: {
            title: { type: "string" },
            subject: { type: "string" },
            questions: {
              type: "array",
              items: {
                type: "object",
                additionalProperties: false,
                properties: {
                  number: { type: ["string", "null"] },
                  type: { type: "string", enum: ["mcq", "short", "extended"] },
                  prompt: { type: "string" },
                  rubric: { type: "string" },
                  maxPoints: { type: "number" },

                  // richer rubric fields
                  markingGuide: {
                    type: "object",
                    additionalProperties: false,
                    properties: {
                      criteriaText: { type: "string" },
                      sampleAnswer: { type: "string" },
                      alsoAccept: { type: "array", items: { type: "string" } },
                    },
                    required: ["criteriaText", "sampleAnswer", "alsoAccept"],
                  },

                  // MCQ only
                  choices: { type: "array", items: { type: "string" } },
                  correctChoiceIndex: { type: ["number", "null"] },
                },
                required: [
                  "number",
                  "type",
                  "prompt",
                  "rubric",
                  "maxPoints",
                  "markingGuide",
                  "choices",
                  "correctChoiceIndex",
                ],
              },
            },
          },
          required: ["title", "subject", "questions"],
        },
      },
    },
  });

  // With json_schema, content is valid JSON
  const raw = completion.choices?.[0]?.message?.content || "{}";
  const parsed = JSON.parse(raw);

  // Light sanitization to avoid downstream issues
  if (!parsed.title) parsed.title = title;
  if (!parsed.subject) parsed.subject = subject || "Unknown";
  if (!Array.isArray(parsed.questions)) parsed.questions = [];

  parsed.questions = parsed.questions.map((q) => {
    const maxPoints = Number.isFinite(Number(q.maxPoints)) ? Number(q.maxPoints) : 1;
    const rubric = typeof q.rubric === "string" ? q.rubric : "";

    // Ensure markingGuide exists even if model returned empty strings
    const mg = q.markingGuide || {};
    const markingGuide = {
      criteriaText: typeof mg.criteriaText === "string" ? mg.criteriaText : "",
      sampleAnswer: typeof mg.sampleAnswer === "string" ? mg.sampleAnswer : "",
      alsoAccept: Array.isArray(mg.alsoAccept) ? mg.alsoAccept.map(String) : [],
    };

    return {
      number: q.number ?? null,
      type: ["mcq", "short", "extended"].includes(q.type) ? q.type : "short",
      prompt: String(q.prompt || "").trim(),
      rubric,
      maxPoints,
      markingGuide,
      choices: Array.isArray(q.choices) ? q.choices.map(String) : [],
      correctChoiceIndex:
        q.correctChoiceIndex === null || Number.isFinite(Number(q.correctChoiceIndex))
          ? q.correctChoiceIndex
          : null,
    };
  });

  return parsed;
}
