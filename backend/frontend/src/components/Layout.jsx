import React, { useEffect, useMemo, useRef, useState } from "react";
import { Link, useNavigate, useLocation } from "react-router-dom";
import CalendarModal from "./CalendarModal.jsx";
import { useClassroom } from "../context/ClassroomContext";
import { theme } from "../theme";

// Calendar events are stored locally for now (fast + no backend work needed).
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
  app: { display: "flex", minHeight: "100vh", background: theme.colors.bg, fontFamily: theme.fonts.body },
  aside: {
    width: theme.layout.sidebarWidth,
    background: theme.colors.surface,
    borderRight: `1px solid ${theme.colors.border}`,
    display: "flex",
    flexDirection: "column",
    padding: "24px 0",
    boxShadow: "2px 0 5px rgba(0,0,0,0.02)"
  },
  logoArea: {
    padding: "0 24px",
    marginBottom: 32,
  },
  logo: {
    margin: 0,
    fontSize: 24,
    fontWeight: 700,
    color: theme.colors.primary,
    fontFamily: theme.fonts.heading,
    letterSpacing: "-0.5px",
  },
  classInfo: {
    margin: "0 24px 24px",
    padding: 16,
    background: "#f3e5f5", // Light purple bg
    borderRadius: 8,
    border: `1px solid ${theme.colors.primary}20`,
  },
  classLabel: { fontSize: 11, textTransform: "uppercase", letterSpacing: "1px", color: theme.colors.primary, fontWeight: 700, marginBottom: 4 },
  className: { fontWeight: 600, color: "#2c1a4d", fontSize: 15 },
  switchLink: { fontSize: 12, color: theme.colors.primary, textDecoration: "none", fontWeight: 600, display: "block", marginTop: 8 },

  nav: { flex: 1, padding: "0 12px" },
  navList: { listStyle: "none", padding: 0, margin: 0, display: "flex", flexDirection: "column", gap: 4 },
  navItem: {
    display: "flex",
    alignItems: "center",
    gap: 12,
    padding: "10px 16px",
    borderRadius: 8,
    textDecoration: "none",
    color: theme.colors.textSecondary,
    fontWeight: 500,
    fontSize: 14,
    transition: "all 0.2s ease",
  },
  navItemActive: {
    background: theme.colors.primary + "15", // 15% opacity
    color: theme.colors.primary,
    fontWeight: 600,
  },

  logoutBtn: {
    margin: "0 24px",
    padding: "10px",
    background: theme.colors.surface,
    border: `1px solid ${theme.colors.border}`,
    borderRadius: 8,
    cursor: "pointer",
    color: theme.colors.error,
    fontWeight: 600,
    fontSize: 14,
    marginTop: "auto",
  },

  main: { flex: 1, padding: 32, minWidth: 0, overflowY: "auto" },
  topRow: { display: "flex", justifyContent: "flex-end", alignItems: "center", gap: 12, marginBottom: 24 },
  iconBtn: {
    width: 40,
    height: 40,
    borderRadius: "50%",
    border: "none",
    background: theme.colors.surface,
    boxShadow: theme.shadows.card,
    cursor: "pointer",
    display: "inline-flex",
    alignItems: "center",
    justifyContent: "center",
    fontSize: 20,
    transition: "transform 0.1s",
  },
  toastWrap: {
    position: "fixed",
    top: 24,
    right: 24,
    zIndex: 2000,
    display: "flex",
    flexDirection: "column",
    gap: 12,
    maxWidth: 360,
  },
  toast: {
    background: theme.colors.surface,
    borderRadius: 12,
    padding: 16,
    boxShadow: "0 8px 24px rgba(0,0,0,0.12)",
    borderLeft: `5px solid ${theme.colors.secondary}`,
  },
  toastTitle: { margin: 0, fontWeight: 700, color: theme.colors.text, fontSize: 14 },
  toastMeta: { margin: "4px 0 0", color: theme.colors.textSecondary, fontSize: 13 },
  toastActions: { marginTop: 12, display: "flex", gap: 12, justifyContent: "flex-end" },
  toastActionBtn: {
    background: "transparent",
    border: "none",
    color: theme.colors.primary,
    fontWeight: 600,
    fontSize: 13,
    cursor: "pointer",
    padding: 0,
  },
};

export default function Layout({ children, onLogout }) {
  const navigate = useNavigate();
  const location = useLocation();

  const [calendarOpen, setCalendarOpen] = useState(false);
  const [events, setEvents] = useState(() => loadCalendarEvents());
  const [toasts, setToasts] = useState([]);
  const firedRef = useRef(new Set());

  useEffect(() => {
    saveCalendarEvents(events);
  }, [events]);

  useEffect(() => {
    if (typeof window === "undefined") return;
    if (!("Notification" in window)) return;
    if (Notification.permission === "default") {
      setTimeout(() => {
        try { Notification.requestPermission(); } catch { }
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

          const timeStr = new Date(e.startISO).toLocaleString([], { hour: '2-digit', minute: '2-digit' });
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
          } catch { }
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

  const NavItem = ({ to, label, icon }) => {
    const active = location.pathname.startsWith(to);
    return (
      <li>
        <Link to={to} style={{ ...styles.navItem, ...(active ? styles.navItemActive : {}) }}>
          <span>{icon}</span>
          <span>{label}</span>
        </Link>
      </li>
    );
  };

  return (
    <div style={styles.app}>
      {toasts.length > 0 && (
        <div style={styles.toastWrap}>
          {toasts.map((t) => (
            <div key={t.id} style={styles.toast}>
              <p style={styles.toastTitle}>⏰ &nbsp;{t.title}</p>
              <p style={styles.toastMeta}>{t.meta}</p>
              <div style={styles.toastActions}>
                <button style={styles.toastActionBtn} onClick={() => { muteEvent(t.eventId); dismissToast(t.id); }}>Mute</button>
                <button style={styles.toastActionBtn} onClick={() => dismissToast(t.id)}>Dismiss</button>
              </div>
            </div>
          ))}
        </div>
      )}

      <aside style={styles.aside}>
        <div style={styles.logoArea}>
          <h1 style={styles.logo}>Praxis</h1>
        </div>

        {selectedClassroom && (
          <div style={styles.classInfo}>
            <div style={styles.classLabel}>Classroom</div>
            <div style={styles.className}>{selectedClassroom.name}</div>
            <Link to="/classrooms" style={styles.switchLink}>Switch ⇄</Link>
          </div>
        )}

        <nav style={styles.nav}>
          <ul style={styles.navList}>
            <NavItem to="/dashboard" label="Dashboard" icon="📊" />
            <NavItem to="/students" label="Students" icon="👥" />
            <NavItem to="/marking" label="Marking" icon="✍️" />
            <NavItem to="/assessments" label="Assessments" icon="📝" />
            <NavItem to="/block-game" label="Relaxation" icon="🧱" />
          </ul>
        </nav>

        {onLogout && (
          <button onClick={onLogout} style={styles.logoutBtn}>
            Logout
          </button>
        )}
      </aside>

      <main style={styles.main}>
        <div style={styles.topRow}>
          <button
            type="button"
            aria-label="Calendar"
            title="Calendar"
            style={styles.iconBtn}
            onClick={() => setCalendarOpen(true)}
          >
            📅
          </button>
        </div>

        {children}

        <CalendarModal open={calendarOpen} onClose={() => setCalendarOpen(false)} events={events} setEvents={setEvents} />
      </main>
    </div>
  );
}
