import React, { useState } from "react";
import { api } from "../api.js";
import { theme, btnStyle } from "../theme";

const styles = {
  container: {
    minHeight: "100vh",
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    background: theme.colors.bg,
    fontFamily: theme.fonts.body,
  },
  card: {
    width: "100%",
    maxWidth: 400,
    background: theme.colors.surface,
    padding: 32,
    borderRadius: 16,
    boxShadow: theme.shadows.card,
    border: `1px solid ${theme.colors.border}`,
    textAlign: "center",
  },
  title: {
    margin: "0 0 24px",
    fontSize: 28,
    fontWeight: 700,
    color: theme.colors.primary,
    fontFamily: theme.fonts.heading,
  },
  inputGroup: { marginBottom: 16, textAlign: "left" },
  label: { display: "block", marginBottom: 6, fontSize: 13, fontWeight: 600, color: theme.colors.textSecondary },
  input: {
    width: "100%",
    padding: "12px",
    borderRadius: 8,
    border: `1px solid ${theme.colors.border}`,
    fontSize: 15,
    outlineColor: theme.colors.primary,
    boxSizing: "border-box",
  },
  submitBtn: {
    ...btnStyle("primary"),
    width: "100%",
    padding: "12px",
    fontSize: 16,
    marginTop: 8,

  },
  toggleBtn: {
    background: "none",
    border: "none",
    color: theme.colors.primary,
    fontWeight: 600,
    fontSize: 14,
    cursor: "pointer",
    marginTop: 16,
    textDecoration: "underline",
  },
  error: {
    color: theme.colors.error,
    background: "#fdecea",
    padding: "10px",
    borderRadius: 8,
    marginBottom: 16,
    fontSize: 14,
  }
};

export default function LoginPage({ onLogin }) {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [name, setName] = useState("");
  const [error, setError] = useState("");
  const [isSignup, setIsSignup] = useState(false);
  const [loading, setLoading] = useState(false);

  async function handleSubmit(e) {
    e.preventDefault();
    setError("");
    setLoading(true);

    try {
      if (isSignup) {
        await api.signup(email, password, name);
        alert("Account created. You can now log in.");
        setIsSignup(false);
        setLoading(false);
        return;
      }

      const res = await api.login(email, password);
      onLogin(res.data.token);
    } catch (err) {
      setError(err.response?.data?.error || "Login failed");
      setLoading(false);
    }
  }

  return (
    <div style={styles.container}>
      <div style={styles.card}>
        <h1 style={styles.title}>Eddy</h1>

        <form onSubmit={handleSubmit}>
          {isSignup && (
            <div style={styles.inputGroup}>
              <label style={styles.label}>Name</label>
              <input
                style={styles.input}
                value={name}
                onChange={(e) => setName(e.target.value)}
                required
                placeholder="Your full name"
              />
            </div>
          )}

          <div style={styles.inputGroup}>
            <label style={styles.label}>Email</label>
            <input
              style={styles.input}
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              required
              placeholder="name@school.edu"
            />
          </div>

          <div style={styles.inputGroup}>
            <label style={styles.label}>Password</label>
            <input
              style={styles.input}
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              required
              placeholder="••••••••"
            />
          </div>

          {error && <div style={styles.error}>{error}</div>}

          <button type="submit" style={styles.submitBtn} disabled={loading}>
            {loading ? "Please wait..." : (isSignup ? "Create Account" : "Log In")}
          </button>
        </form>

        <button
          onClick={() => {
            setIsSignup(!isSignup);
            setError("");
          }}
          style={styles.toggleBtn}
        >
          {isSignup
            ? "Already have an account? Log in"
            : "No account? Create one"}
        </button>
      </div>
    </div>
  );
}
