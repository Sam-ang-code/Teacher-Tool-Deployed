import React, { useState } from "react";
import BlockGamePage from "../pages/BlockGamePage";
import { theme } from "../theme";

const styles = {
    overlay: {
        position: "fixed",
        bottom: 24,
        right: 24,
        zIndex: 9999,
        display: "flex",
        flexDirection: "column",
        alignItems: "flex-end",
    },
    trigger: {
        background: "#111827",
        color: "#fff",
        border: "none",
        width: 48,
        height: 48,
        borderRadius: 24,
        fontSize: 24,
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        cursor: "pointer",
        boxShadow: "0 4px 12px rgba(0,0,0,0.2)",
        transition: "transform 150ms",
    },
    triggerHover: {
        transform: "scale(1.05)",
    },
    window: {
        background: "#fff",
        border: `1px solid ${theme.colors.border}`,
        borderRadius: 16,
        boxShadow: "0 12px 32px rgba(0,0,0,0.2)",
        marginBottom: 16,
        width: 300,
        overflow: "hidden",
        animation: "popIn 200ms ease-out",
    },
    header: {
        display: "flex",
        justifyContent: "space-between",
        alignItems: "center",
        padding: "8px 12px",
        background: theme.colors.muted,
        borderBottom: `1px solid ${theme.colors.border}`,
    },
    headerTitle: {
        fontWeight: 700,
        fontSize: 14,
        color: theme.colors.text,
    },
    closeBtn: {
        border: "none",
        background: "transparent",
        cursor: "pointer",
        fontSize: 16,
        color: theme.colors.textSecondary,
        padding: 4,
    },
};

export default function GameOverlay({ open, onClose }) {
    if (!open) return null;

    return (
        <div style={styles.overlay}>
            <div style={styles.window}>
                <div style={styles.header}>
                    <span style={styles.headerTitle}>🧱 Block Game</span>
                    <button style={styles.closeBtn} onClick={onClose} title="Minimize">
                        ✕
                    </button>
                </div>
                <BlockGamePage isOverlay={true} />
            </div>
        </div>
    );
}
