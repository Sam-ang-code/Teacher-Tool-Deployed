import React, { useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { api } from "../api";
import { useClassroom } from "../context/ClassroomContext";

// Google Classroom-ish Palette
const CLASS_COLORS = [
    "#1e8e3e", // Green
    "#f9ab00", // Yellow/Orange
    "#d93025", // Red
    "#1967d2", // Blue
    "#e37400", // Orange
    "#673ab7", // Deep Purple
    "#3f51b5", // Indigo
    "#0097a7", // Cyan
];

const styles = {
    container: {
        minHeight: "100vh",
        background: "#fff",
        display: "flex",
        flexDirection: "column",
        fontFamily: "'Roboto', 'Segoe UI', sans-serif",
    },
    topBar: {
        height: 64,
        borderBottom: "1px solid #e0e0e0",
        display: "flex",
        alignItems: "center",
        justifyContent: "space-between",
        padding: "0 24px",
        background: "#fff",
    },
    logoRow: { display: "flex", alignItems: "center", gap: 8 },
    logoText: { fontSize: 22, color: "#5f6368", fontWeight: 500, margin: 0 },
    hamburger: { fontSize: 24, color: "#5f6368", cursor: "pointer", marginRight: 16 },

    iconBtn: {
        background: "transparent",
        border: "none",
        cursor: "pointer",
        padding: 8,
        borderRadius: "50%",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
    },
    plusIcon: { fontSize: 24, color: "#5f6368" },

    content: {
        padding: 24,
        flex: 1,
        background: "#fff",
    },
    grid: {
        display: "grid",
        gridTemplateColumns: "repeat(auto-fill, minmax(300px, 1fr))",
        gap: 24,
    },
    card: {
        border: "1px solid #dadce0",
        borderRadius: 8,
        overflow: "hidden",
        display: "flex",
        flexDirection: "column",
        cursor: "pointer",
        transition: "box-shadow 0.2s",
        minHeight: 280,
        background: "#fff",
        textAlign: "left", // ensure text alignment
    },
    cardBanner: (idx) => ({
        height: 100,
        background: CLASS_COLORS[idx % CLASS_COLORS.length],
        padding: "16px 20px",
        color: "#fff",
        position: "relative",
    }),
    cardTitle: {
        fontSize: 22,
        fontWeight: 400,
        margin: 0,
        overflow: "hidden",
        textOverflow: "ellipsis",
        whiteSpace: "nowrap",
    },
    cardSection: {
        fontSize: 14,
        marginTop: 4,
        opacity: 0.9,
    },
    cardBody: {
        padding: 16,
        flex: 1,
        position: "relative",
    },
    teacherName: {
        fontSize: 12,
        color: "#5f6368",
        marginBottom: 8,
    },
    cardFooter: {
        padding: "8px 16px 16px",
        borderTop: "1px solid #dadce0",
        display: "flex",
        justifyContent: "flex-end",
        alignItems: "center",
        minHeight: 50,
    },
    openIcon: {
        fontSize: 20,
        color: "#5f6368",
    },

    // Empty State
    emptyState: {
        textAlign: "center",
        marginTop: 80,
        color: "#5f6368",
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
        background: "#fff",
        borderRadius: 8,
        width: 400,
        maxWidth: "90%",
        padding: 24,
        boxShadow: "0 4px 10px rgba(0,0,0,0.2)",
    },
    modalTitle: { margin: "0 0 16px", fontSize: 18, color: "#202124" },
    input: {
        width: "100%",
        padding: "12px 14px",
        borderRadius: 4,
        border: "1px solid #dadce0",
        fontSize: 16,
        marginBottom: 24,
        boxSizing: "border-box", // Critical for width: 100%
    },
    modalActions: { display: "flex", justifyContent: "flex-end", gap: 16 },
    textBtn: {
        background: "none",
        border: "none",
        color: "#5f6368",
        fontWeight: 500,
        cursor: "pointer",
        padding: "8px 12px",
        borderRadius: 4,
    },
    primaryBtn: {
        background: "none",
        border: "none",
        color: "#1a73e8",
        fontWeight: 500,
        cursor: "pointer",
        padding: "8px 12px",
        borderRadius: 4,
    },

    // Loading
    loading: {
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        height: "100vh",
        color: "#5f6368",
    },
};

function ClassroomSelectionPage({ onLogout }) {
    const [classrooms, setClassrooms] = useState([]);
    const [loading, setLoading] = useState(true);
    const [showCreate, setShowCreate] = useState(false);
    const [newClassName, setNewClassName] = useState("");
    const [creating, setCreating] = useState(false);

    // For visual variety, we can assign a random color index to each classroom based on its ID
    // but a simple modulo in map is easier and deterministic.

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
        return <div style={styles.loading}>Loading...</div>;
    }

    return (
        <div style={styles.container}>
            {/* Top Bar */}
            <header style={styles.topBar}>
                <div style={styles.logoRow}>
                    <div style={styles.hamburger} title="Menu">
                        &#9776;
                    </div>
                    {/* Simple logo text */}
                    <h1 style={styles.logoText}>Momo Classroom</h1>
                </div>

                <div style={{ display: 'flex', gap: 16, alignItems: 'center' }}>
                    <button
                        style={styles.iconBtn}
                        onClick={() => setShowCreate(true)}
                        title="Create class"
                    >
                        <span style={styles.plusIcon}>+</span>
                    </button>
                    <button
                        onClick={onLogout}
                        style={{ ...styles.textBtn, fontSize: 14 }}
                    >
                        Logout
                    </button>
                    {/* Profile Circle Placeholder */}
                    <div style={{ width: 32, height: 32, borderRadius: '50%', background: '#ff5722', color: '#fff', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 14, fontWeight: 'bold' }}>
                        T
                    </div>
                </div>
            </header>

            {/* Main Content */}
            <main style={styles.content}>
                {classrooms.length === 0 ? (
                    <div style={styles.emptyState}>
                        <h2>No classes yet</h2>
                        <p>Click the <strong>+</strong> button at the top right to create your first class.</p>
                    </div>
                ) : (
                    <div style={styles.grid}>
                        {classrooms.map((cls, idx) => (
                            <div
                                key={cls._id}
                                style={styles.card}
                                onClick={() => handleSelectClassroom(cls)}
                                onMouseEnter={(e) => { e.currentTarget.style.boxShadow = "0 2px 8px rgba(0,0,0,0.2)"; }}
                                onMouseLeave={(e) => { e.currentTarget.style.boxShadow = "none"; }}
                            >
                                <div style={styles.cardBanner(idx)}>
                                    <div style={{ position: 'absolute', top: 12, right: 12, color: '#fff', cursor: 'default' }}>
                                        &#8942; {/* Vertical Ellipsis */}
                                    </div>
                                    <h2 style={styles.cardTitle}>{cls.name}</h2>
                                    <div style={styles.cardSection}>Section 1</div>
                                </div>

                                <div style={styles.cardBody}>
                                    {/* Since we don't have teacher name in classroom object, we assume "Me" or blank */}
                                    <div style={styles.teacherName}>Created {new Date(cls.createdAt).toLocaleDateString()}</div>
                                </div>

                                <div style={styles.cardFooter}>
                                    {/* Folder icon placeholder */}
                                    <div style={{ padding: 8, borderRadius: '50%', cursor: 'pointer', color: '#5f6368' }} title="Open gradebook">
                                        &#128193;
                                    </div>
                                </div>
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
                            {/* Could add section, subject, room inputs here if model supported it */}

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
