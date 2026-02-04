import React, { useEffect, useMemo, useRef, useState } from "react";
import api from "../api.js";

// "Block Game" (Tetris-like) implemented locally.
// Leaderboard is global via backend /api/blockgame.

const COLS = 10;
const ROWS = 20;
const CELL = 26; // px

// Tetrominoes defined as 4x4 matrices
const PIECES = {
  I: [
    [0, 0, 0, 0],
    [1, 1, 1, 1],
    [0, 0, 0, 0],
    [0, 0, 0, 0],
  ],
  J: [
    [1, 0, 0],
    [1, 1, 1],
    [0, 0, 0],
  ],
  L: [
    [0, 0, 1],
    [1, 1, 1],
    [0, 0, 0],
  ],
  O: [
    [1, 1],
    [1, 1],
  ],
  S: [
    [0, 1, 1],
    [1, 1, 0],
    [0, 0, 0],
  ],
  T: [
    [0, 1, 0],
    [1, 1, 1],
    [0, 0, 0],
  ],
  Z: [
    [1, 1, 0],
    [0, 1, 1],
    [0, 0, 0],
  ],
};

const COLORS = {
  I: "#06b6d4",
  J: "#3b82f6",
  L: "#f97316",
  O: "#eab308",
  S: "#22c55e",
  T: "#a855f7",
  Z: "#ef4444",
};

function emptyBoard() {
  return Array.from({ length: ROWS }, () => Array.from({ length: COLS }, () => null));
}

function rotateCW(matrix) {
  const h = matrix.length;
  const w = matrix[0].length;
  const out = Array.from({ length: w }, () => Array.from({ length: h }, () => 0));
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      out[x][h - 1 - y] = matrix[y][x];
    }
  }
  return out;
}

function randPieceType() {
  const keys = Object.keys(PIECES);
  return keys[Math.floor(Math.random() * keys.length)];
}

function pieceWidth(shape) {
  return shape[0].length;
}

function pieceHeight(shape) {
  return shape.length;
}

function collides(board, piece) {
  const { x: px, y: py, shape } = piece;
  for (let y = 0; y < shape.length; y++) {
    for (let x = 0; x < shape[0].length; x++) {
      if (!shape[y][x]) continue;
      const bx = px + x;
      const by = py + y;
      if (bx < 0 || bx >= COLS || by >= ROWS) return true;
      if (by < 0) continue; // allow spawn above board
      if (board[by][bx]) return true;
    }
  }
  return false;
}

function merge(board, piece) {
  const out = board.map((r) => r.slice());
  const { x: px, y: py, shape, type } = piece;
  for (let y = 0; y < shape.length; y++) {
    for (let x = 0; x < shape[0].length; x++) {
      if (!shape[y][x]) continue;
      const bx = px + x;
      const by = py + y;
      if (by < 0) continue;
      if (by >= 0 && by < ROWS && bx >= 0 && bx < COLS) out[by][bx] = type;
    }
  }
  return out;
}

function clearLines(board) {
  let cleared = 0;
  const out = [];
  for (let y = 0; y < ROWS; y++) {
    const full = board[y].every((c) => !!c);
    if (full) cleared++;
    else out.push(board[y]);
  }
  while (out.length < ROWS) out.unshift(Array.from({ length: COLS }, () => null));
  return { board: out, cleared };
}

function scoreFor(cleared, level) {
  // Classic-ish scoring
  const base = [0, 100, 300, 500, 800][cleared] || 0;
  return base * (level + 1);
}

function clampName(name) {
  const trimmed = (name || "").trim();
  if (!trimmed) return "Anonymous";
  return trimmed.slice(0, 24);
}

const styles = {
  page: { maxWidth: 1100, margin: "0 auto" },
  header: { display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12, flexWrap: "wrap" },
  h1: { margin: 0, fontSize: 20, fontWeight: 900, color: "#111827" },
  sub: { margin: "6px 0 0", color: "#6b7280", fontSize: 13 },
  layout: { display: "grid", gridTemplateColumns: "minmax(0, 1fr) 360px", gap: 14, marginTop: 14 },
  card: { border: "1px solid #e6e8ef", borderRadius: 18, background: "#fff", padding: 14 },
  row: { display: "flex", gap: 10, flexWrap: "wrap", alignItems: "center" },
  btn: {
    padding: "10px 12px",
    borderRadius: 12,
    border: "1px solid #e5e7eb",
    background: "#111827",
    color: "#fff",
    fontWeight: 900,
    cursor: "pointer",
  },
  btnGhost: {
    padding: "10px 12px",
    borderRadius: 12,
    border: "1px solid #e5e7eb",
    background: "#fff",
    color: "#111827",
    fontWeight: 900,
    cursor: "pointer",
  },
  input: { padding: "10px 12px", borderRadius: 12, border: "1px solid #e5e7eb", outline: "none" },
  canvasWrap: { display: "flex", justifyContent: "center" },
  kbd: {
    fontFamily: "ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace",
    fontSize: 12,
    border: "1px solid #e5e7eb",
    borderBottomWidth: 3,
    borderRadius: 8,
    padding: "2px 6px",
    background: "#fff",
  },
  list: {
    marginTop: 10,
    display: "flex",
    flexDirection: "column",
    gap: 8,
    maxHeight: 420,
    overflow: "auto",
  },
  rowItem: {
    border: "1px solid #eef0f6",
    borderRadius: 14,
    padding: 10,
    display: "flex",
    justifyContent: "space-between",
    gap: 10,
    alignItems: "baseline",
  },
  small: { color: "#6b7280", fontSize: 12 },
  badge: {
    display: "inline-flex",
    alignItems: "center",
    gap: 6,
    padding: "4px 10px",
    borderRadius: 999,
    fontSize: 12,
    fontWeight: 900,
    border: "1px solid #c7d2fe",
    background: "#eef2ff",
    color: "#111827",
  },
};

export default function BlockGamePage({ isOverlay = false }) {
  const canvasRef = useRef(null);
  const dropTimerRef = useRef(null);

  const [board, setBoard] = useState(() => emptyBoard());
  const [current, setCurrent] = useState(null);
  const [nextType, setNextType] = useState(() => randPieceType());

  const [running, setRunning] = useState(false);
  const [paused, setPaused] = useState(false);
  const [gameOver, setGameOver] = useState(false);

  const [score, setScore] = useState(0);
  const [lines, setLines] = useState(0);
  const level = useMemo(() => Math.floor(lines / 10), [lines]);

  const [name, setName] = useState(() => localStorage.getItem("blockgame_name") || "Anonymous");
  const [submitting, setSubmitting] = useState(false);
  const [submitMsg, setSubmitMsg] = useState("");

  const [leaderboard, setLeaderboard] = useState([]);
  const [lbError, setLbError] = useState("");
  const [lbLoading, setLbLoading] = useState(false);

  function dropIntervalMs() {
    // Faster with levels; floor at 90ms
    return Math.max(90, 700 - level * 60);
  }

  function spawnPiece(type) {
    const shape = PIECES[type];
    const x = Math.floor((COLS - pieceWidth(shape)) / 2);
    const y = -2;
    return { type, shape, x, y };
  }

  async function loadLeaderboard() {
    setLbLoading(true);
    setLbError("");
    try {
      const rows = await api.getBlockGameLeaderboard(20);
      setLeaderboard(Array.isArray(rows) ? rows : []);
    } catch (e) {
      console.error(e);
      setLbError("Failed to load leaderboard");
    } finally {
      setLbLoading(false);
    }
  }

  useEffect(() => {
    if (!isOverlay) loadLeaderboard();
  }, [isOverlay]);

  // Draw
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    // background
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.fillStyle = "#0b1020";
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    // grid lines
    ctx.strokeStyle = "rgba(255,255,255,0.07)";
    for (let x = 0; x <= COLS; x++) {
      ctx.beginPath();
      ctx.moveTo(x * CELL, 0);
      ctx.lineTo(x * CELL, ROWS * CELL);
      ctx.stroke();
    }
    for (let y = 0; y <= ROWS; y++) {
      ctx.beginPath();
      ctx.moveTo(0, y * CELL);
      ctx.lineTo(COLS * CELL, y * CELL);
      ctx.stroke();
    }

    function drawCell(x, y, type, alpha = 1) {
      ctx.globalAlpha = alpha;
      ctx.fillStyle = COLORS[type] || "#ffffff";
      ctx.fillRect(x * CELL + 1, y * CELL + 1, CELL - 2, CELL - 2);
      ctx.globalAlpha = 1;
    }

    // board
    for (let y = 0; y < ROWS; y++) {
      for (let x = 0; x < COLS; x++) {
        const t = board[y][x];
        if (t) drawCell(x, y, t);
      }
    }

    // ghost + current piece
    if (current) {
      // ghost position
      let ghostY = current.y;
      while (!collides(board, { ...current, y: ghostY + 1 })) ghostY++;

      for (let y = 0; y < current.shape.length; y++) {
        for (let x = 0; x < current.shape[0].length; x++) {
          if (!current.shape[y][x]) continue;
          const bx = current.x + x;
          const by = ghostY + y;
          if (by >= 0) drawCell(bx, by, current.type, 0.25);
        }
      }

      for (let y = 0; y < current.shape.length; y++) {
        for (let x = 0; x < current.shape[0].length; x++) {
          if (!current.shape[y][x]) continue;
          const bx = current.x + x;
          const by = current.y + y;
          if (by >= 0) drawCell(bx, by, current.type);
        }
      }
    }
  }, [board, current]);

  // Keyboard controls
  useEffect(() => {
    function onKeyDown(e) {
      // If overlay is hidden (implied by parent), we shouldn't handle keys?
      // Actually parent should unmount or hide. But if just hidden, we need to be careful.
      // We'll rely on !paused for now, but really focus is better.
      // For now assume if isOverlay is true, we might need click-to-focus?
      // Let's just keep global listeners but maybe adding a check?
      // For simplicity, we'll keep it global as per user request to "play while waiting".

      if (!running || paused || gameOver) return;

      // If overlay, maybe check if we are active? 
      // We will assume the parent handles visibility.

      if (!current) return;

      const key = e.key;
      if (["ArrowLeft", "ArrowRight", "ArrowDown", "ArrowUp", " ", "Spacebar"].includes(key)) {
        e.preventDefault();
      }

      if (key === "ArrowLeft") tryMove(-1, 0);
      else if (key === "ArrowRight") tryMove(1, 0);
      else if (key === "ArrowDown") softDrop();
      else if (key === "ArrowUp") rotate();
      else if (key === " " || key === "Spacebar") hardDrop();
      else if (key.toLowerCase() === "p") setPaused((p) => !p);
    }

    window.addEventListener("keydown", onKeyDown, { passive: false });
    return () => window.removeEventListener("keydown", onKeyDown);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [running, paused, gameOver, current, board, level]);

  function tryMove(dx, dy) {
    setCurrent((prev) => {
      if (!prev) return prev;
      const next = { ...prev, x: prev.x + dx, y: prev.y + dy };
      if (collides(board, next)) return prev;
      return next;
    });
  }

  function rotate() {
    setCurrent((prev) => {
      if (!prev) return prev;
      const rotated = rotateCW(prev.shape);
      // simple wall-kicks
      const candidates = [
        { ...prev, shape: rotated },
        { ...prev, shape: rotated, x: prev.x - 1 },
        { ...prev, shape: rotated, x: prev.x + 1 },
        { ...prev, shape: rotated, x: prev.x - 2 },
        { ...prev, shape: rotated, x: prev.x + 2 },
      ];
      for (const c of candidates) {
        if (!collides(board, c)) return c;
      }
      return prev;
    });
  }

  function lockPiece(piece) {
    const merged = merge(board, piece);
    const clearedRes = clearLines(merged);

    if (clearedRes.cleared > 0) {
      setLines((l) => l + clearedRes.cleared);
      setScore((s) => s + scoreFor(clearedRes.cleared, level));
    }
    setBoard(clearedRes.board);

    // next piece
    const next = spawnPiece(nextType);
    const newNext = randPieceType();
    setNextType(newNext);

    if (collides(clearedRes.board, next)) {
      setCurrent(null);
      setRunning(false);
      setGameOver(true);
      return;
    }
    setCurrent(next);
  }

  function tickDrop() {
    if (!running || paused || gameOver) return;
    if (!current) return;

    const moved = { ...current, y: current.y + 1 };
    if (collides(board, moved)) {
      lockPiece(current);
    } else {
      setCurrent(moved);
    }
  }

  function softDrop() {
    if (!current) return;
    const moved = { ...current, y: current.y + 1 };
    if (collides(board, moved)) {
      lockPiece(current);
    } else {
      setCurrent(moved);
      setScore((s) => s + 1);
    }
  }

  function hardDrop() {
    if (!current) return;
    let y = current.y;
    while (!collides(board, { ...current, y: y + 1 })) y++;
    const dist = Math.max(0, y - current.y);
    setScore((s) => s + dist * 2);
    lockPiece({ ...current, y });
  }

  function start() {
    // If text box is focused, don't start? 
    // Just reset
    setBoard(emptyBoard());
    setScore(0);
    setLines(0);
    setPaused(false);
    setGameOver(false);
    const firstType = randPieceType();
    const secondType = randPieceType();
    setNextType(secondType);
    setCurrent(spawnPiece(firstType));
    setRunning(true);
  }

  // Drop timer
  useEffect(() => {
    if (!running || paused || gameOver) {
      if (dropTimerRef.current) {
        clearInterval(dropTimerRef.current);
        dropTimerRef.current = null;
      }
      return;
    }

    if (dropTimerRef.current) clearInterval(dropTimerRef.current);
    dropTimerRef.current = setInterval(tickDrop, dropIntervalMs());

    return () => {
      if (dropTimerRef.current) {
        clearInterval(dropTimerRef.current);
        dropTimerRef.current = null;
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [running, paused, gameOver, current, board, level]);

  async function submitScore() {
    setSubmitting(true);
    setSubmitMsg("");
    try {
      const safeName = clampName(name);
      localStorage.setItem("blockgame_name", safeName);
      await api.submitBlockGameScore(safeName, score);
      setSubmitMsg("Score submitted ✓");
      await loadLeaderboard();
    } catch (e) {
      console.error(e);
      setSubmitMsg("Failed to submit score");
    } finally {
      setSubmitting(false);
    }
  }

  const nextPreview = useMemo(() => {
    const shape = PIECES[nextType];
    return shape;
  }, [nextType]);

  // Combined styles for overlay vs page
  const pageStyle = isOverlay ? { padding: 16, maxWidth: "100%" } : styles.page;
  const layoutStyle = isOverlay ? { display: "block" } : styles.layout;

  return (
    <div style={pageStyle}>
      {!isOverlay && (
        <div style={styles.header}>
          <div>
            <h1 style={styles.h1}>🧱 Block Game</h1>
            <p style={styles.sub}>
              Controls: <span style={styles.kbd}>←</span> <span style={styles.kbd}>→</span> move • <span style={styles.kbd}>↑</span> rotate • <span style={styles.kbd}>↓</span> soft drop • <span style={styles.kbd}>space</span> hard drop • <span style={styles.kbd}>P</span> pause
            </p>
          </div>
          <div style={styles.row}>
            <span style={styles.badge}>Score: {score}</span>
            <span style={styles.badge}>Lines: {lines}</span>
            <span style={styles.badge}>Level: {level}</span>
          </div>
        </div>
      )}

      {/* Simplified header for overlay */}
      {isOverlay && (
        <div style={{ display: "flex", justifyContent: "space-between", marginBottom: 16 }}>
          <div style={{ display: "flex", gap: 8 }}>
            <span style={styles.badge}>Score: {score}</span>
            <span style={styles.badge}>L{level}</span>
          </div>
          {running && (
            <button style={{ ...styles.btnGhost, padding: "2px 8px", fontSize: 12 }} onClick={() => setPaused(p => !p)}>
              {paused ? "Resume" : "Pause"}
            </button>
          )}
        </div>
      )}

      <div style={layoutStyle}>
        <div style={isOverlay ? {} : styles.card}>
          <div style={{ ...styles.row, justifyContent: "space-between" }}>
            <div style={styles.row}>
              {!running ? (
                <button style={styles.btn} onClick={start}>
                  Start
                </button>
              ) : !isOverlay ? (
                <>
                  <button style={styles.btnGhost} onClick={() => setPaused((p) => !p)}>
                    {paused ? "Resume" : "Pause"}
                  </button>
                  <button style={styles.btn} onClick={start}>
                    Restart
                  </button>
                </>
              ) : (
                <button style={{ ...styles.btn, fontSize: 12 }} onClick={start}>Restart</button>
              )}
            </div>

            <div style={{ textAlign: "right" }}>
              <div style={styles.small}>Next</div>
              <div style={{ display: "grid", gridTemplateColumns: `repeat(${nextPreview[0].length}, 12px)`, gap: 2, justifyContent: "end" }}>
                {nextPreview.flatMap((row, y) =>
                  row.map((v, x) => (
                    <div
                      key={`${x}-${y}`}
                      style={{
                        width: 12,
                        height: 12,
                        borderRadius: 3,
                        border: "1px solid rgba(255,255,255,0.08)",
                        background: v ? COLORS[nextType] : "transparent",
                      }}
                    />
                  ))
                )}
              </div>
            </div>
          </div>

          <div style={{ height: 12 }} />

          <div style={styles.canvasWrap}>
            <canvas ref={canvasRef} width={COLS * CELL} height={ROWS * CELL} style={{ borderRadius: 14, border: "1px solid #111827", maxWidth: "100%" }} />
          </div>

          {gameOver && (
            <div style={{ marginTop: 12, borderTop: "1px solid #eef0f6", paddingTop: 12 }}>
              <div style={{ fontWeight: 900, color: "#111827" }}>Game over</div>
              {!isOverlay && (
                <>
                  <p style={styles.small}>
                    Submit your score to the global leaderboard.
                  </p>
                  <div style={styles.row}>
                    <input
                      style={styles.input}
                      value={name}
                      onChange={(e) => setName(e.target.value)}
                      placeholder="Name..."
                    />
                    <button style={styles.btn} onClick={submitScore} disabled={submitting}>
                      {submitting ? "..." : "Submit"}
                    </button>
                  </div>
                </>
              )}
              {isOverlay && (
                <button style={{ ...styles.btn, marginTop: 8, width: "100%" }} onClick={start}>Play Again</button>
              )}
            </div>
          )}
        </div>

        {/* Leaderboard - hide in overlay */}
        {!isOverlay && (
          <div style={styles.card}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 10 }}>
              <div>
                <div style={{ fontWeight: 900, color: "#111827" }}>🏆 Global leaderboard</div>
                <div style={styles.small}>Top scores across everyone using the app.</div>
              </div>
              <button style={styles.btnGhost} onClick={loadLeaderboard} disabled={lbLoading}>
                {lbLoading ? "Loading…" : "Refresh"}
              </button>
            </div>

            {lbError ? <p style={{ color: "crimson", marginTop: 10 }}>{lbError}</p> : null}

            <div style={styles.list}>
              {leaderboard.length === 0 && !lbLoading ? (
                <div style={styles.small}>No scores yet. Be the first!</div>
              ) : (
                leaderboard.map((r, i) => (
                  <div key={r.id || i} style={styles.rowItem}>
                    <div>
                      <div style={{ fontWeight: 900, color: "#111827" }}>
                        #{i + 1} {r.name || "Anonymous"}
                      </div>
                      <div style={styles.small}>{r.createdAt ? new Date(r.createdAt).toLocaleString() : ""}</div>
                    </div>
                    <div style={{ fontWeight: 900, color: "#111827" }}>{r.score}</div>
                  </div>
                ))
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
