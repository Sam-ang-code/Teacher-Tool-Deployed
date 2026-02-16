import React, { useState, useRef, useEffect } from "react";
import { useTask } from "../context/TaskContext.jsx";
import { theme, btnStyle } from "../theme";

// ── Styles ────────────────────────────────────────────────────────────

const styles = {
    wrapper: {
        position: "relative",
        display: "inline-flex",
    },

    bellBtn: {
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
        position: "relative",
        transition: "background 140ms ease",
    },

    badge: {
        position: "absolute",
        top: -4,
        right: -4,
        minWidth: 20,
        height: 20,
        borderRadius: 999,
        background: theme.colors.primary,
        color: "#fff",
        fontSize: 11,
        fontWeight: 800,
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        padding: "0 5px",
        boxShadow: "0 2px 6px rgba(0,0,0,0.2)",
    },

    // Spinning ring for running indicator on bell
    bellRunning: {
        position: "absolute",
        inset: -3,
        borderRadius: 999,
        border: `2px solid transparent`,
        borderTopColor: theme.colors.primary,
        animation: "bellSpin 1s linear infinite",
    },

    panel: {
        position: "absolute",
        top: "calc(100% + 10px)",
        right: 0,
        width: 380,
        maxHeight: 420,
        overflowY: "auto",
        background: theme.colors.surface,
        border: `1px solid ${theme.colors.border}`,
        borderRadius: 16,
        boxShadow: "0 16px 40px rgba(55,45,6,0.15)",
        zIndex: 9999,
        padding: 0,
    },

    panelHeader: {
        display: "flex",
        alignItems: "center",
        justifyContent: "space-between",
        padding: "16px 18px 12px",
        borderBottom: `1px solid ${theme.colors.border}`,
    },

    panelTitle: {
        margin: 0,
        fontSize: 15,
        fontWeight: 800,
        color: theme.colors.text,
    },

    clearBtn: {
        ...btnStyle("ghost"),
        padding: "6px 12px",
        fontSize: 12,
    },

    empty: {
        padding: 32,
        textAlign: "center",
        color: theme.colors.textSecondary,
        fontSize: 14,
    },

    taskItem: {
        display: "flex",
        alignItems: "flex-start",
        gap: 12,
        padding: "14px 18px",
        borderBottom: `1px solid ${theme.colors.border}`,
        transition: "background 100ms ease",
    },

    statusDot: (status) => ({
        width: 10,
        height: 10,
        borderRadius: 999,
        marginTop: 5,
        flexShrink: 0,
        background:
            status === "running"
                ? theme.colors.primary
                : status === "success"
                    ? theme.colors.success
                    : theme.colors.error,
        boxShadow:
            status === "running"
                ? `0 0 8px ${theme.colors.primary}60`
                : "none",
        animation: status === "running" ? "dotPulse 1.4s infinite ease-in-out" : "none",
    }),

    taskContent: {
        flex: 1,
        minWidth: 0,
    },

    taskTitle: {
        fontSize: 13,
        fontWeight: 700,
        color: theme.colors.text,
        marginBottom: 2,
        whiteSpace: "nowrap",
        overflow: "hidden",
        textOverflow: "ellipsis",
    },

    taskMessage: {
        fontSize: 12,
        color: theme.colors.textSecondary,
        lineHeight: 1.4,
    },

    taskTime: {
        fontSize: 11,
        color: theme.colors.textSecondary,
        marginTop: 4,
        opacity: 0.7,
    },

    dismissBtn: {
        background: "none",
        border: "none",
        cursor: "pointer",
        color: theme.colors.textSecondary,
        fontSize: 16,
        padding: 4,
        opacity: 0.6,
        flexShrink: 0,
    },

    spinner: {
        width: 14,
        height: 14,
        border: `2px solid ${theme.colors.border}`,
        borderTopColor: theme.colors.primary,
        borderRadius: 999,
        animation: "bellSpin 0.8s linear infinite",
        flexShrink: 0,
        marginTop: 3,
    },
};

// ── Inject keyframes once ─────────────────────────────────────────────

let injected = false;
function injectKeyframes() {
    if (injected || typeof document === "undefined") return;
    injected = true;
    const sheet = document.createElement("style");
    sheet.textContent = `
    @keyframes bellSpin {
      to { transform: rotate(360deg); }
    }
    @keyframes dotPulse {
      0%, 100% { opacity: 1; transform: scale(1); }
      50% { opacity: 0.5; transform: scale(0.8); }
    }
  `;
    document.head.appendChild(sheet);
}

// ── Helpers ────────────────────────────────────────────────────────────

function timeAgo(ts) {
    if (!ts) return "";
    const diff = Math.max(0, Date.now() - ts);
    const sec = Math.floor(diff / 1000);
    if (sec < 60) return "just now";
    const min = Math.floor(sec / 60);
    if (min < 60) return `${min}m ago`;
    const hr = Math.floor(min / 60);
    if (hr < 24) return `${hr}h ago`;
    return `${Math.floor(hr / 24)}d ago`;
}

// ── Component ─────────────────────────────────────────────────────────

export default function NotificationBell() {
    const { tasks, dismissTask, clearCompleted, markAllSeen } = useTask();
    const [open, setOpen] = useState(false);
    const wrapperRef = useRef(null);

    useEffect(() => {
        injectKeyframes();
    }, []);

    // Close panel on outside click
    useEffect(() => {
        if (!open) return;
        function handleClick(e) {
            if (wrapperRef.current && !wrapperRef.current.contains(e.target)) {
                setOpen(false);
            }
        }
        document.addEventListener("mousedown", handleClick);
        return () => document.removeEventListener("mousedown", handleClick);
    }, [open]);

    const runningCount = tasks.filter((t) => t.status === "running").length;
    const unseenCount = tasks.filter(
        (t) => !t.seen && t.status !== "running"
    ).length;
    const badgeCount = unseenCount + runningCount;
    const completedExist = tasks.some((t) => t.status !== "running");

    function handleToggle() {
        if (!open) {
            markAllSeen();
        }
        setOpen((o) => !o);
    }

    return (
        <div style={styles.wrapper} ref={wrapperRef}>
            <button
                type="button"
                aria-label="Notifications"
                title="Notifications"
                style={{
                    ...styles.bellBtn,
                    ...(runningCount > 0 ? { background: theme.colors.muted } : {}),
                }}
                onClick={handleToggle}
            >
                {runningCount > 0 && <div style={styles.bellRunning} />}
                🔔
                {badgeCount > 0 && <span style={styles.badge}>{badgeCount}</span>}
            </button>

            {open && (
                <div style={styles.panel}>
                    <div style={styles.panelHeader}>
                        <h3 style={styles.panelTitle}>Notifications</h3>
                        {completedExist && (
                            <button
                                style={styles.clearBtn}
                                onClick={() => clearCompleted()}
                            >
                                Clear completed
                            </button>
                        )}
                    </div>

                    {tasks.length === 0 ? (
                        <div style={styles.empty}>No notifications</div>
                    ) : (
                        tasks.map((task) => (
                            <div key={task.id} style={styles.taskItem}>
                                {task.status === "running" ? (
                                    <div style={styles.spinner} />
                                ) : (
                                    <div style={styles.statusDot(task.status)} />
                                )}

                                <div style={styles.taskContent}>
                                    <div style={styles.taskTitle}>{task.title}</div>
                                    <div style={styles.taskMessage}>{task.message}</div>
                                    <div style={styles.taskTime}>
                                        {task.status === "running"
                                            ? `Started ${timeAgo(task.createdAt)}`
                                            : timeAgo(task.completedAt)}
                                    </div>
                                </div>

                                {task.status !== "running" && (
                                    <button
                                        style={styles.dismissBtn}
                                        onClick={() => dismissTask(task.id)}
                                        title="Dismiss"
                                    >
                                        ×
                                    </button>
                                )}
                            </div>
                        ))
                    )}
                </div>
            )}
        </div>
    );
}
