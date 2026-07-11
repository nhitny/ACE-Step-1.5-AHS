import { useEffect, useState } from "react"
import { useRouter } from "next/router"
import Layout from "../components/Layout"
import Head from "next/head"

const API = process.env.NEXT_PUBLIC_API_URL || (typeof window !== "undefined" ? `http://${window.location.hostname}:9012` : "http://localhost:9012")

function toLocal(utcStr) {
  if (!utcStr) return "-"
  const d = new Date(utcStr.replace(" ", "T") + "Z")
  const y = d.getFullYear()
  const m = String(d.getMonth() + 1).padStart(2, "0")
  const day = String(d.getDate()).padStart(2, "0")
  const h = String(d.getHours()).padStart(2, "0")
  const min = String(d.getMinutes()).padStart(2, "0")
  const s = String(d.getSeconds()).padStart(2, "0")
  return `${y}-${m}-${day} ${h}:${min}:${s}`
}

export default function Jobs() {
  const router = useRouter()
  const [data, setData] = useState(null)
  const [token, setToken] = useState("")
  const [filters, setFilters] = useState({ name: "", date_from: "", date_to: "" })
  const [page, setPage] = useState(1)
  const [loaded, setLoaded] = useState(false)

  useEffect(() => {
    const t = localStorage.getItem("admin_token")
    if (!t) return window.location.href = `/`
    setToken(t)
  }, [])

  useEffect(() => {
    if (!token) return
    const params = new URLSearchParams({ page, limit: 20, sort: "desc" })
    for (const [k, v] of Object.entries(filters)) {
      if (v) params.set(k, v)
    }
    fetch(`${API}/api/dashboard/logs?${params}`, {
      headers: { Authorization: `Bearer ${token}` },
    }).then(r => r.json()).then(d => { setData(d); setLoaded(true) })
  }, [token, page, filters])

  useEffect(() => { setPage(1) }, [filters])

  const setFilter = (key, val) => setFilters(f => ({ ...f, [key]: val }))

  return (
    <Layout>
      <Head><title>Request Logs - Admin</title></Head>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", flexWrap: "wrap", gap: 12 }}>
        <div>
          <h1 style={{ fontSize: 22, fontWeight: 700, color: "#0f172a" }}>Request Logs</h1>
          <p style={{ color: "#64748b", fontSize: 13, marginTop: 2 }}>Detailed view of all API requests</p>
        </div>
        {data && <span style={{ color: "#64748b", fontSize: 13, background: "#fff", padding: "6px 14px", borderRadius: 6, border: "1px solid #e2e8f0" }}>{data.total} records</span>}
      </div>

      <div style={filterBarStyle}>
        <input placeholder="Search by student name..." value={filters.name}
          onChange={e => setFilter("name", e.target.value)} style={{ ...filterInputStyle, width: 220 }} />
        <input type="date" value={filters.date_from} onChange={e => setFilter("date_from", e.target.value)}
          style={{ ...filterInputStyle, width: 150 }} />
        <input type="date" value={filters.date_to} onChange={e => setFilter("date_to", e.target.value)}
          style={{ ...filterInputStyle, width: 150 }} />
        {(filters.name || filters.date_from || filters.date_to) && (
          <button onClick={() => setFilters({ name: "", date_from: "", date_to: "" })}
            style={clearBtnStyle}>Clear</button>
        )}
      </div>

      {!loaded ? (
        <div style={{ marginTop: 16, borderRadius: 8, border: "1px solid #e2e8f0", background: "#fff", overflow: "hidden" }}>
          {[1, 2, 3, 4, 5].map(i => (
            <div key={i} style={{ display: "flex", gap: 16, padding: "12px 14px", borderBottom: "1px solid #f1f5f9" }}>
              {[1, 2, 3, 4, 5].map(j => (
                <div key={j} style={{ height: 14, width: j === 2 ? 120 : 70, background: "#f1f5f9", borderRadius: 4 }} />
              ))}
            </div>
          ))}
        </div>
      ) : (
        <div style={{ marginTop: 16, overflowX: "auto", borderRadius: 8, border: "1px solid #e2e8f0", background: "#fff" }}>
          <table style={tableStyle}>
            <thead>
              <tr>
                <th style={{ ...thStyle, textAlign: "center", width: 50 }}>STT</th>
                <th style={{ ...thStyle, textAlign: "center", width: 70 }}>ID</th>
                <th style={{ ...thStyle, textAlign: "center", width: 80 }}>User ID</th>
                <th style={{ ...thStyle, textAlign: "center", width: 150 }}>Student</th>
                <th style={{ ...thStyle, textAlign: "center" }}>Class</th>
                <th style={{ ...thStyle, textAlign: "center" }}>School</th>
                <th style={{ ...thStyle, textAlign: "center" }}>Endpoint</th>
                <th style={{ ...thStyle, textAlign: "center", width: 70 }}>Method</th>
                <th style={{ ...thStyle, textAlign: "center" }}>IP</th>
                <th style={{ ...thStyle, textAlign: "center" }}>Time</th>
                <th style={{ ...thStyle, textAlign: "center", width: 80 }}>Duration</th>
              </tr>
            </thead>
            <tbody>
              {data?.data?.map((log, i) => {
                const s = log.student
                const limit = data.limit
                const stt = (page - 1) * limit + i + 1
                return (
                  <tr key={log.id} style={trStyle}>
                    <td style={{ ...tdStyle, fontSize: 12, color: "#64748b", textAlign: "center", width: 50 }}>{stt}</td>
                    <td style={{ ...tdStyle, fontWeight: 500, fontSize: 12, textAlign: "center", width: 70 }}>{log.id}</td>
                    <td style={{ ...tdStyle, fontWeight: 600 }}>{log.user_id}</td>
                    <td style={{ ...tdStyle, fontWeight: 500, fontSize: 13 }}>
                      {s?.full_name || <span style={{ color: "#94a3b8" }}>Unknown</span>}
                    </td>
                    <td style={{ ...tdStyle, fontSize: 13, color: "#64748b" }}>{s?.class_name || "-"}</td>
                    <td style={{ ...tdStyle, fontSize: 12, color: "#64748b", maxWidth: 180, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                      {s?.school || "-"}
                    </td>
                    <td style={{ ...tdStyle, fontFamily: "ui-monospace, SFMono-Regular, monospace", fontSize: 12 }}>{log.endpoint}</td>
                    <td style={{ ...tdStyle, fontSize: 12 }}>
                      <span style={{
                        background: log.method === "GET" ? "#eff6ff" : log.method === "POST" ? "#ecfdf5" : "#f8fafc",
                        color: log.method === "GET" ? "#2563eb" : log.method === "POST" ? "#059669" : "#475569",
                        padding: "2px 8px", borderRadius: 4, fontSize: 11, fontWeight: 600, fontFamily: "ui-monospace, SFMono-Regular, monospace",
                      }}>{log.method}</span>
                    </td>
                    <td style={{ ...tdStyle, fontSize: 12, color: "#64748b", fontFamily: "ui-monospace, SFMono-Regular, monospace" }}>{log.ip_address}</td>
                    <td style={{ ...tdStyle, fontSize: 12, color: "#64748b", whiteSpace: "nowrap" }}>{toLocal(log.created_at)}</td>
                    <td style={{ ...tdStyle, fontSize: 12, color: "#64748b", whiteSpace: "nowrap" }}>
                      {log.processing_time ? (
                        log.processing_time >= 60
                          ? `${Math.floor(log.processing_time / 60)}m ${log.processing_time % 60}s`
                          : `${log.processing_time}s`
                      ) : "-"}
                    </td>
                  </tr>
                )
              })}
              {data?.data?.length === 0 && (
                <tr><td colSpan={11} style={{ textAlign: "center", padding: "40px 16px", color: "#94a3b8", fontSize: 14 }}>No request logs found</td></tr>
              )}
            </tbody>
          </table>
        </div>
      )}

      {data && data.total > data.limit && (
        <div style={{ marginTop: 16, display: "flex", gap: 8, justifyContent: "center", alignItems: "center" }}>
          <button disabled={page <= 1} onClick={() => setPage(p => p - 1)} style={pageBtnStyle(page <= 1)}>
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><polyline points="15 18 9 12 15 6" /></svg>
            Previous
          </button>
          <span style={{ padding: "4px 16px", color: "#64748b", fontSize: 13 }}>
            Page {page} of {Math.ceil(data.total / data.limit)}
          </span>
          <button disabled={page * data.limit >= data.total} onClick={() => setPage(p => p + 1)} style={pageBtnStyle(page * data.limit >= data.total)}>
            Next
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><polyline points="9 18 15 12 9 6" /></svg>
          </button>
        </div>
      )}
    </Layout>
  )
}

const filterBarStyle = {
  display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center",
  padding: 12, background: "#fff", borderRadius: 8, border: "1px solid #e2e8f0",
  marginTop: 16,
}

const filterInputStyle = {
  background: "#f8fafc", color: "#0f172a", border: "1px solid #e2e8f0",
  padding: "8px 12px", borderRadius: 6, fontSize: 13, width: 170, outline: "none",
  transition: "border-color 0.15s, box-shadow 0.15s",
}

const clearBtnStyle = {
  background: "transparent", color: "#64748b", border: "1px solid #e2e8f0",
  padding: "7px 14px", borderRadius: 6, cursor: "pointer", fontSize: 12, fontWeight: 500,
}

const tableStyle = {
  width: "100%",
  borderCollapse: "collapse",
  fontSize: 14,
}

const thStyle = {
  textAlign: "center",
  padding: "10px 14px",
  background: "#f8fafc",
  color: "#475569",
  fontSize: 12,
  fontWeight: 600,
  borderBottom: "1px solid #e2e8f0",
  whiteSpace: "nowrap",
  position: "sticky",
  top: 0,
}

const tdStyle = {
  padding: "10px 14px",
  color: "#334155",
  fontSize: 13,
  textAlign: "center",
  borderBottom: "1px solid #f1f5f9",
}

const trStyle = {
  transition: "background 0.1s",
}

const pageBtnStyle = (disabled) => ({
  display: "inline-flex",
  alignItems: "center",
  gap: 4,
  background: "#fff",
  color: disabled ? "#cbd5e1" : "#1e293b",
  border: "1px solid #e2e8f0",
  padding: "7px 14px",
  borderRadius: 6,
  cursor: disabled ? "default" : "pointer",
  fontSize: 13,
  fontWeight: 500,
  transition: "border-color 0.15s, color 0.15s",
})
