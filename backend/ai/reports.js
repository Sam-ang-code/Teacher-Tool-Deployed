// backend/ai/reports.js
import OpenAI from "openai";

const client = new OpenAI({
  apiKey: process.env.OPENAI_API_KEY,
});

/**
 * Draft a short report paragraph for a student
 * based ONLY on:
 *  - teacher notes (behaviour / wellbeing / academic)
 *  - assessment submissions (scores + titles)
 *
 * params = {
 *   studentName: string,
 *   notes: [ { content, createdAt, category? } ],
 *   submissions: [ {
 *     percentage,
 *     totalScore,
 *     totalMax,
 *     createdAt,
 *     assessment: { title }
 *   } ]
 * }
 */
export async function draftReportFromNotes(params) {
  const { studentName, notes, submissions } = params;

  // Prepare a compact text summary of raw data to feed the model
  const notesBlock =
    notes && notes.length
      ? notes
          .map(
            (n, idx) =>
              `Note ${idx + 1} (${new Date(n.createdAt).toLocaleDateString()}): ${
                n.content
              }`
          )
          .join("\n")
      : "No notes recorded.";

  const resultsBlock =
    submissions && submissions.length
      ? submissions
          .map((s, idx) => {
            const title = s.assessment?.title || `Assessment ${idx + 1}`;
            const pct =
              typeof s.percentage === "number" ? `${s.percentage}%` : "n/a";
            const ts = new Date(s.createdAt).toLocaleDateString();
            return `Result ${idx + 1} (${ts}): "${title}" → ${pct} (${s.totalScore}/${s.totalMax})`;
          })
          .join("\n")
      : "No graded assessments recorded.";

  const systemPrompt = `
You are an assistant helping a teacher write very short, factual student progress notes.

Rules:
- ONLY use information from the provided teacher notes and assessment results.
- Do NOT invent any specific behaviours, struggles, strengths or marks that are not clearly implied.
- If there is not enough information for a section, say so plainly (e.g. "Not enough information yet.").
- Keep the tone professional, supportive, and neutral. 
- Write in British/Australian English.
- Focus on a balance of academic progress and wellbeing, if both are present.
- Keep total length to roughly 2–3 short paragraphs. No bullet points.

Structure:
1. One-sentence overview summary of ${studentName}'s overall progress this term.
2. A short paragraph on academic progress (referencing assessment results if present).
3. A short paragraph on wellbeing/behaviour based on notes (if present).
`;

  const userPrompt = `
Student name: ${studentName}

Teacher notes:
${notesBlock}

Assessment results:
${resultsBlock}

Write the report now following the structure and rules. Remember:
- Do not fabricate data.
- Only comment on wellbeing or assessments if there is actual information.`;

  const completion = await client.responses.create({
    model: "gpt-4.1-mini",
    input: [
      {
        role: "system",
        content: systemPrompt,
      },
      {
        role: "user",
        content: userPrompt,
      },
    ],
  });

  // Extract plaintext from the response
  const message = completion.output[0]?.content[0]?.text || "";
  return message.trim();
}
