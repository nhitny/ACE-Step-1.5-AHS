import { useEffect, useState } from "react"
import Layout from "../components/Layout"

const API = typeof window !== "undefined" ? `http://${window.location.hostname}:4000` : "http://localhost:4000"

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
  const [data, setData] = useState(null)
  const [token, setToken] = useState("")
  const [filters, setFilters] = useState({ user_id: "", endpoint: "", date_from: "", date_to: "" })
  const [page, setPage] = useState(1)

  useEffect(() => {
    const t = localStorage.getItem("admin_token")
    if (!t) return window.location.href = "/"
    setToken(t)
  }, [])

  useEffect(() => {
    if (!token) return
    const params = new URLSearchParams({ page, limit: 50, sort: "desc" })
    for (const [k, v] of Object.entries(filters)) {
      if (v) params.set(k, v)
    }
    fetch(`${API}/api/dashboard/logs?${params}`, {
      headers: { Authorization: `Bearer ${token}` },
    }).then(r => r.json()).then(setData)
  }, [token, page, filters])

  useEffect(() => { setPage(1) }, [filters])

  const setFilter = (key, val) => setFilters(f => ({ ...f, [key]: val }))

  return (
    <Layout>
      <h1 style={{ color: "#1e293b", fontSize: 22 }}>Request Logs</h1>

      <div style={{ marginTop: 16, display: "flex", gap: 10, flexWrap: "wrap", alignItems: "center" }}>
        <input placeholder="User ID" value={filters.user_id}
          onChange={e => setFilter("user_id", e.target.value)} style={inputStyle} />
        <input placeholder="Endpoint" value={filters.endpoint}
          onChange={e => setFilter("endpoint", e.target.value)} style={inputStyle} />
        <input type="date" value={filters.date_from} onChange={e => setFilter("date_from", e.target.value)}
          style={{ ...inputStyle, width: 150 }} />
        <input type="date" value={filters.date_to} onChange={e => setFilter("date_to", e.target.value)}
          style={{ ...inputStyle, width: 150 }} />
        <span style={{ color: "#64748b", fontSize: 14 }}>Total: {data?.total ?? "..."}</span>
      </div>

      <div style={{ overflowX: "auto" }}>
        <table style={tableStyle}>
          <thead><tr>
            <th style={thStyle}>ID</th>
            <th style={thStyle}>User ID</th>
            <th style={thStyle}>Học sinh</th>
            <th style={thStyle}>Lớp</th>
            <th style={thStyle}>Trường</th>
            <th style={thStyle}>Endpoint</th>
            <th style={thStyle}>Method</th>
            <th style={thStyle}>IP</th>
            <th style={thStyle}>Thời gian</th>
            <th style={thStyle}>TG xử lý</th>
          </tr></thead>
          <tbody>
            {data?.data?.map((log, i) => {
              const s = log.student
              return (
                <tr key={log.id} style={i % 2 === 0 ? rowEven : rowOdd}>
                  <td style={tdStyle}>{log.id}</td>
                  <td style={tdStyle}><strong>{log.user_id}</strong></td>
                  <td style={{ ...tdStyle, fontSize: 13, fontWeight: 500 }}>
                    {s?.full_name || <span style={{ color: "#94a3b8" }}>Unknown</span>}
                  </td>
                  <td style={{ ...tdStyle, fontSize: 13, color: "#64748b" }}>{s?.class_name || "-"}</td>
                  <td style={{ ...tdStyle, fontSize: 12, color: "#64748b", maxWidth: 180, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                    {s?.school || "-"}
                  </td>
                  <td style={{ ...tdStyle, fontFamily: "monospace", fontSize: 12 }}>{log.endpoint}</td>
                  <td style={{ ...tdStyle, fontSize: 12 }}>{log.method}</td>
                  <td style={{ ...tdStyle, fontSize: 12, color: "#64748b" }}>{log.ip_address}</td>
                  <td style={{ ...tdStyle, fontSize: 12, color: "#64748b", whiteSpace: "nowrap" }}>{toLocal(log.created_at)}</td>
                  <td style={{ ...tdStyle, fontSize: 12, color: "#64748b", whiteSpace: "nowrap" }}>{log.processing_time ? (log.processing_time >= 60 ? `${Math.floor(log.processing_time / 60)}m ${log.processing_time % 60}s` : `${log.processing_time}s`) : "-"}</td>
                </tr>
              )
            })}
            {data?.data?.length === 0 && (
              <tr><td colSpan={10} style={{ textAlign: "center", padding: 32, color: "#94a3b8" }}>No logs found</td></tr>
            )}
          </tbody>
        </table>
      </div>

      {data && data.total > data.limit && (
        <div style={{ marginTop: 16, display: "flex", gap: 8, justifyContent: "center", alignItems: "center" }}>
          <button disabled={page <= 1} onClick={() => setPage(p => p - 1)} style={pageBtn}>Prev</button>
          <span style={{ padding: "6px 12px", color: "#64748b", fontSize: 14 }}>
            Page {page} / {Math.ceil(data.total / data.limit)}
          </span>
          <button disabled={page * data.limit >= data.total} onClick={() => setPage(p => p + 1)} style={pageBtn}>Next</button>
        </div>
      )}
    </Layout>
  )
}

const inputStyle = {
  background: "#fff", color: "#1e293b", border: "1px solid #e2e8f0",
  padding: "8px 12px", borderRadius: 6, fontSize: 13, width: 160, outline: "none",
}
const tableStyle = {
  width: "100%", borderCollapse: "collapse", marginTop: 12,
  borderRadius: 8, overflow: "hidden", border: "1px solid #e2e8f0",
  background: "#fff", fontSize: 14,
}
const thStyle = { textAlign: "left", padding: "8px 12px", background: "#f8fafc", color: "#475569", fontSize: 12, fontWeight: 600, borderBottom: "1px solid #e2e8f0" }
const tdStyle = { padding: "8px 12px", color: "#334155", borderBottom: "1px solid #f1f5f9" }
const rowEven = { background: "#fff" }
const rowOdd = { background: "#f8fafc" }
const pageBtn = {
  background: "#fff", color: "#1e293b", border: "1px solid #e2e8f0",
  padding: "6px 16px", borderRadius: 6, cursor: "pointer", fontSize: 13,
}
