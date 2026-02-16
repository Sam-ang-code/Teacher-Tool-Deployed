import React, { useEffect, useMemo, useRef, useState } from "react";
import { Link, useNavigate, useLocation } from "react-router-dom";
import CalendarModal from "./CalendarModal.jsx";
import GameOverlay from "./GameOverlay.jsx";
import { useClassroom } from "../context/ClassroomContext";
import { theme, btnStyle } from "../theme";

// ✅ SVGs (store in: frontend/src/assets/nav/)
import houseIcon from "../assets/nav/house.svg";
import studentsIcon from "../assets/nav/students.svg";
import assessmentIcon from "../assets/nav/assessment.svg";
import logoImg from "../assets/nav/logo.png";
import NotificationBell from "./NotificationBell.jsx";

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

function initials(name = "") {
  const parts = String(name).trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "U";
  const a = parts[0]?.[0] ?? "U";
  const b = parts.length > 1 ? parts[parts.length - 1]?.[0] : "";
  return (a + b).toUpperCase();
}

const styles = {
  app: {
    minHeight: "100vh",
    background: theme.colors.bg,
    fontFamily: theme.fonts.body,
    color: theme.colors.text,
  },

  header: {
    position: "sticky",
    top: 0,
    zIndex: 1000,
    height: 72,
    background: theme.colors.surface,
    borderBottom: `1px solid ${theme.colors.border}`,
    display: "flex",
    alignItems: "center",
    padding: "0 22px",
    gap: 16,
  },

  brand: {
    display: "flex",
    alignItems: "center",
    gap: 10,
    minWidth: 170,
  },
  logo: {
    height: 48,
    width: "auto",
  },
  dot: {
    width: 10,
    height: 10,
    borderRadius: 999,
    background: theme.colors.primary,
    boxShadow: "0 8px 14px rgba(55,45,6,0.14)",
  },

  nav: {
    display: "flex",
    alignItems: "center",
    gap: 10,
    padding: 6,
    background: theme.colors.muted,
    border: `1px solid ${theme.colors.border}`,
    borderRadius: 999,
  },

  navLink: (active) => ({
    display: "inline-flex",
    alignItems: "center",
    gap: 10,
    padding: "10px 14px",
    borderRadius: 999,
    textDecoration: "none",
    color: active ? theme.colors.text : theme.colors.textSecondary,
    background: active ? theme.colors.secondary : "transparent",
    border: active ? `1px solid ${theme.colors.border}` : "1px solid transparent",
    fontWeight: active ? 850 : 700,
    transition: "background 140ms ease, transform 140ms ease",
    whiteSpace: "nowrap",
  }),

  navIcon: {
    width: 18,
    height: 18,
    display: "block",
  },

  spacer: { flex: 1 },

  pill: {
    display: "inline-flex",
    alignItems: "center",
    gap: 10,
    padding: "10px 14px",
    borderRadius: 999,
    background: theme.colors.secondary,
    border: `1px solid ${theme.colors.border}`,
    color: theme.colors.text,
    fontWeight: 800,
    maxWidth: 360,
  },
  pillSub: { fontWeight: 850 },
  pillLink: {
    marginLeft: 8,
    fontSize: 12,
    fontWeight: 900,
    color: theme.colors.text,
    textDecoration: "none",
    opacity: 0.85,
  },

  iconBtn: {
    width: 44,
    height: 44,
    borderRadius: 999,
    border: `1px solid ${theme.colors.border}`,
    background: theme.colors.surface,
    boxShadow: theme.shadows.card,
    cursor: "pointer",
    display: "inline-flex",
    alignItems: "center",
    justifyContent: "center",
    fontSize: 20,
  },

  profile: {
    width: 44,
    height: 44,
    borderRadius: 999,
    border: `1px solid ${theme.colors.border}`,
    background: theme.colors.accent,
    display: "inline-flex",
    alignItems: "center",
    justifyContent: "center",
    fontWeight: 950,
    color: theme.colors.text,
    boxShadow: "0 10px 18px rgba(55,45,6,0.08)",
  },

  logoutBtn: btnStyle("ghost", {
    padding: "10px 14px",
    fontWeight: 900,
  }),

  main: {
    padding: 28,
    minWidth: 0,
    overflowY: "auto",
  },

  toastWrap: {
    position: "fixed",
    top: 88,
    right: 22,
    zIndex: 2000,
    display: "flex",
    flexDirection: "column",
    gap: 12,
    maxWidth: 360,
  },
  toast: {
    background: theme.colors.surface,
    borderRadius: 14,
    padding: 16,
    boxShadow: "0 12px 30px rgba(55,45,6,0.12)",
    borderLeft: `5px solid ${theme.colors.primary}`,
    border: `1px solid ${theme.colors.border}`,
  },
  toastTitle: { margin: 0, fontWeight: 900, color: theme.colors.text, fontSize: 14 },
  toastMeta: { margin: "4px 0 0", color: theme.colors.textSecondary, fontSize: 13 },
  toastActions: { marginTop: 12, display: "flex", gap: 10, justifyContent: "flex-end" },
  toastActionBtn: btnStyle("ghost", { padding: "8px 12px", fontSize: 13 }),
};

export default function Layout({ children, onLogout }) {
  const navigate = useNavigate();
  const location = useLocation();

  const [calendarOpen, setCalendarOpen] = useState(false);
  const [gameOpen, setGameOpen] = useState(false);
  const [events, setEvents] = useState(() => loadCalendarEvents());
  const [toasts, setToasts] = useState([]);
  const firedRef = useRef(new Set());

  const { selectedClassroom } = useClassroom();

  useEffect(() => {
    saveCalendarEvents(events);
  }, [events]);

  useEffect(() => {
    if (typeof window === "undefined") return;
    if (!("Notification" in window)) return;
    if (Notification.permission === "default") {
      setTimeout(() => {
        try {
          Notification.requestPermission();
        } catch { }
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

          const timeStr = new Date(e.startISO).toLocaleString([], { hour: "2-digit", minute: "2-digit" });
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

  const NavItem = ({ to, label, iconSrc }) => {
    const active = location.pathname.startsWith(to);
    return (
      <Link to={to} style={styles.navLink(active)}>
        <img src={iconSrc} alt="" aria-hidden="true" style={styles.navIcon} />
        <span>{label}</span>
      </Link>
    );
  };

  return (
    <div style={styles.app}>
      <GameOverlay open={gameOpen} onClose={() => setGameOpen(false)} />

      {toasts.length > 0 && (
        <div style={styles.toastWrap}>
          {toasts.map((t) => (
            <div key={t.id} style={styles.toast}>
              <p style={styles.toastTitle}>⏰ &nbsp;{t.title}</p>
              <p style={styles.toastMeta}>{t.meta}</p>
              <div style={styles.toastActions}>
                <button style={styles.toastActionBtn} onClick={() => { muteEvent(t.eventId); dismissToast(t.id); }}>
                  Mute
                </button>
                <button style={styles.toastActionBtn} onClick={() => dismissToast(t.id)}>
                  Dismiss
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* ✅ Top Nav (Compass-ish) */}
      <header style={styles.header}>
        <div style={styles.brand}>
          <button
            onClick={() => setGameOpen(o => !o)}
            style={{ background: "none", border: "none", padding: 0, cursor: "pointer", display: "flex", alignItems: "center" }}
            title="Click to play Block Game while waiting!"
          >
            <img src={logoImg} alt="Eddy" style={styles.logo} />
          </button>
        </div>

        <nav style={styles.nav} aria-label="Primary">
          <NavItem to="/dashboard" label="Home" iconSrc={houseIcon} />
          <NavItem to="/students" label="People" iconSrc={studentsIcon} />
          <NavItem to="/assessments" label="Assessments" iconSrc={assessmentIcon} />
        </nav>

        <div style={styles.spacer} />

        {/* Classroom pill */}
        {selectedClassroom ? (
          <div style={styles.pill}>
            <span style={styles.pillSub}>{selectedClassroom.name}</span>
            <Link to="/classrooms" style={styles.pillLink}>Switch</Link>
          </div>
        ) : null}

        <button
          type="button"
          aria-label="Calendar"
          title="Calendar"
          style={styles.iconBtn}
          onClick={() => setCalendarOpen(true)}
        >
          📅
        </button>

        <NotificationBell />

        <div style={styles.profile} title="Profile">
          {initials("User")}
        </div>

        {onLogout ? (
          <button onClick={onLogout} style={styles.logoutBtn}>
            Logout
          </button>
        ) : null}
      </header>

      <main style={styles.main}>
        {children}
        <CalendarModal open={calendarOpen} onClose={() => setCalendarOpen(false)} events={events} setEvents={setEvents} />
      </main>
    </div>
  );
}
