import { useEffect, useState, useRef } from "react"
import Layout from "../components/Layout"

function apiBase() {
  return `http://${window.location.hostname}:4000`
}

function toLocal(utcStr) {
  if (!utcStr) return ""
  const d = new Date(utcStr.replace(" ", "T") + "Z")
  const y = d.getFullYear()
  const m = String(d.getMonth() + 1).padStart(2, "0")
  const day = String(d.getDate()).padStart(2, "0")
  const h = String(d.getHours()).padStart(2, "0")
  const min = String(d.getMinutes()).padStart(2, "0")
  const s = String(d.getSeconds()).padStart(2, "0")
  return `${y}-${m}-${day} ${h}:${min}:${s}`
}

export default function Dashboard() {
  const [stats, setStats] = useState(null)
  const [data, setData] = useState(null)
  const [token, setToken] = useState("")
  const [filters, setFilters] = useState({ user_id: "", endpoint: "", date_from: "", date_to: "" })
  const [page, setPage] = useState(1)
  const [detailId, setDetailId] = useState(null)
  const [detailJob, setDetailJob] = useState(null)
  const [syncing, setSyncing] = useState(false)
  const [syncMsg, setSyncMsg] = useState(null)
  const tokenRef = useRef("")
  const filtersRef = useRef(filters)
  const pageRef = useRef(page)
  const viewingDetail = useRef(false)

  useEffect(() => {
    const t = localStorage.getItem("admin_token")
    if (!t) return window.location.href = "/"
    setToken(t)
    tokenRef.current = t
  }, [])

  useEffect(() => { filtersRef.current = filters }, [filters])
  useEffect(() => { pageRef.current = page }, [page])
  useEffect(() => { viewingDetail.current = !!detailId }, [detailId])

  function loadStats() {
    const t = tokenRef.current
    if (!t) return
    fetch(`${apiBase()}/api/dashboard/stats`, {
      headers: { Authorization: `Bearer ${t}` },
    }).then(r => r.json()).then(setStats).catch(() => {})
  }

  function loadLogs() {
    const t = tokenRef.current
    if (!t) return
    const p = pageRef.current
    const f = filtersRef.current
    const params = new URLSearchParams({ page: p, limit: 50, sort: "desc" })
    for (const [k, v] of Object.entries(f)) {
      if (v) params.set(k, v)
    }
    fetch(`${apiBase()}/api/dashboard/logs?${params}`, {
      headers: { Authorization: `Bearer ${t}` },
    }).then(r => r.json()).then(setData).catch(() => {})
  }

  async function handleSync() {
    setSyncing(true)
    setSyncMsg(null)
    try {
      const res = await fetch(`${apiBase()}/api/sync-students`, {
        method: "POST",
        headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      })
      const data = await res.json()
      if (res.ok) {
        setSyncMsg({ type: "success", text: `Đã đồng bộ ${data.count} học sinh từ /summer` })
      } else {
        setSyncMsg({ type: "error", text: data.error || "Đồng bộ thất bại" })
      }
      loadStats()
      loadLogs()
    } catch (err) {
      setSyncMsg({ type: "error", text: "Lỗi kết nối đến server" })
    }
    setSyncing(false)
    setTimeout(() => setSyncMsg(null), 5000)
  }

  useEffect(() => { setPage(1) }, [filters])

  useEffect(() => {
    if (!token) return
    loadStats()
    loadLogs()
    const id = setInterval(() => {
      if (!viewingDetail.current) { loadStats(); loadLogs() }
    }, 5000)
    return () => clearInterval(id)
  }, [token, page, filters])

  useEffect(() => {
    if (!token || !detailId) return
    fetch(`${apiBase()}/api/jobs/${detailId}`, {
      headers: { Authorization: `Bearer ${token}` },
    }).then(r => r.json()).then(setDetailJob)
  }, [token, detailId])

  const setFilter = (key, val) => setFilters(f => ({ ...f, [key]: val }))

  function parseJSON(str) {
    try { return JSON.parse(str) } catch { return null }
  }

  if (detailId && detailJob) {
    const reqBody = parseJSON(detailJob.request_body) || {}
    const respBody = parseJSON(detailJob.response_body) || {}
    const errMsg = detailJob.error_message || respBody.error || ""
    const query = reqBody.caption || reqBody.query || reqBody.prompt || ""
    return (
      <Layout>
        <a href="#" onClick={(e) => { e.preventDefault(); setDetailId(null); setDetailJob(null) }}
           style={{ color: "#2563eb", textDecoration: "none", fontSize: 14 }}>&larr; Back to Dashboard</a>
        <h1 style={{ marginTop: 8, color: "#1e293b", fontSize: 22 }}>Job #{detailJob.id}</h1>
        <div style={gridStyle}>
          <div>
            <div style={{ color: "#64748b", fontSize: 12, fontWeight: 500 }}>User ID</div>
            <div style={{ fontSize: 15, fontWeight: "bold", color: "#1e293b" }}>{detailJob.user_id}</div>
          </div>
          <div>
            <div style={{ color: "#64748b", fontSize: 12, fontWeight: 500 }}>Học sinh</div>
            <div style={{ fontSize: 15, color: "#1e293b", fontWeight: 500 }}>{detailJob.student_name || <span style={{ color: "#94a3b8" }}>Unknown</span>}</div>
          </div>
          <div>
            <div style={{ color: "#64748b", fontSize: 12, fontWeight: 500 }}>Endpoint</div>
            <div style={{ fontSize: 15, color: "#1e293b" }}>{detailJob.endpoint}</div>
          </div>
          <div>
            <div style={{ color: "#64748b", fontSize: 12, fontWeight: 500 }}>Status</div>
            <div><span style={statusStyle(detailJob.status)}>{detailJob.status}</span></div>
          </div>
          <div>
            <div style={{ color: "#64748b", fontSize: 12, fontWeight: 500 }}>TG xử lý</div>
            <div style={{ fontSize: 15, color: "#1e293b" }}>{detailJob.processing_time ? `${detailJob.processing_time}s` : "-"}</div>
          </div>
          <div>
            <div style={{ color: "#64748b", fontSize: 12, fontWeight: 500 }}>Gửi lúc</div>
            <div style={{ fontSize: 14, color: "#1e293b" }}>{toLocal(detailJob.created_at)}</div>
          </div>
          <div>
            <div style={{ color: "#64748b", fontSize: 12, fontWeight: 500 }}>Hoàn thành</div>
            <div style={{ fontSize: 14, color: "#1e293b" }}>{toLocal(detailJob.finished_at) || <span style={{ color: "#94a3b8" }}>Đang xử lý</span>}</div>
          </div>
        </div>
        {query && (
          <div style={{ marginTop: 20, background: "#fff", padding: 16, borderRadius: 8, border: "1px solid #e2e8f0" }}>
            <div style={{ color: "#64748b", fontSize: 13, fontWeight: 500, marginBottom: 6 }}>Prompt / Câu lệnh</div>
            <div style={{ fontSize: 15, color: "#1e293b", lineHeight: 1.5 }}>{query}</div>
          </div>
        )}
        {errMsg && (
          <div style={{ marginTop: 16, background: "#fef2f2", padding: 14, borderRadius: 8, border: "1px solid #fecaca" }}>
            <div style={{ color: "#991b1b", fontSize: 13, fontWeight: 600, marginBottom: 4 }}>Lỗi</div>
            <div style={{ color: "#b91c1c", fontSize: 14 }}>{errMsg}</div>
          </div>
        )}
        <h2 style={{ marginTop: 24, color: "#1e293b", fontSize: 16 }}>Request Payload</h2>
        <pre style={preStyle}>{JSON.stringify(reqBody, null, 2)}</pre>
        <h2 style={{ marginTop: 24, color: "#1e293b", fontSize: 16 }}>Response Payload</h2>
        <pre style={preStyle}>{JSON.stringify(respBody, null, 2)}</pre>
      </Layout>
    )
  }

  return (
    <Layout>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
        <h1 style={{ color: "#1e293b", fontSize: 22 }}>Dashboard</h1>
        <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
          {syncMsg && (
            <span style={{
              padding: "6px 14px", borderRadius: 6, fontSize: 13, fontWeight: 500,
              background: syncMsg.type === "success" ? "#dcfce7" : "#fee2e2",
              color: syncMsg.type === "success" ? "#059669" : "#dc2626",
            }}>
              {syncMsg.text}
            </span>
          )}
          <button onClick={handleSync} disabled={syncing}
            style={{
              background: syncing ? "#94a3b8" : "#059669", color: "#fff", border: "none",
              padding: "8px 18px", borderRadius: 6, fontSize: 13, fontWeight: 600, cursor: syncing ? "default" : "pointer",
            }}>
            {syncing ? "Đang đồng bộ..." : "Sync from /summer"}
          </button>
        </div>
      </div>

      <div style={{ display: "flex", gap: 16, marginTop: 20, flexWrap: "wrap" }}>
        <Card label="Tổng request" value={stats?.total ?? "..."} color="#2563eb" />
        <Card label="Số học sinh" value={stats?.by_user?.length ?? "..."} color="#059669" />
        <Card label="Số endpoint" value={stats?.by_endpoint?.length ?? "..."} color="#7c3aed" />
      </div>

      <div style={{ marginTop: 24 }}>
        <h2 style={{ color: "#1e293b", fontSize: 16, marginBottom: 8 }}>Request Logs</h2>

        <div style={{ display: "flex", gap: 10, flexWrap: "wrap", alignItems: "center" }}>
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

        <div style={{ overflowX: "auto", marginTop: 8 }}>
          <table style={tableStyle}>
            <thead><tr>
              <th style={{ ...thStyle, width: 90 }}>Ngày</th>
              <th style={{ ...thStyle, width: 70 }}>Giờ</th>
              <th style={{ ...thStyle, width: 130 }}>Học sinh</th>
              <th style={{ ...thStyle, width: 70 }}>User ID</th>
              <th style={{ ...thStyle, width: 90 }}>Status</th>
              <th style={{ ...thStyle, width: 80 }}>TG xử lý</th>
              <th style={thStyle}>Lỗi</th>
            </tr></thead>
            <tbody>
              {data?.data?.map((log, i) => {
                const s = log.student
                const err = log.error_message || ""
                const local = log.created_at ? toLocal(log.created_at) : ""
                const datePart = local ? local.slice(0, 10) : "-"
                const timePart = local ? local.slice(11, 19) : "-"
                return (
                  <tr key={log.id} style={i % 2 === 0 ? rowEven : rowOdd}
                      onClick={() => setDetailId(log.id)}>
                    <td style={{ ...tdStyle, fontSize: 12, color: "#64748b", whiteSpace: "nowrap" }}>{datePart}</td>
                    <td style={{ ...tdStyle, fontSize: 12, color: "#64748b", whiteSpace: "nowrap" }}>{timePart}</td>
                    <td style={{ ...tdStyle, fontSize: 12, fontWeight: 500, cursor: "pointer", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", maxWidth: 130 }}>
                      {s?.full_name || <span style={{ color: "#94a3b8" }}>Unknown</span>}
                    </td>
                    <td style={{ ...tdStyle, fontSize: 12 }}>{log.user_id}</td>
                    <td style={tdStyle}><span style={statusStyle(log.status)}>{log.status}</span></td>
                    <td style={{ ...tdStyle, fontSize: 12, color: "#64748b", whiteSpace: "nowrap" }}>{log.processing_time ? (log.processing_time >= 60 ? `${Math.floor(log.processing_time / 60)}m ${log.processing_time % 60}s` : `${log.processing_time}s`) : "-"}</td>
                    <td style={{ ...tdStyle, fontSize: 12, color: err ? "#dc2626" : "#94a3b8", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", maxWidth: 400 }}
                        title={err || ""}>
                      {err ? err : <span style={{ color: "#e2e8f0" }}>-</span>}
                    </td>
                  </tr>
                )
              })}
              {data?.data?.length === 0 && (
                <tr><td colSpan={7} style={{ textAlign: "center", padding: 32, color: "#94a3b8" }}>No logs found</td></tr>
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
      </div>

      <div style={{ marginTop: 24, display: "flex", gap: 16, flexWrap: "wrap" }}>
        {stats?.by_user?.length > 0 && (
          <div style={{ flex: "1 1 400px", minWidth: 0 }}>
            <h2 style={{ color: "#1e293b", fontSize: 16, marginBottom: 8 }}>Thống kê theo học sinh</h2>
            <div style={{ overflowX: "auto" }}>
              <table style={tableStyle}>
                <thead><tr>
                  <th style={thStyle}>User ID</th>
                  <th style={thStyle}>Họ tên</th>
                  <th style={thStyle}>Lớp</th>
                  <th style={thStyle}>Request</th>
                </tr></thead>
                <tbody>
                  {stats.by_user.map((u, i) => {
                    const s = u.student
                    return (
                      <tr key={i} style={i % 2 === 0 ? rowEven : rowOdd}>
                        <td style={tdStyle}>{u.user_id}</td>
                        <td style={{ ...tdStyle, fontWeight: 500 }}>{s?.full_name || <span style={{ color: "#94a3b8" }}>Unknown</span>}</td>
                        <td style={{ ...tdStyle, fontSize: 13 }}>{s?.class_name || "-"}</td>
                        <td style={{ ...tdStyle, fontWeight: 600 }}>{u.count}</td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {stats?.by_endpoint?.length > 0 && (
          <div style={{ flex: "0 1 auto", minWidth: 200 }}>
            <h2 style={{ color: "#1e293b", fontSize: 16, marginBottom: 8 }}>Theo endpoint</h2>
            <table style={tableStyle}>
              <thead><tr>
                <th style={thStyle}>Endpoint</th>
                <th style={thStyle}>SL</th>
              </tr></thead>
              <tbody>
                {stats.by_endpoint.map((ep, i) => (
                  <tr key={i} style={i % 2 === 0 ? rowEven : rowOdd}>
                    <td style={{ ...tdStyle, fontFamily: "monospace", fontSize: 12 }}>{ep.endpoint}</td>
                    <td style={{ ...tdStyle, fontWeight: 600 }}>{ep.count}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </Layout>
  )
}

function Card({ label, value, color }) {
  return (
    <div style={{
      background: "#fff", padding: "20px 24px", borderRadius: 10, flex: "1 0 140px",
      border: "1px solid #e2e8f0", textAlign: "center", boxShadow: "0 1px 3px rgba(0,0,0,0.06)",
    }}>
      <div style={{ color: "#64748b", fontSize: 13, fontWeight: 500 }}>{label}</div>
      <div style={{ fontSize: 32, fontWeight: "bold", marginTop: 6, color }}>{value}</div>
    </div>
  )
}

const inputStyle = {
  background: "#fff", color: "#1e293b", border: "1px solid #e2e8f0",
  padding: "8px 12px", borderRadius: 6, fontSize: 13, width: 160, outline: "none",
}

const badgeStyle = {
  display: "inline-block", background: "#e0f2fe", color: "#0369a1",
  padding: "1px 6px", borderRadius: 8, fontSize: 10, fontWeight: 600,
  marginRight: 3, marginBottom: 2, whiteSpace: "nowrap",
}

const tableStyle = {
  width: "100%", borderCollapse: "collapse", marginTop: 12,
  borderRadius: 8, overflow: "hidden", border: "1px solid #e2e8f0",
  background: "#fff",
}
const thStyle = { textAlign: "left", padding: "10px 14px", background: "#f8fafc", color: "#475569", fontSize: 13, fontWeight: 600, borderBottom: "1px solid #e2e8f0" }
const tdStyle = { padding: "10px 14px", color: "#334155", fontSize: 14 }
const rowEven = { background: "#fff" }
const rowOdd = { background: "#f8fafc" }
const pageBtn = {
  background: "#fff", color: "#1e293b", border: "1px solid #e2e8f0",
  padding: "6px 16px", borderRadius: 6, cursor: "pointer", fontSize: 13,
}
const statusStyle = (s) => ({
  background: s === "SUCCESS" ? "#dcfce7" : s === "FAILED" ? "#fee2e2" : "#fef9c3",
  color: s === "SUCCESS" ? "#059669" : s === "FAILED" ? "#dc2626" : "#a16207",
  padding: "3px 10px", borderRadius: 12, fontSize: 12, fontWeight: 600,
})
const gridStyle = {
  display: "grid", gridTemplateColumns: "repeat(4, 1fr)", gap: 16,
  background: "#fff", padding: 20, borderRadius: 8, marginTop: 12,
  border: "1px solid #e2e8f0", boxShadow: "0 1px 3px rgba(0,0,0,0.06)",
}
const preStyle = {
  background: "#f8fafc", padding: 16, borderRadius: 8, overflow: "auto",
  fontSize: 13, maxHeight: 400, border: "1px solid #e2e8f0",
  whiteSpace: "pre-wrap", wordBreak: "break-word", color: "#334155",
  lineHeight: 1.5,
}
