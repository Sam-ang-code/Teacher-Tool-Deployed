import React, { useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { api } from "../api";
import { useClassroom } from "../context/ClassroomContext";
import { theme } from "../theme";

// Eddy Palette - Using theme colors plus some vibrant variations for cards if needed, 
// but let's stick closer to the theme or subtle variations.
// User wanted yellow, so let's make sure we use it.

const styles = {
    container: {
        minHeight: "100vh",
        background: theme.colors.bg,
        display: "flex",
        flexDirection: "column",
        fontFamily: theme.fonts.body,
    },
    topBar: {
        height: 64,
        borderBottom: `1px solid ${theme.colors.border}`,
        display: "flex",
        alignItems: "center",
        justifyContent: "space-between",
        padding: "0 24px",
        background: theme.colors.surface,
        boxShadow: "0 1px 4px rgba(0,0,0,0.05)",
    },
    logoRow: { display: "flex", alignItems: "center", gap: 12 },
    logoText: { fontSize: 24, color: theme.colors.primary, fontWeight: 700, margin: 0, fontFamily: theme.fonts.heading },

    iconBtn: {
        background: "transparent",
        border: "none",
        cursor: "pointer",
        padding: 8,
        borderRadius: "50%",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        color: theme.colors.textSecondary,
        transition: "background 0.2s",
    },
    plusIcon: { fontSize: 26, fontWeight: 300, color: theme.colors.primary }, // Purple plus

    content: {
        padding: 32,
        flex: 1,
        maxWidth: 1200,
        width: "100%",
        margin: "0 auto",
    },
    grid: {
        display: "grid",
        gridTemplateColumns: "repeat(auto-fill, minmax(300px, 1fr))",
        gap: 24,
    },
    card: {
        border: `1px solid ${theme.colors.border}`,
        borderRadius: 12,
        overflow: "hidden",
        display: "flex",
        flexDirection: "column",
        cursor: "pointer",
        transition: "all 0.2s",
        minHeight: 180,
        background: theme.colors.surface,
        textAlign: "left",
        position: "relative",
    },
    // We'll use a gradient banner with our theme colors
    cardBanner: {
        height: 80,
        background: `linear-gradient(135deg, ${theme.colors.primary} 0%, ${theme.colors.primaryLight} 100%)`,
        padding: "20px",
        color: "#fff",
    },
    cardTitle: {
        fontSize: 20,
        fontWeight: 600,
        margin: 0,
        overflow: "hidden",
        textOverflow: "ellipsis",
        whiteSpace: "nowrap",
        textShadow: "0 1px 2px rgba(0,0,0,0.1)",
    },
    cardBody: {
        padding: 20,
        flex: 1,
        display: "flex",
        flexDirection: "column",
        justifyContent: "space-between",
    },
    dateInfo: {
        fontSize: 12,
        color: theme.colors.textSecondary,
    },
    cardAction: {
        alignSelf: "flex-end",
        color: theme.colors.secondary, // Yellow text
        fontWeight: 700,
        fontSize: 13,
        textTransform: "uppercase",
        letterSpacing: "0.5px",
    },

    // Empty State
    emptyState: {
        textAlign: "center",
        marginTop: 80,
        color: theme.colors.textSecondary,
    },

    // Modal
    modalOverlay: {
        position: "fixed",
        inset: 0,
        background: "rgba(0,0,0,0.5)",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        zIndex: 999,
    },
    modal: {
        background: theme.colors.surface,
        borderRadius: 12,
        width: 400,
        maxWidth: "90%",
        padding: 24,
        boxShadow: "0 10px 30px rgba(0,0,0,0.2)",
    },
    modalTitle: { margin: "0 0 20px", fontSize: 20, color: theme.colors.text, fontWeight: 600 },
    input: {
        width: "100%",
        padding: "12px 14px",
        borderRadius: 6,
        border: `1px solid ${theme.colors.border}`,
        fontSize: 16,
        marginBottom: 24,
        boxSizing: "border-box",
        outlineColor: theme.colors.primary,
    },
    modalActions: { display: "flex", justifyContent: "flex-end", gap: 12 },
    textBtn: {
        background: "none",
        border: "none",
        color: theme.colors.textSecondary,
        fontWeight: 600,
        cursor: "pointer",
        padding: "8px 16px",
        borderRadius: 4,
    },
    // YELLOW BUTTON (Secondary)
    primaryBtn: {
        background: theme.colors.secondary, // YELLOW
        border: "none",
        color: "#000", // Black text on yellow for contrast
        fontWeight: 700,
        cursor: "pointer",
        padding: "10px 24px",
        borderRadius: 8,
        fontSize: 14,
    },

    loading: {
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        height: "100vh",
        color: theme.colors.textSecondary,
        fontFamily: theme.fonts.body,
    },
};

function ClassroomSelectionPage({ onLogout }) {
    const [classrooms, setClassrooms] = useState([]);
    const [loading, setLoading] = useState(true);
    const [showCreate, setShowCreate] = useState(false);
    const [newClassName, setNewClassName] = useState("");
    const [creating, setCreating] = useState(false);

    const navigate = useNavigate();
    const { setClassroom } = useClassroom();

    useEffect(() => {
        fetchClassrooms();
    }, []);

    const fetchClassrooms = async () => {
        try {
            setLoading(true);
            const res = await api.getClassrooms();
            setClassrooms(res.data);
        } catch (err) {
            console.error(err);
        } finally {
            setLoading(false);
        }
    };

    const handleSelectClassroom = (cls) => {
        setClassroom(cls);
        navigate("/dashboard");
    };

    const handleCreate = async (e) => {
        e.preventDefault();
        if (!newClassName.trim()) return;

        try {
            setCreating(true);
            const res = await api.createClassroom({ name: newClassName });
            // success
            setClassrooms([res.data, ...classrooms]); // Add to top
            setNewClassName("");
            setShowCreate(false);
        } catch (err) {
            alert("Failed to create class: " + (err.response?.data?.error || err.message));
        } finally {
            setCreating(false);
        }
    };

    if (loading) {
        return <div style={styles.loading}>Loading classrooms...</div>;
    }

    return (
        <div style={styles.container}>
            {/* Top Bar */}
            <header style={styles.topBar}>
                <div style={styles.logoRow}>
                    {/* REMOVED HAMBURGER MENU */}
                    <h1 style={styles.logoText}>Eddy</h1>
                </div>

                <div style={{ display: 'flex', gap: 16, alignItems: 'center' }}>
                    <button
                        style={styles.primaryBtn} // Yellow button
                        onClick={() => setShowCreate(true)}
                        title="Create class"
                    >
                        + Create Class
                    </button>
                    <button
                        onClick={onLogout}
                        style={{ ...styles.textBtn, fontSize: 14 }}
                    >
                        Logout
                    </button>
                </div>
            </header>

            {/* Main Content */}
            <main style={styles.content}>
                {classrooms.length === 0 ? (
                    <div style={styles.emptyState}>
                        <h2 style={{ fontWeight: 400, marginBottom: 16 }}>Welcome to Eddy</h2>
                        <p>You don't have any classes yet.</p>
                    </div>
                ) : (
                    <div style={styles.grid}>
                        {classrooms.map((cls, idx) => (
                            <div
                                key={cls._id}
                                style={styles.card}
                                onClick={() => handleSelectClassroom(cls)}
                                onMouseEnter={(e) => {
                                    e.currentTarget.style.transform = "translateY(-4px)";
                                    e.currentTarget.style.boxShadow = theme.shadows.cardHover;
                                    // Add yellow border on hover
                                    e.currentTarget.style.borderColor = theme.colors.secondary;
                                }}
                                onMouseLeave={(e) => {
                                    e.currentTarget.style.transform = "none";
                                    e.currentTarget.style.boxShadow = "none";
                                    e.currentTarget.style.borderColor = theme.colors.border;
                                }}
                            >
                                <div style={styles.cardBanner}>
                                    <h2 style={styles.cardTitle}>{cls.name}</h2>
                                    {/* REMOVED ELLIPSIS and SECTION */}
                                </div>

                                <div style={styles.cardBody}>
                                    <div style={styles.dateInfo}>Created {new Date(cls.createdAt).toLocaleDateString()}</div>
                                    <div style={styles.cardAction}>Open Class &rarr;</div>
                                </div>

                                {/* REMOVED FOLDER ICON FOOTER */}
                            </div>
                        ))}
                    </div>
                )}
            </main>

            {/* Create Modal */}
            {showCreate && (
                <div style={styles.modalOverlay}>
                    <div style={styles.modal}>
                        <h3 style={styles.modalTitle}>Create class</h3>
                        <form onSubmit={handleCreate}>
                            <input
                                autoFocus
                                style={styles.input}
                                placeholder="Class name (required)"
                                value={newClassName}
                                onChange={(e) => setNewClassName(e.target.value)}
                            />

                            <div style={styles.modalActions}>
                                <button
                                    type="button"
                                    style={styles.textBtn}
                                    onClick={() => setShowCreate(false)}
                                >
                                    Cancel
                                </button>
                                <button
                                    type="submit"
                                    style={styles.primaryBtn}
                                    disabled={!newClassName.trim() || creating}
                                >
                                    {creating ? "Creating..." : "Create"}
                                </button>
                            </div>
                        </form>
                    </div>
                </div>
            )}
        </div>
    );
}

export default ClassroomSelectionPage;
