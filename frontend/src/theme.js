// frontend/src/theme.js
export const theme = {
    colors: {
        primary: "#6200ea", // Deep Purple
        primaryLight: "#9d46ff", // Lighter Purple
        secondary: "#ffab00", // Amber A700
        secondaryLight: "#ffdd4b",
        bg: "#f8f9fa",
        surface: "#ffffff",
        text: "#202124",
        textSecondary: "#5f6368",
        border: "#dadce0",
        success: "#34a853",
        error: "#d93025",
    },
    fonts: {
        body: "'Roboto', 'Segoe UI', sans-serif",
        heading: "'Google Sans', 'Roboto', sans-serif",
    },
    shadows: {
        card: "0 1px 2px 0 rgba(60,64,67,0.3), 0 1px 3px 1px rgba(60,64,67,0.15)",
        cardHover: "0 1px 3px 0 rgba(60,64,67,0.3), 0 4px 8px 3px rgba(60,64,67,0.15)",
    },
    layout: {
        sidebarWidth: 250,
        headerHeight: 64,
    }
};

// Helper for inline styles
export const btnStyle = (type = "primary") => ({
    display: "inline-flex",
    alignItems: "center",
    justifyContent: "center",
    padding: "8px 16px",
    borderRadius: 4,
    border: "none",
    cursor: "pointer",
    fontSize: 14,
    fontWeight: 500,
    background: type === "primary" ? theme.colors.primary : "#fff",
    color: type === "primary" ? "#fff" : theme.colors.primary,
    border: type === "ghost" ? `1px solid ${theme.colors.border}` : "none",
    transition: "background 0.2s",
});
