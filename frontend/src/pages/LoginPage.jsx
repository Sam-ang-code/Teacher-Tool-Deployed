import React, { useState } from "react";
import { api } from "../api.js";

export default function LoginPage({ onLogin }) {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [name, setName] = useState("");
  const [error, setError] = useState("");
  const [isSignup, setIsSignup] = useState(false);

  async function handleSubmit(e) {
    e.preventDefault();
    setError("");

    try {
      if (isSignup) {
        await api.signup(email, password, name);
        alert("Account created. You can now log in.");
        setIsSignup(false);
        return;
      }

      const res = await api.login(email, password);
      onLogin(res.data.token);
    } catch (err) {
      setError(err.response?.data?.error || "Login failed");
    }
  }

  return (
    <div style={{ maxWidth: 400, margin: "80px auto" }}>
      <h2>Momo Teacher Assistant</h2>

      <form onSubmit={handleSubmit}>
        {isSignup && (
          <div>
            <label>Name</label>
            <input
              value={name}
              onChange={(e) => setName(e.target.value)}
              required
            />
          </div>
        )}

        <div style={{ marginTop: 8 }}>
          <label>Email</label>
          <input
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            required
          />
        </div>

        <div style={{ marginTop: 8 }}>
          <label>Password</label>
          <input
            type="password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            required
          />
        </div>

        {error && <p style={{ color: "red" }}>{error}</p>}

        <button type="submit" style={{ marginTop: 16 }}>
          {isSignup ? "Create account" : "Log in"}
        </button>
      </form>

      <div style={{ marginTop: 12 }}>
        <button
          onClick={() => {
            setIsSignup(!isSignup);
            setError("");
          }}
          style={{ fontSize: 12 }}
        >
          {isSignup
            ? "Already have an account? Log in"
            : "No account? Create one"}
        </button>
      </div>
    </div>
  );
}
