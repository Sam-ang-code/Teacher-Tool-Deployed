import React, { useState } from "react";
import { api } from "../api.js";

export default function MarkingAssistantPage() {
  const [question, setQuestion] = useState("");
  const [answer, setAnswer] = useState("");
  const [rubric, setRubric] = useState("");
  const [result, setResult] = useState(null);

  async function handleSubmit(e) {
    e.preventDefault();
    const res = await api.markAnswer({ question, answer, rubric });
    setResult(res.data);
  }

  return (
    <div>
      <h2>Marking assistant</h2>
      <form onSubmit={handleSubmit}>
        <div>
          <label>Question</label>
          <textarea
            rows={2}
            value={question}
            onChange={e => setQuestion(e.target.value)}
            style={{ width: "100%" }}
          />
        </div>
        <div>
          <label>Student answer</label>
          <textarea
            rows={4}
            value={answer}
            onChange={e => setAnswer(e.target.value)}
            style={{ width: "100%" }}
          />
        </div>
        <div>
          <label>Rubric / marking guide</label>
          <textarea
            rows={3}
            value={rubric}
            onChange={e => setRubric(e.target.value)}
            style={{ width: "100%" }}
          />
        </div>
        <button type="submit" style={{ marginTop: 12 }}>Get suggestion</button>
      </form>

{result && (
  <>
    <hr />
    <p>
      Suggested score: {Math.round(result.score)}% ({result.grade})
    </p>
    <p>Feedback:</p>
    <p>{result.feedback}</p>
  </>
)}

    </div>
  );
}
