// backend/ai/marking.js
import OpenAI from "openai";

// Lazy-initialized OpenAI client
let client = null;
function getClient() {
  if (!client) {
    client = new OpenAI({ apiKey: process.env.OPENAI_API_KEY });
  }
  return client;
}

function extractFirstJsonObject(text) {
  if (!text) throw new Error("Empty model response");

  // Strip ```json fences if present
  const cleaned = text
    .replace(/```json\s*/gi, "")
    .replace(/```/g, "")
    .trim();

  // Try direct parse first
  try {
    return JSON.parse(cleaned);
  } catch (_) {
    // Fallback: find first {...} block
    const start = cleaned.indexOf("{");
    const end = cleaned.lastIndexOf("}");
    if (start === -1 || end === -1 || end <= start) {
      throw new Error("No JSON object found in model response");
    }
    const slice = cleaned.slice(start, end + 1);
    return JSON.parse(slice);
  }
}

/**
 * Rubric-based grading.
 *
 * If criteria/sample/alsoAccept are missing, it falls back to rubricText.
 * Returns JSON:
 * { score(0-100), grade(A-F), feedback, awardedPoints(0..maxPoints), confidence(0..1), missingInfo[] }
 */
export async function gradeAnswer({
  question,
  answer,
  maxPoints = 1,
  questionType = "short",

  // Rich rubric fields (preferred)
  criteriaText,
  sampleAnswer,
  alsoAccept,

  // Legacy fallback
  rubricText,
}) {
  const alsoAcceptList =
    Array.isArray(alsoAccept) && alsoAccept.length
      ? alsoAccept.map((x, i) => `${i + 1}. ${x}`).join("\n")
      : "(none)";

  const prompt = `
You are a strict but fair teacher grading ONE question.

You MUST use the MARKING INFORMATION below.
- Note: The STUDENT ANSWER might be transcribed from handwriting. Be lenient with minor transcription errors, OCR artifacting, or capitalization/punctuation issues that don't change the meaning.
- If criteria/sample/also-accept are missing, use the legacy rubric text.
- If marking info is weak/empty, be conservative (do not guess generously).
- Award points from 0 to MAX POINTS inclusive (integer).
- Confidence is your certainty in the awarded points given the marking info (0..1).

CRITICAL RULES FOR AWARDING POINTS:
1. **Empty/Irrelevant Answers**: If the answer is blank, "idk", "I don't know", random characters, or completely unrelated to the question, you MUST award 0 points.
2. **Strict Rubric Adherence**: Points are earned ONLY by meeting the criteria. Do not award points for "effort" or "writing something" if it doesn't answer the question.
3. **Partial Credit**: Only award partial credit if the rubric allows it or part of the answer is demonstrably correct.

QUESTION TYPE: ${questionType}
MAX POINTS: ${maxPoints}

QUESTION:
${question}

STUDENT ANSWER:
${answer}

MARKING INFORMATION:
CRITERIA (preferred):
${criteriaText || "(none provided)"}

SAMPLE ANSWER (preferred):
${sampleAnswer || "(none provided)"}

ALSO ACCEPT (preferred alternatives / edge cases):
${alsoAcceptList}

LEGACY RUBRIC TEXT (fallback):
${rubricText || "(none provided)"}

Return ONLY valid JSON exactly in this shape:
{
  "awardedPoints": number,
  "score": number,
  "grade": string,
  "confidence": number,
  "feedback": string,
  "missingInfo": string[]
}

Rules for fields:
- awardedPoints: integer 0..MAX POINTS
- score: 0..100 and MUST match awardedPoints proportionally: score = round(awardedPoints / MAX_POINTS * 100)
- grade: A, B, C, D, E, or F
- confidence: 0..1
- missingInfo: include items like "criteria missing", "sample answer missing", "alsoAccept missing", "legacy rubric missing"
`.trim();

  const completion = await getClient().chat.completions.create({
    model: "gpt-4o-mini",
    messages: [{ role: "user", content: prompt }],
    temperature: 0,
    response_format: {
      type: "json_schema",
      json_schema: {
        name: "marking_result",
        schema: {
          type: "object",
          additionalProperties: false,
          properties: {
            awardedPoints: { type: "number" },
            score: { type: "number" },
            grade: { type: "string" },
            confidence: { type: "number" },
            feedback: { type: "string" },
            missingInfo: { type: "array", items: { type: "string" } },
          },
          required: ["awardedPoints", "score", "grade", "confidence", "feedback", "missingInfo"],
        },
      },
    },
  });

  const parsed = completion.choices?.[0]?.message?.content
    ? JSON.parse(completion.choices[0].message.content)
    : {};



  // Hard clamp/sanitize so we don't break downstream
  const mp = Number(maxPoints) > 0 ? Number(maxPoints) : 1;
  let awarded = Number(parsed.awardedPoints);
  if (!Number.isFinite(awarded)) awarded = 0;
  awarded = Math.max(0, Math.min(mp, Math.round(awarded)));

  const score = Math.round((awarded / mp) * 100);

  const confidenceRaw = Number(parsed.confidence);
  const confidence = Number.isFinite(confidenceRaw)
    ? Math.max(0, Math.min(1, confidenceRaw))
    : 0.5;

  // Calculate grade deterministically based on percentage
  // Scale derived from user preference (7/15 = 46% -> C)
  // A: 80-100
  // B: 65-79
  // C: 45-64
  // D: 30-44
  // E: 0-29
  function calculateGrade(pct) {
    if (pct >= 80) return "A";
    if (pct >= 65) return "B";
    if (pct >= 45) return "C";
    if (pct >= 30) return "D";
    return "E";
  }

  const grade = calculateGrade(score);


  const feedback = typeof parsed.feedback === "string" ? parsed.feedback : "";

  const missingInfo = Array.isArray(parsed.missingInfo)
    ? parsed.missingInfo.map(String)
    : [];

  return {
    awardedPoints: awarded,
    score,
    grade,
    confidence,
    feedback,
    missingInfo,
  };
}
