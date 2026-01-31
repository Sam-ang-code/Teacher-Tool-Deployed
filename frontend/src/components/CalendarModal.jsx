import React, { useMemo, useState } from "react";

function pad2(n) {
  return String(n).padStart(2, "0");
}

function isoLocal(date) {
  const d = new Date(date);
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
}

function startOfMonth(date) {
  const d = new Date(date);
  d.setDate(1);
  d.setHours(0, 0, 0, 0);
  return d;
}

function daysInMonth(date) {
  const d = new Date(date);
  return new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate();
}

function addMonths(date, delta) {
  const d = new Date(date);
  d.setMonth(d.getMonth() + delta);
  return d;
}

function sameDay(a, b) {
  return a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();
}

function normalizeMinutes(v, fallback) {
  const n = Number(v);
  return Number.isFinite(n) && n >= 0 ? n : fallback;
}

function genId() {
  return Math.random().toString(36).slice(2) + Date.now().toString(36);
}

const styles = {
  overlay: {
    position: "fixed",
    inset: 0,
    background: "rgba(17,24,39,0.45)",
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    zIndex: 1500,
    padding: 18,
  },
  modal: {
    width: "min(1100px, 96vw)",
    height: "min(720px, 92vh)",
    background: "#fff",
    borderRadius: 18,
    border: "1px solid #e6e8ef",
    boxShadow: "0 20px 60px rgba(17,24,39,0.25)",
    display: "grid",
    gridTemplateColumns: "1.2fr 0.8fr",
    overflow: "hidden",
  },
  left: {
    padding: 16,
    borderRight: "1px solid #eef0f6",
    background: "#fbfcff",
    display: "flex",
    flexDirection: "column",
    minWidth: 0,
  },
  right: {
    padding: 16,
    display: "flex",
    flexDirection: "column",
    gap: 12,
    minWidth: 0,
  },
  headerRow: { display: "flex", alignItems: "center", justifyContent: "space-between", gap: 10, marginBottom: 12 },
  title: { margin: 0, fontSize: 16, fontWeight: 900, color: "#111827" },
  sub: { margin: "4px 0 0", fontSize: 12, color: "#6b7280" },
  iconBtn: {
    width: 34,
    height: 34,
    borderRadius: 10,
    border: "1px solid #e5e7eb",
    background: "#fff",
    cursor: "pointer",
    display: "inline-flex",
    alignItems: "center",
    justifyContent: "center",
    fontWeight: 900,
  },
  monthLabel: { fontWeight: 900, color: "#111827" },
  grid: {
    display: "grid",
    gridTemplateColumns: "repeat(7, minmax(0, 1fr))",
    gap: 8,
    flex: 1,
    minHeight: 0,
  },
  dow: { fontSize: 11, color: "#6b7280", fontWeight: 900, padding: "0 4px" },
  dayCell: (isToday, isSelected) => ({
    border: "1px solid " + (isSelected ? "#c7d2fe" : "#e6e8ef"),
    background: isSelected ? "#eef2ff" : "#ffffff",
    borderRadius: 14,
    padding: 10,
    minHeight: 86,
    cursor: "pointer",
    display: "flex",
    flexDirection: "column",
    gap: 6,
    boxShadow: isToday ? "0 0 0 2px rgba(34,197,94,0.18)" : "none",
    overflow: "hidden",
  }),
  dayNum: { fontWeight: 900, color: "#111827", fontSize: 12 },
  evPill: {
    fontSize: 11,
    borderRadius: 999,
    padding: "3px 8px",
    border: "1px solid #e5e7eb",
    background: "#fff",
    color: "#111827",
    whiteSpace: "nowrap",
    overflow: "hidden",
    textOverflow: "ellipsis",
  },
  formTitle: { margin: 0, fontSize: 14, fontWeight: 900, color: "#111827" },
  label: { fontSize: 12, fontWeight: 900, color: "#111827" },
  input: {
    width: "100%",
    boxSizing: "border-box",
    padding: "10px 12px",
    borderRadius: 12,
    border: "1px solid #e5e7eb",
    outline: "none",
    background: "#fff",
  },
  textarea: {
    width: "100%",
    boxSizing: "border-box",
    minHeight: 92,
    padding: 12,
    borderRadius: 12,
    border: "1px solid #e5e7eb",
    outline: "none",
    background: "#fff",
    resize: "vertical",
  },
  row2: { display: "grid", gridTemplateColumns: "minmax(0,1fr) minmax(0,1fr)", gap: 10 },
  btnRow: { display: "flex", gap: 10, flexWrap: "wrap" },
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
  list: {
    border: "1px solid #eef0f6",
    borderRadius: 14,
    padding: 10,
    display: "flex",
    flexDirection: "column",
    gap: 10,
    background: "#fafafa",
    maxHeight: 210,
    overflow: "auto",
  },
  listItem: { background: "#fff", border: "1px solid #e5e7eb", borderRadius: 12, padding: 10 },
  listTitle: { margin: 0, fontWeight: 900, color: "#111827", fontSize: 13 },
  listMeta: { margin: "6px 0 0", color: "#6b7280", fontSize: 12, lineHeight: 1.35 },
  miniRow: { marginTop: 8, display: "flex", gap: 10, justifyContent: "flex-end", flexWrap: "wrap" },
  miniBtn: {
    padding: "7px 10px",
    borderRadius: 10,
    border: "1px solid #e5e7eb",
    background: "#fff",
    color: "#111827",
    fontWeight: 900,
    cursor: "pointer",
    fontSize: 12,
  },
};

export default function CalendarModal({ open, onClose, events, setEvents }) {
  const [month, setMonth] = useState(() => startOfMonth(new Date()));
  const [selectedDay, setSelectedDay] = useState(() => new Date());

  // Form
  const [editingId, setEditingId] = useState(null);
  const [title, setTitle] = useState("");
  const [location, setLocation] = useState("");
  const [description, setDescription] = useState("");
  const [dateStr, setDateStr] = useState(() => isoLocal(new Date()));
  const [startTime, setStartTime] = useState("09:00");
  const [endTime, setEndTime] = useState("09:30");
  const [remindMinutes, setRemindMinutes] = useState(5);
  const [muted, setMuted] = useState(false);
  const [status, setStatus] = useState("");

  const today = useMemo(() => new Date(), []);

  const monthDays = useMemo(() => {
    const first = startOfMonth(month);
    const dim = daysInMonth(first);
    const startDow = first.getDay();

    const cells = [];
    for (let i = 0; i < startDow; i += 1) cells.push(null);
    for (let day = 1; day <= dim; day += 1) {
      const d = new Date(first);
      d.setDate(day);
      cells.push(d);
    }
    while (cells.length % 7 !== 0) cells.push(null);
    return cells;
  }, [month]);

  const eventsByDay = useMemo(() => {
    const map = new Map();
    for (const e of events || []) {
      if (!e?.startISO) continue;
      const d = new Date(e.startISO);
      if (Number.isNaN(d.getTime())) continue;
      const key = isoLocal(d);
      const arr = map.get(key) || [];
      arr.push(e);
      map.set(key, arr);
    }
    for (const [k, arr] of map) {
      arr.sort((a, b) => new Date(a.startISO) - new Date(b.startISO));
      map.set(k, arr);
    }
    return map;
  }, [events]);

  const selectedKey = useMemo(() => isoLocal(selectedDay), [selectedDay]);
  const selectedEvents = useMemo(() => eventsByDay.get(selectedKey) || [], [eventsByDay, selectedKey]);

  function resetFormForDay(d) {
    setEditingId(null);
    setTitle("");
    setLocation("");
    setDescription("");
    setDateStr(isoLocal(d));
    setStartTime("09:00");
    setEndTime("09:30");
    setRemindMinutes(5);
    setMuted(false);
    setStatus("");
  }

  function openDay(d) {
    setSelectedDay(d);
    resetFormForDay(d);
  }

  function validate() {
    if (!title.trim()) return "Please add a title.";
    const s = new Date(`${dateStr}T${startTime}:00`).getTime();
    const e = new Date(`${dateStr}T${endTime}:00`).getTime();
    if (!Number.isFinite(s) || !Number.isFinite(e)) return "Invalid date/time.";
    if (e <= s) return "End time must be after start time.";
    return "";
  }

  function submit() {
    const err = validate();
    if (err) {
      setStatus(err);
      return;
    }

    const startISO = new Date(`${dateStr}T${startTime}:00`).toISOString();
    const endISO = new Date(`${dateStr}T${endTime}:00`).toISOString();

    const payload = {
      id: editingId || genId(),
      title: title.trim(),
      location: location.trim(),
      description: description.trim(),
      startISO,
      endISO,
      remindMinutes: normalizeMinutes(remindMinutes, 5),
      muted: !!muted,
      updatedAt: new Date().toISOString(),
      createdAt: editingId ? undefined : new Date().toISOString(),
    };

    setEvents((prev) => {
      const arr = Array.isArray(prev) ? [...prev] : [];
      const i = arr.findIndex((e) => e.id === payload.id);
      if (i >= 0) arr[i] = { ...arr[i], ...payload };
      else arr.push(payload);
      return arr;
    });

    setStatus(editingId ? "Updated ✓" : "Saved ✓");
    setEditingId(payload.id);
  }

  function editEvent(e) {
    setEditingId(e.id);
    setTitle(e.title || "");
    setLocation(e.location || "");
    setDescription(e.description || "");

    const start = new Date(e.startISO);
    const end = new Date(e.endISO);
    const d = Number.isNaN(start.getTime()) ? new Date() : start;
    setSelectedDay(d);
    setDateStr(isoLocal(d));
    setStartTime(`${pad2(start.getHours())}:${pad2(start.getMinutes())}`);
    setEndTime(`${pad2(end.getHours())}:${pad2(end.getMinutes())}`);
    setRemindMinutes(typeof e.remindMinutes === "number" ? e.remindMinutes : 5);
    setMuted(!!e.muted);
    setStatus("");
  }

  function deleteEvent(id) {
    setEvents((prev) => (Array.isArray(prev) ? prev.filter((e) => e.id !== id) : []));
    if (editingId === id) resetFormForDay(selectedDay);
  }

  if (!open) return null;

  const monthLabel = month.toLocaleString(undefined, { month: "long", year: "numeric" });
  const dows = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

  return (
    <div
      style={styles.overlay}
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div style={styles.modal} role="dialog" aria-modal="true" aria-label="Calendar">
        <div style={styles.left}>
          <div style={styles.headerRow}>
            <div>
              <p style={styles.title}>Calendar</p>
              <p style={styles.sub}>Click a day to add events. Notifications appear as popups/toasts.</p>
            </div>
            <button type="button" style={styles.iconBtn} onClick={onClose} aria-label="Close calendar">
              ✕
            </button>
          </div>

          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 10, marginBottom: 10 }}>
            <button type="button" style={styles.iconBtn} onClick={() => setMonth((m) => startOfMonth(addMonths(m, -1)))}>
              ‹
            </button>
            <div style={styles.monthLabel}>{monthLabel}</div>
            <button type="button" style={styles.iconBtn} onClick={() => setMonth((m) => startOfMonth(addMonths(m, 1)))}>
              ›
            </button>
          </div>

          <div style={styles.grid}>
            {dows.map((d) => (
              <div key={d} style={styles.dow}>
                {d}
              </div>
            ))}

            {monthDays.map((d, idx) => {
              if (!d) return <div key={`empty-${idx}`} />;
              const key = isoLocal(d);
              const dayEvents = eventsByDay.get(key) || [];
              const isToday = sameDay(d, today);
              const isSelected = sameDay(d, selectedDay);

              return (
                <div key={key} style={styles.dayCell(isToday, isSelected)} onClick={() => openDay(d)} title="Click to add/view events">
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8 }}>
                    <div style={styles.dayNum}>{d.getDate()}</div>
                    {dayEvents.length > 0 ? (
                      <div style={{ fontSize: 11, color: "#6b7280", fontWeight: 900 }}>{dayEvents.length}</div>
                    ) : null}
                  </div>

                  {dayEvents.slice(0, 2).map((e) => {
                    const t = new Date(e.startISO);
                    const time = Number.isNaN(t.getTime())
                      ? ""
                      : t.toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" });
                    return (
                      <div key={e.id} style={styles.evPill} title={e.title}>
                        {time} • {e.title}
                      </div>
                    );
                  })}

                  {dayEvents.length > 2 ? (
                    <div style={{ fontSize: 11, color: "#6b7280", fontWeight: 800 }}>+{dayEvents.length - 2} more</div>
                  ) : null}
                </div>
              );
            })}
          </div>
        </div>

        <div style={styles.right}>
          <div>
            <p style={styles.formTitle}>Add / edit event</p>
            <p style={styles.sub}>
              Selected day: <strong>{selectedDay.toLocaleDateString()}</strong>
            </p>
          </div>

          <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
            <label style={styles.label}>Title</label>
            <input style={styles.input} value={title} onChange={(e) => setTitle(e.target.value)} placeholder="e.g., Mark Year 9 essays" />
          </div>

          <div style={styles.row2}>
            <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
              <label style={styles.label}>Date</label>
              <input
                style={styles.input}
                type="date"
                value={dateStr}
                onChange={(e) => {
                  setDateStr(e.target.value);
                  const d = new Date(`${e.target.value}T00:00:00`);
                  if (!Number.isNaN(d.getTime())) setSelectedDay(d);
                }}
              />
            </div>
            <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
              <label style={styles.label}>Location (optional)</label>
              <input style={styles.input} value={location} onChange={(e) => setLocation(e.target.value)} placeholder="e.g., Room 3.12" />
            </div>
          </div>

          <div style={styles.row2}>
            <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
              <label style={styles.label}>Start</label>
              <input style={styles.input} type="time" value={startTime} onChange={(e) => setStartTime(e.target.value)} />
            </div>
            <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
              <label style={styles.label}>End</label>
              <input style={styles.input} type="time" value={endTime} onChange={(e) => setEndTime(e.target.value)} />
            </div>
          </div>

          <div style={styles.row2}>
            <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
              <label style={styles.label}>Notify</label>
              <select style={styles.input} value={String(remindMinutes)} onChange={(e) => setRemindMinutes(Number(e.target.value))}>
                <option value="0">At start time</option>
                <option value="5">5 min before</option>
                <option value="10">10 min before</option>
                <option value="15">15 min before</option>
                <option value="30">30 min before</option>
                <option value="60">1 hour before</option>
              </select>
            </div>
            <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
              <label style={styles.label}>Notifications</label>
              <label style={{ display: "flex", alignItems: "center", gap: 10, fontSize: 12, color: "#111827", fontWeight: 800 }}>
                <input type="checkbox" checked={muted} onChange={(e) => setMuted(e.target.checked)} />
                Mute this event
              </label>
            </div>
          </div>

          <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
            <label style={styles.label}>Details (optional)</label>
            <textarea style={styles.textarea} value={description} onChange={(e) => setDescription(e.target.value)} placeholder="Add notes…" />
          </div>

          <div style={styles.btnRow}>
            <button type="button" style={styles.btn} onClick={submit}>
              {editingId ? "Update event" : "Save event"}
            </button>
            <button type="button" style={styles.btnGhost} onClick={() => resetFormForDay(selectedDay)}>
              New
            </button>
            <button type="button" style={styles.btnGhost} onClick={onClose}>
              Close
            </button>
          </div>

          {status ? <div style={{ fontSize: 12, fontWeight: 900, color: "#111827" }}>{status}</div> : null}

          <div>
            <p style={{ ...styles.formTitle, marginBottom: 8 }}>Events on {selectedDay.toLocaleDateString()}</p>
            <div style={styles.list}>
              {selectedEvents.length === 0 ? (
                <div style={{ fontSize: 12, color: "#6b7280" }}>No events yet. Click a day and save one.</div>
              ) : (
                selectedEvents.map((e) => {
                  const s = new Date(e.startISO);
                  const en = new Date(e.endISO);
                  const sStr = Number.isNaN(s.getTime()) ? "" : s.toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" });
                  const eStr = Number.isNaN(en.getTime()) ? "" : en.toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" });
                  return (
                    <div key={e.id} style={styles.listItem}>
                      <p style={styles.listTitle}>{e.title || "Untitled"}</p>
                      <p style={styles.listMeta}>
                        {sStr}–{eStr}
                        {e.location ? ` • ${e.location}` : ""}
                        {e.muted ? " • muted" : ""}
                        {typeof e.remindMinutes === "number" ? ` • notify ${e.remindMinutes}m` : ""}
                      </p>
                      {e.description ? <p style={styles.listMeta}>{e.description}</p> : null}
                      <div style={styles.miniRow}>
                        <button type="button" style={styles.miniBtn} onClick={() => editEvent(e)}>
                          Edit
                        </button>
                        <button type="button" style={styles.miniBtn} onClick={() => deleteEvent(e.id)}>
                          Delete
                        </button>
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
