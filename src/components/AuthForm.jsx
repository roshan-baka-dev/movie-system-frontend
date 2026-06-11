import React, { useState } from "react";
import { api } from "../api";
import { useNavigate } from "react-router-dom";
import { decodeJwtPayload } from "../utils/auth";

export default function AuthForm({ mode = "login" }) {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [err, setErr] = useState("");
  const [loading, setLoading] = useState(false);
  const navigate = useNavigate();

  async function handleSubmit(e) {
    e.preventDefault();
    setErr("");
    setLoading(true);
    try {
      const url = mode === "signup" ? "/auth/signup" : "/auth/token";
      const res = await api.post(url, { email, password });
      const token = res.data?.data?.accessToken;
      if (token) {
        const roleFromResponse =
          res.data?.data?.user?.role ||
          res.data?.data?.role ||
          res.data?.role ||
          res.data?.data?.userType ||
          res.data?.data?.user?.userType;

        const tokenPayload = decodeJwtPayload(token);
        const roleFromToken =
          tokenPayload?.role ||
          tokenPayload?.userRole ||
          (Array.isArray(tokenPayload?.roles) ? tokenPayload.roles[0] : "");

        const effectiveRole = roleFromResponse || roleFromToken;

        localStorage.setItem("accessToken", token);
        if (effectiveRole) {
          localStorage.setItem("userRole", String(effectiveRole).toLowerCase());
        } else {
          localStorage.removeItem("userRole");
        }
        window.dispatchEvent(new Event("auth"));
        navigate("/"); // redirect to upcoming movies route
      } else {
        setErr("No token received");
      }
    } catch (e) {
      setErr(e.response?.data?.error || "Login failed");
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="auth-form-container">
      <form className="auth-form-card" onSubmit={handleSubmit}>
        <h2>{mode === "signup" ? "Sign Up" : "Login"}</h2>
        <input
          type="email"
          placeholder="Email"
          value={email}
          autoComplete="username"
          onChange={e => setEmail(e.target.value)}
          required
        />
        <input
          type="password"
          placeholder="Password"
          value={password}
          autoComplete={mode === "signup" ? "new-password" : "current-password"}
          onChange={e => setPassword(e.target.value)}
          required
        />
        <button type="submit" disabled={loading}>
          {loading ? "Please wait..." : mode === "signup" ? "Sign Up" : "Login"}
        </button>
        {err && <div className="auth-error">{err}</div>}
      </form>
    </div>
  );
}