// backend/ai/assessmentImport.js
import OpenAI from "openai";

const client = new OpenAI({ apiKey: process.env.OPENAI_API_KEY });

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
- the official marking guidelines text

IMPORTANT: Some exams have OPTIONAL QUESTIONS where students choose ONE from a set.
Example: "Attempt ONE question from Questions 1(a)–1(g)".
You MUST preserve this structure.

Output JSON:
{
  "title": string,
  "subject": string,
  "choiceGroups": [
    { "key": string, "title": string, "requiredCount": number }
  ],
  "questions": [
    {
      "label": string | null,
      "sectionKey": string | null,
      "choiceGroupKey": string | null,
      "isChoiceOption": boolean,
      "type": "mcq" | "short" | "extended",
      "prompt": string,
      "rubric": string | null,
      "maxPoints": number,
      "choices": string[] | [],
      "correctChoiceIndex": number | null
    }
  ]
}

Rules:
- Use only information that is clearly in the paper or marking guidelines.
- If the paper indicates students must choose 1 from a set, create a choiceGroups entry.
- All questions in that set must share the same choiceGroupKey, and set isChoiceOption=true.
- Required questions (eg “Attempt Question 3”) should have choiceGroupKey=null and isChoiceOption=false.
- "label" should be like "1(a)", "2(f)", "3" if available.
- "sectionKey" should be "I", "II", "III" when possible.
- maxPoints should match official marks when possible.
- If unknown, use null (do not invent).
- Respond with VALID JSON only.
`;


  const userPrompt = `
Title: ${title}
Subject: ${subject || "Unknown"}

=== EXAM PAPER TEXT ===
${paperText}

=== MARKING GUIDELINES TEXT (may be empty) ===
${markingGuidelinesText || "None provided."}
`.trim();

  const completion = await client.chat.completions.create({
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
