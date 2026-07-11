import { useState } from "react"
import Head from "next/head"
import { useRouter } from "next/router"

export default function Login() {
  const [username, setUsername] = useState("")
  const [password, setPassword] = useState("")
  const [error, setError] = useState("")
  const [loading, setLoading] = useState(false)
  const router = useRouter()

  const API = process.env.NEXT_PUBLIC_API_URL || (typeof window !== "undefined" ? `http://${window.location.hostname}:9012` : "http://localhost:9012")

  const login = async (e) => {
    e.preventDefault()
    setError("")
    setLoading(true)
    try {
      const res = await fetch(`${API}/api/login`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ username, password }),
      })
      const data = await res.json()
      if (!res.ok) {
        setError(data.error || "Login failed")
        setLoading(false)
        return
      }
      localStorage.setItem("admin_token", data.token)
      localStorage.setItem("admin_username", data.username)
      window.location.href = `${router.basePath || ""}/dashboard`
    } catch {
      setError("Cannot connect to backend")
      setLoading(false)
    }
  }

  return (
    <>
      <Head><title>Admin Login</title></Head>
      <div style={containerStyle}>
        <div style={bgCircle1} />
        <div style={bgCircle2} />
        <form onSubmit={login} style={formStyle}>
          <div style={iconWrap}>
            <svg width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="#fff" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <path d="M9 18V5l12-2v13" /><circle cx="6" cy="18" r="3" /><circle cx="18" cy="16" r="3" />
            </svg>
          </div>
          <h1 style={{ fontSize: 20, fontWeight: 700, color: "#0f172a", textAlign: "center" }}>Admin Login</h1>
          <p style={{ color: "#64748b", fontSize: 14, textAlign: "center", marginBottom: 28 }}>Music API Management</p>

          {error && (
            <div style={errorBoxStyle}>
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#dc2626" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" style={{ flexShrink: 0, marginTop: 1 }}>
                <circle cx="12" cy="12" r="10" /><line x1="15" y1="9" x2="9" y2="15" /><line x1="9" y1="9" x2="15" y2="15" />
              </svg>
              <span>{error}</span>
            </div>
          )}

          <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
            <label style={labelStyle}>Username</label>
            <input
              placeholder="Enter your username"
              value={username}
              onChange={e => setUsername(e.target.value)}
              style={inputStyle}
              required
              autoFocus
            />
          </div>

          <div style={{ display: "flex", flexDirection: "column", gap: 4, marginTop: 16 }}>
            <label style={labelStyle}>Password</label>
            <input
              placeholder="Enter your password"
              type="password"
              value={password}
              onChange={e => setPassword(e.target.value)}
              style={inputStyle}
              required
            />
          </div>

          <button type="submit" disabled={loading} style={loading ? { ...submitStyle, opacity: 0.6, cursor: "default" } : submitStyle}>
            {loading ? (
              <span style={{ display: "flex", alignItems: "center", justifyContent: "center", gap: 8 }}>
                <span style={spinnerStyle} />
                Signing in...
              </span>
            ) : "Sign in"}
          </button>
        </form>
      </div>
    </>
  )
}

const containerStyle = {
  minHeight: "100vh",
  display: "flex",
  alignItems: "center",
  justifyContent: "center",
  background: "linear-gradient(135deg, #0f172a 0%, #1e293b 50%, #0f172a 100%)",
  position: "relative",
  overflow: "hidden",
}

const bgCircle1 = {
  position: "absolute",
  width: 400,
  height: 400,
  borderRadius: "50%",
  background: "radial-gradient(circle, rgba(37,99,235,0.12) 0%, transparent 70%)",
  top: -100,
  right: -100,
}

const bgCircle2 = {
  position: "absolute",
  width: 300,
  height: 300,
  borderRadius: "50%",
  background: "radial-gradient(circle, rgba(5,150,105,0.08) 0%, transparent 70%)",
  bottom: -80,
  left: -80,
}

const formStyle = {
  background: "#fff",
  padding: "36px 32px 32px",
  borderRadius: 12,
  display: "flex",
  flexDirection: "column",
  width: 360,
  boxShadow: "0 20px 60px rgba(0,0,0,0.3)",
  position: "relative",
}

const iconWrap = {
  width: 52,
  height: 52,
  borderRadius: 12,
  background: "linear-gradient(135deg, #2563eb, #1d4ed8)",
  display: "flex",
  alignItems: "center",
  justifyContent: "center",
  margin: "0 auto 16px",
}

const labelStyle = {
  color: "#475569",
  fontSize: 13,
  fontWeight: 600,
}

const inputStyle = {
  background: "#f8fafc",
  color: "#0f172a",
  border: "1px solid #e2e8f0",
  padding: "11px 14px",
  borderRadius: 8,
  fontSize: 14,
  outline: "none",
  transition: "border-color 0.15s, box-shadow 0.15s",
}

const submitStyle = {
  background: "#2563eb",
  color: "#fff",
  border: "none",
  padding: "11px",
  borderRadius: 8,
  fontSize: 15,
  fontWeight: 600,
  cursor: "pointer",
  marginTop: 24,
  transition: "background 0.15s",
}

const errorBoxStyle = {
  display: "flex",
  alignItems: "flex-start",
  gap: 8,
  background: "#fef2f2",
  border: "1px solid #fecaca",
  borderRadius: 8,
  padding: "10px 14px",
  marginBottom: 16,
  color: "#b91c1c",
  fontSize: 13,
  lineHeight: 1.4,
}

const spinnerStyle = {
  width: 14,
  height: 14,
  border: "2px solid rgba(255,255,255,0.3)",
  borderTopColor: "#fff",
  borderRadius: "50%",
  animation: "spin 0.6s linear infinite",
}
