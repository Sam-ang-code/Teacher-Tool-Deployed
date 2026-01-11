import React, { useEffect, useMemo, useRef, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import CalendarModal from "./CalendarModal.jsx";
import { useClassroom } from "../context/ClassroomContext";

// Calendar events are stored locally for now (fast + no backend work needed).
// If you later want per-user sync, we can move this to Mongo.
const CAL_STORAGE_KEY = "momo_calendar_events_v1";

function safeJsonParse(raw, fallback) {
  try {
    const v = JSON.parse(raw);
    return v ?? fallback;
  } catch {
    return fallback;
  }
}

function loadCalendarEvents() {
  if (typeof window === "undefined") return [];
  const raw = localStorage.getItem(CAL_STORAGE_KEY);
  const parsed = safeJsonParse(raw, []);
  return Array.isArray(parsed) ? parsed : [];
}

function saveCalendarEvents(events) {
  if (typeof window === "undefined") return;
  localStorage.setItem(CAL_STORAGE_KEY, JSON.stringify(events));
}

function nowMs() {
  return Date.now();
}

function toMs(iso) {
  const t = new Date(iso).getTime();
  return Number.isFinite(t) ? t : NaN;
}

function makeToastId() {
  return Math.random().toString(36).slice(2) + Date.now().toString(36);
}

const styles = {
  app: { display: "flex", minHeight: "100vh", background: "#f6f7fb" },
  aside: { width: 220, borderRight: "1px solid #e6e8ef", padding: 16, background: "#fff" },
  navList: { listStyle: "none", padding: 0, margin: 0, display: "flex", flexDirection: "column", gap: 10 },
  main: { flex: 1, padding: 24, minWidth: 0 },
  topRow: { display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12, marginBottom: 14 },
  topRight: { display: "flex", alignItems: "center", gap: 10 },
  iconBtn: {
    width: 36,
    height: 36,
    borderRadius: 10,
    border: "1px solid #e5e7eb",
    background: "#fff",
    cursor: "pointer",
    display: "inline-flex",
    alignItems: "center",
    justifyContent: "center",
    fontSize: 16,
  },
  helpBtn: {
    padding: "8px 10px",
    borderRadius: 10,
    border: "1px solid #e5e7eb",
    background: "#fff",
    cursor: "pointer",
    fontWeight: 800,
    fontSize: 12,
  },
  toastWrap: {
    position: "fixed",
    top: 14,
    right: 14,
    zIndex: 2000,
    display: "flex",
    flexDirection: "column",
    gap: 10,
    maxWidth: 380,
  },
  toast: {
    border: "1px solid #e6e8ef",
    background: "#ffffff",
    borderRadius: 14,
    padding: 12,
    boxShadow: "0 6px 20px rgba(17,24,39,0.12)",
  },
  toastTitle: { margin: 0, fontWeight: 900, color: "#111827", fontSize: 13 },
  toastMeta: { margin: "6px 0 0", color: "#6b7280", fontSize: 12, lineHeight: 1.35 },
  toastActions: { marginTop: 10, display: "flex", gap: 10, justifyContent: "flex-end" },
  toastActionBtn: {
    padding: "7px 10px",
    borderRadius: 10,
    border: "1px solid #e5e7eb",
    background: "#fff",
    cursor: "pointer",
    fontWeight: 800,
    fontSize: 12,
  },
};

export default function Layout({ children, onLogout }) {
  const navigate = useNavigate();

  const [calendarOpen, setCalendarOpen] = useState(false);
  const [events, setEvents] = useState(() => loadCalendarEvents());
  const [toasts, setToasts] = useState([]); // [{id,title,meta,eventId}]
  const firedRef = useRef(new Set()); // eventId|remindAtMs

  // Persist calendar events
  useEffect(() => {
    saveCalendarEvents(events);
  }, [events]);

  // Ask for notification permission once (optional).
  useEffect(() => {
    if (typeof window === "undefined") return;
    if (!("Notification" in window)) return;
    if (Notification.permission === "default") {
      setTimeout(() => {
        try {
          Notification.requestPermission();
        } catch {
          /* ignore */
        }
      }, 1200);
    }
  }, []);

  const upcoming = useMemo(() => {
    const now = nowMs();
    const cutoff = now + 24 * 60 * 60 * 1000;
    return (Array.isArray(events) ? events : [])
      .map((e) => ({ ...e, _startMs: toMs(e.startISO) }))
      .filter((e) => Number.isFinite(e._startMs) && e._startMs >= now - 60_000 && e._startMs <= cutoff)
      .sort((a, b) => a._startMs - b._startMs);
  }, [events]);

  // Notification scheduler (in-app toast + browser notification if allowed)
  useEffect(() => {
    if (typeof window === "undefined") return;

    const interval = setInterval(() => {
      const now = nowMs();
      for (const e of upcoming) {
        if (e.muted) continue;
        const remindMin = typeof e.remindMinutes === "number" ? e.remindMinutes : 5;
        const remindAt = e._startMs - remindMin * 60 * 1000;
        const key = `${e.id}|${remindAt}`;

        if (now >= remindAt && now <= remindAt + 20_000) {
          if (firedRef.current.has(key)) continue;
          firedRef.current.add(key);

          const timeStr = new Date(e.startISO).toLocaleString();
          const tId = makeToastId();
          setToasts((prev) =>
            [{ id: tId, title: e.title || "Upcoming event", meta: `${timeStr}${e.location ? ` • ${e.location}` : ""}`, eventId: e.id }, ...prev].slice(0, 4)
          );

          try {
            if ("Notification" in window && Notification.permission === "granted") {
              new Notification(e.title || "Upcoming event", {
                body: `${timeStr}${e.location ? ` • ${e.location}` : ""}`,
              });
            }
          } catch {
            /* ignore */
          }
        }
      }
    }, 15_000);

    return () => clearInterval(interval);
  }, [upcoming]);

  function dismissToast(id) {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }

  function muteEvent(eventId) {
    setEvents((prev) => prev.map((e) => (e.id === eventId ? { ...e, muted: true } : e)));
  }

  const { selectedClassroom } = useClassroom();

  return (
    <div style={styles.app}>
      {/* Toast notifications */}
      {/* ... keeping simplified for brevity, assume toasts code is here ... */}

      {/* Re-implementing the Toast rendering part since I replaced the start of the return, I need to be careful not to delete toasts logic if it was in the middle. 
         Wait, I am replacing the `return (` start. The previous code had `return (` then `{toasts`. 
         I should better target the aside content.
      */}

      {toasts.length > 0 ? (
        <div style={styles.toastWrap}>
          {toasts.map((t) => (
            <div key={t.id} style={styles.toast}>
              <p style={styles.toastTitle}>⏰ {t.title}</p>
              <p style={styles.toastMeta}>{t.meta}</p>
              <div style={styles.toastActions}>
                <button style={styles.toastActionBtn} onClick={() => { muteEvent(t.eventId); dismissToast(t.id); }}>Mute</button>
                <button style={styles.toastActionBtn} onClick={() => dismissToast(t.id)}>Dismiss</button>
              </div>
            </div>
          ))}
        </div>
      ) : null}

      <aside style={styles.aside}>
        <h3 style={{ marginTop: 0, marginBottom: 4 }}>Momo</h3>
        {selectedClassroom && (
          <div style={{ marginBottom: 16, paddingBottom: 16, borderBottom: "1px solid #eee" }}>
            <div style={{ fontSize: 12, color: "#888" }}>Classroom</div>
            <div style={{ fontWeight: 600 }}>{selectedClassroom.name}</div>
            <Link to="/classrooms" style={{ fontSize: 12, textDecoration: "underline", color: "#666" }}>Switch</Link>
          </div>
        )}

        <nav>
          <ul style={styles.navList}>
            <li>
              <Link to="/dashboard">Dashboard</Link>
            </li>
            <li>
              <Link to="/students">Students</Link>
            </li>
            <li>
              <Link to="/marking">Marking assistant</Link>
            </li>
            <li>
              <Link to="/assessments">Assessments</Link>
            </li>
          </ul>
        </nav>

        {onLogout && (
          <button onClick={onLogout} style={{ marginTop: 16, width: "100%" }}>
            Logout
          </button>
        )}
      </aside>

      <main style={styles.main}>
        {/* Top-right controls visible on every page */}
        <div style={styles.topRow}>
          <div />
          <div style={styles.topRight}>
            <button
              type="button"
              style={styles.helpBtn}
              onClick={() => alert("Help is coming soon — placeholder.")}
            >
              Help
            </button>
            <button
              type="button"
              aria-label="Open calendar"
              title="Calendar"
              style={styles.iconBtn}
              onClick={() => setCalendarOpen(true)}
            >
              📅
            </button>
            <button
              type="button"
              aria-label="Open Block Game"
              title="Block Game"
              style={styles.iconBtn}
              onClick={() => navigate("/block-game")}
            >
              🧱
            </button>
          </div>
        </div>

        {children}

        <CalendarModal open={calendarOpen} onClose={() => setCalendarOpen(false)} events={events} setEvents={setEvents} />
      </main>
    </div>
  );
}
