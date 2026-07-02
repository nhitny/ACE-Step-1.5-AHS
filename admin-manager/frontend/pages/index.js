import { useState } from "react"

export default function Login() {
  const [username, setUsername] = useState("")
  const [password, setPassword] = useState("")
  const [error, setError] = useState("")

  const login = async (e) => {
    e.preventDefault()
    setError("")
    try {
      const res = await fetch("http://localhost:4000/api/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ username, password }),
      })
      const data = await res.json()
      if (!res.ok) return setError(data.error || "Login failed")
      localStorage.setItem("admin_token", data.token)
      localStorage.setItem("admin_username", data.username)
      window.location.href = "/dashboard"
    } catch {
      setError("Cannot connect to backend")
    }
  }

  return (
    <div style={containerStyle}>
      <form onSubmit={login} style={formStyle}>
        <h1 style={{ marginBottom: 4, color: "#1e293b" }}>Admin Login</h1>
        <p style={{ color: "#64748b", marginBottom: 24 }}>Music API Manager</p>
        {error && <p style={{ color: "#dc2626", marginBottom: 12, fontSize: 14 }}>{error}</p>}
        <input placeholder="Username" value={username} onChange={e => setUsername(e.target.value)}
          style={inputStyle} required />
        <input placeholder="Password" type="password" value={password} onChange={e => setPassword(e.target.value)}
          style={inputStyle} required />
        <button type="submit" style={submitStyle}>Login</button>
      </form>
    </div>
  )
}

const containerStyle = {
  minHeight: "100vh", display: "flex", alignItems: "center", justifyContent: "center",
  background: "#f1f5f9",
}
const formStyle = {
  background: "#fff", padding: "40px", borderRadius: 12,
  display: "flex", flexDirection: "column", width: 340,
  boxShadow: "0 4px 12px rgba(0,0,0,0.08)",
}
const inputStyle = {
  background: "#f8fafc", color: "#1e293b", border: "1px solid #e2e8f0",
  padding: "12px 16px", borderRadius: 6, marginBottom: 12, fontSize: 15, outline: "none",
}
const submitStyle = {
  background: "#2563eb", color: "#fff", border: "none",
  padding: "12px", borderRadius: 6, fontSize: 16, fontWeight: "bold", cursor: "pointer",
  marginTop: 4,
}
