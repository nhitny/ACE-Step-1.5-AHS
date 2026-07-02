import { useEffect, useState } from "react"

export default function Layout({ children }) {
  const [username, setUsername] = useState("")

  useEffect(() => {
    setUsername(localStorage.getItem("admin_username") || "")
  }, [])

  const logout = () => {
    localStorage.removeItem("admin_token")
    localStorage.removeItem("admin_username")
    window.location.href = "/"
  }

  return (
    <div>
      <nav style={navStyle}>
        <span style={{ fontWeight: "bold", fontSize: 18, color: "#fff" }}>Music Admin</span>
        <div style={{ display: "flex", gap: 16, alignItems: "center" }}>
          <a href="/dashboard" style={linkStyle}>Dashboard</a>
          <span style={{ color: "#94a3b8" }}>{username}</span>
          <button onClick={logout} style={btnStyle}>Logout</button>
        </div>
      </nav>
      <main style={{ padding: 24 }}>{children}</main>
    </div>
  )
}

const navStyle = {
  display: "flex", justifyContent: "space-between", alignItems: "center",
  padding: "12px 24px", background: "#1e293b", color: "#fff",
  boxShadow: "0 1px 3px rgba(0,0,0,0.1)",
}
const linkStyle = {
  color: "#cbd5e1", textDecoration: "none", fontWeight: 500,
}
const btnStyle = {
  background: "#ef4444", color: "#fff", border: "none",
  padding: "6px 14px", borderRadius: 4, cursor: "pointer", fontSize: 13,
}
