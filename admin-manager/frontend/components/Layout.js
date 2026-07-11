import { useEffect, useState } from "react"
import { useRouter } from "next/router"

const navItems = [
  { href: "/dashboard", label: "Dashboard" },
  { href: "/jobs", label: "Request Logs" },
]

export default function Layout({ children }) {
  const [username, setUsername] = useState("")
  const [mounted, setMounted] = useState(false)
  const router = useRouter()

  useEffect(() => {
    setMounted(true)
    setUsername(localStorage.getItem("admin_username") || "")
  }, [])

  const withBasePath = (path) => `${router.basePath || ""}${path}`

  const logout = () => {
    localStorage.removeItem("admin_token")
    localStorage.removeItem("admin_username")
    window.location.href = withBasePath("/")
  }

  const currentPath = mounted ? router.pathname : ""

  return (
    <div style={{ display: "flex", minHeight: "100vh" }}>
      <aside style={sidebarStyle}>
        <div style={brandStyle}>
          <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" style={{ marginRight: 10, flexShrink: 0 }}>
            <path d="M9 18V5l12-2v13" /><circle cx="6" cy="18" r="3" /><circle cx="18" cy="16" r="3" />
          </svg>
          <span style={{ fontWeight: 700, fontSize: 17, color: "#fff" }}>Admin Panel</span>
        </div>
        <nav style={{ display: "flex", flexDirection: "column", gap: 2, marginTop: 8 }}>
          {navItems.map(item => {
            const active = mounted && currentPath === item.href
            return (
              <a
                key={item.href}
                href={withBasePath(item.href)}
                style={active ? navActiveStyle : navLinkStyle}
              >
                {item.label}
              </a>
            )
          })}
        </nav>
        <div style={{ marginTop: "auto", borderTop: "1px solid #334155", paddingTop: 16 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 12, padding: "0 12px" }}>
            <div style={{
              width: 28, height: 28, borderRadius: "50%", background: "#475569",
              display: "flex", alignItems: "center", justifyContent: "center",
              color: "#cbd5e1", fontSize: 12, fontWeight: 600, flexShrink: 0,
            }}>
              {username ? username[0].toUpperCase() : "?"}
            </div>
            <span style={{ color: "#cbd5e1", fontSize: 13, fontWeight: 500, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
              {username || "Admin"}
            </span>
          </div>
          <button onClick={logout} style={logoutBtnStyle}>
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" style={{ marginRight: 6 }}>
              <path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4" /><polyline points="16 17 21 12 16 7" /><line x1="21" y1="12" x2="9" y2="12" />
            </svg>
            Logout
          </button>
        </div>
      </aside>
      <main style={mainStyle}>
        <div style={contentStyle}>{children}</div>
      </main>
    </div>
  )
}

const sidebarStyle = {
  width: 240,
  flexShrink: 0,
  background: "#0f172a",
  display: "flex",
  flexDirection: "column",
  padding: "20px 12px",
  position: "sticky",
  top: 0,
  height: "100vh",
}

const brandStyle = {
  display: "flex",
  alignItems: "center",
  padding: "4px 8px 16px",
  borderBottom: "1px solid #1e293b",
  marginBottom: 8,
}

const navLinkStyle = {
  display: "flex",
  alignItems: "center",
  padding: "10px 12px",
  borderRadius: 6,
  color: "#94a3b8",
  fontSize: 14,
  fontWeight: 500,
  textDecoration: "none",
  transition: "background 0.15s, color 0.15s",
}

const navActiveStyle = {
  ...navLinkStyle,
  background: "rgba(37, 99, 235, 0.15)",
  color: "#60a5fa",
}

const logoutBtnStyle = {
  display: "flex",
  alignItems: "center",
  justifyContent: "center",
  width: "100%",
  padding: "10px 12px",
  background: "transparent",
  color: "#94a3b8",
  border: "1px solid #334155",
  borderRadius: 6,
  cursor: "pointer",
  fontSize: 13,
  fontWeight: 500,
  transition: "background 0.15s, color 0.15s, border-color 0.15s",
}

const mainStyle = {
  flex: 1,
  minWidth: 0,
  background: "#f1f5f9",
}

const contentStyle = {
  padding: "28px 32px",
  maxWidth: 1400,
  margin: "0 auto",
}
