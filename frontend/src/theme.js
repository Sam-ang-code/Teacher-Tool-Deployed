// frontend/src/theme.js

export const theme = {
    colors: {
        // Core palette from reference site
        bg: "#FFFDF5",              // Background
        text: "#372D06",            // Foreground / dark text
        surface: "#FFFEFA",         // Card / surfaces
        card: "#FFFEFA",

        primary: "#F5D528",         // Main yellow
        primaryLight: "#F5DE65",    // Yellow Medium
        secondary: "#FFF1D4",       // Light secondary
        muted: "#F9F3E6",

        // Blue tones for variety
        accent: "#D6E4FF",          // Blue Soft
        blueSoft: "#D6E4FF",
        lavender: "#D6D5FF",

        // Yellow gradients
        highlight: "#F5C904",       // Highlight
        yellowLight: "#FFF5D6",
        yellowMedium: "#F5DE65",
        yellowVibrant: "#F5CE28",
        yellowDeep: "#E8B80C",

        // Useful derived tokens
        textSecondary: "rgba(55,45,6,0.72)",
        textMuted: "rgba(55,45,6,0.55)",
        border: "rgba(55,45,6,0.12)",
        borderStrong: "rgba(55,45,6,0.18)",

        success: "#1A7F37",
        error: "#B42318",
    },

    fonts: {
        body: "'Roboto', 'Segoe UI', system-ui, sans-serif",
        heading: "'Google Sans', 'Roboto', system-ui, sans-serif",
    },

    shadows: {
        card: "0 10px 30px rgba(55,45,6,0.08)",
        cardHover: "0 14px 40px rgba(55,45,6,0.10)",
        soft: "0 10px 20px rgba(55,45,6,0.10)",
    },

    radius: {
        sm: 10,
        md: 14,
        lg: 18,
        pill: 999,
    },

    layout: {
        sidebarWidth: 280,
        headerHeight: 64,
    },
};

// Helper for inline styles (pill buttons)
export const btnStyle = (type = "primary", extra = {}) => {
    const base = {
        display: "inline-flex",
        alignItems: "center",
        justifyContent: "center",
        gap: 8,
        padding: "12px 18px",
        borderRadius: 999,              // pill
        border: "1px solid transparent",
        cursor: "pointer",
        fontSize: 14,
        fontWeight: 800,
        lineHeight: 1,
        userSelect: "none",
        transition: "transform 120ms ease, box-shadow 120ms ease, background 120ms ease, border-color 120ms ease, opacity 120ms ease",
        boxShadow: "0 10px 18px rgba(55,45,6,0.10)",
    };

    const variants = {
        primary: {
            background: "#F5D528",                // Yellow (like the reference site)
            color: "#372D06",                     // Black/dark text on yellow
        },
        blue: {
            background: "#D6E4FF",                // Blue Soft
            color: "#372D06",                     // Dark text
        },
        secondary: {
            background: theme.colors.secondary,   // #FFF1D4
            color: theme.colors.text,
            border: `1px solid ${theme.colors.border}`,
            boxShadow: "0 10px 16px rgba(55,45,6,0.06)",
        },
        ghost: {
            background: "transparent",
            color: theme.colors.text,
            border: "1px solid rgba(55,45,6,0.14)",
            boxShadow: "none",
        },
        danger: {
            background: "transparent",
            color: theme.colors.error,
            border: "1px solid rgba(180,35,24,0.25)",
            boxShadow: "none",
        },
    };

    return { ...base, ...(variants[type] || variants.primary), ...extra };
};

