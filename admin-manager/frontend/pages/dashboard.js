import { useEffect, useState, useRef } from "react"
import { useRouter } from "next/router"
import Layout from "../components/Layout"
import Head from "next/head"

function apiBase() {
  return process.env.NEXT_PUBLIC_API_URL || "https://api.siu.edu.vn/ai-agent-generate-music/admin"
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

const statusColors = {
  SUCCESS: { bg: "#dcfce7", text: "#059669" },
  FAILED: { bg: "#fee2e2", text: "#dc2626" },
  PENDING: { bg: "#fef9c3", text: "#a16207" },
}

function StatusBadge({ status }) {
  const c = statusColors[status] || { bg: "#f1f5f9", text: "#64748b" }
  return (
    <span style={{
      display: "inline-flex", alignItems: "center", gap: 4,
      background: c.bg, color: c.text,
      padding: "2px 10px", borderRadius: 100, fontSize: 12, fontWeight: 600, whiteSpace: "nowrap",
    }}>
      <span style={{ width: 6, height: 6, borderRadius: "50%", background: c.text, flexShrink: 0 }} />
      {status}
    </span>
  )
}

function formatDuration(seconds) {
  if (seconds == null) return "-"
  if (seconds >= 60) return `${Math.floor(seconds / 60)}m ${seconds % 60}s`
  return `${seconds}s`
}

export default function Dashboard() {
  const router = useRouter()
  const [stats, setStats] = useState(null)
  const [data, setData] = useState(null)
  const [token, setToken] = useState("")
  const [filters, setFilters] = useState({ name: "", date_from: "", date_to: "" })
  const [page, setPage] = useState(1)
  const [detailId, setDetailId] = useState(null)
  const [detailJob, setDetailJob] = useState(null)
  const [syncing, setSyncing] = useState(false)
  const [syncMsg, setSyncMsg] = useState(null)
  const [loaded, setLoaded] = useState(false)
  const [selectedIds, setSelectedIds] = useState([])
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false)
  const [deleting, setDeleting] = useState(false)
  const tokenRef = useRef("")
  const filtersRef = useRef(filters)
  const pageRef = useRef(page)
  const viewingDetail = useRef(false)
  const idRef = useRef(detailId)

  useEffect(() => {
    const t = localStorage.getItem("admin_token")
    if (!t) return window.location.href = `/`
    setToken(t)
    tokenRef.current = t
  }, [])

  useEffect(() => { filtersRef.current = filters }, [filters])
  useEffect(() => { pageRef.current = page }, [page])
  useEffect(() => { viewingDetail.current = !!detailId; idRef.current = detailId }, [detailId])

  function loadStats() {
    const t = tokenRef.current
    if (!t) return
    fetch(`${apiBase()}/api/dashboard/stats`, {
      headers: { Authorization: `Bearer ${t}` },
    }).then(r => r.json()).then(s => { setStats(s); setLoaded(true) }).catch(() => {})
  }

  function loadLogs() {
    const t = tokenRef.current
    if (!t) return
    const p = pageRef.current
    const f = filtersRef.current
    const params = new URLSearchParams({ page: p, limit: 20, sort: "desc" })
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
      const d = await res.json()
      if (res.ok) {
        setSyncMsg({ type: "success", text: `Đã đồng bộ ${d.count} học sinh từ /summer` })
      } else {
        setSyncMsg({ type: "error", text: d.error || "Đồng bộ thất bại" })
      }
      loadStats()
      loadLogs()
    } catch {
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

  useEffect(() => {
    if (!detailId) return
    window.history.pushState({ detail: true }, "")
    function handlePopState() {
      setDetailId(null)
      setDetailJob(null)
    }
    window.addEventListener("popstate", handlePopState)
    return () => window.removeEventListener("popstate", handlePopState)
  }, [detailId])

  const setFilter = (key, val) => setFilters(f => ({ ...f, [key]: val }))

  function parseJSON(str) {
    try { return JSON.parse(str) } catch { return null }
  }

  function toggleSelect(id) {
    setSelectedIds(prev =>
      prev.includes(id) ? prev.filter(x => x !== id) : [...prev, id]
    )
  }

  function toggleSelectAll() {
    if (!data?.data) return
    if (selectedIds.length === data.data.length) {
      setSelectedIds([])
    } else {
      setSelectedIds(data.data.map(x => x.id))
    }
  }

  async function confirmDelete() {
    setDeleting(true)
    const t = tokenRef.current
    let success = 0
    for (const id of selectedIds) {
      try {
        const res = await fetch(`${apiBase()}/api/jobs/${id}`, {
          method: "DELETE",
          headers: { Authorization: `Bearer ${t}` },
        })
        if (res.ok) success++
      } catch {}
    }
    setDeleting(false)
    setShowDeleteConfirm(false)
    setSelectedIds([])
    loadStats()
    loadLogs()
  }

  if (detailId && detailJob) {
    const reqBody = parseJSON(detailJob.request_body) || {}
    const respBody = parseJSON(detailJob.response_body) || {}
    const errMsg = detailJob.error_message || respBody.error || ""
    const query = reqBody.caption || reqBody.query || reqBody.prompt || ""
    return (
      <Layout>
        <Head><title>Job #{detailJob.id} - Admin</title></Head>
        <button onClick={() => { setDetailId(null); setDetailJob(null) }} style={backBtnStyle}>
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" style={{ marginRight: 4 }}>
            <line x1="19" y1="12" x2="5" y2="12" /><polyline points="12 19 5 12 12 5" />
          </svg>
          Back to Dashboard
        </button>
        <h1 style={{ marginTop: 8, fontSize: 22, fontWeight: 700, color: "#0f172a" }}>Job #{detailJob.id}</h1>
        <div style={detailGridStyle}>
          <DetailField label="User ID" value={detailJob.user_id} bold />
          <DetailField label="Học sinh" value={detailJob.student_name || null} />
          <DetailField label="Endpoint" value={detailJob.endpoint} mono />
          <DetailField label="Status" value={<StatusBadge status={detailJob.status} />} />
          <DetailField label="TG xử lý" value={detailJob.processing_time ? `${detailJob.processing_time}s` : "-"} />
          <DetailField label="Gửi lúc" value={toLocal(detailJob.created_at)} small />
          <DetailField label="Hoàn thành" value={toLocal(detailJob.finished_at) || "Đang xử lý"} small />
        </div>
        {query && (
          <div style={queryBoxStyle}>
            <div style={{ color: "#64748b", fontSize: 12, fontWeight: 600, marginBottom: 8, textTransform: "uppercase", letterSpacing: "0.05em" }}>Prompt</div>
            <div style={{ fontSize: 14, color: "#0f172a", lineHeight: 1.6, whiteSpace: "pre-wrap" }}>{query}</div>
          </div>
        )}
        {errMsg && (
          <div style={errBoxStyle}>
            <div style={{ color: "#991b1b", fontSize: 12, fontWeight: 600, marginBottom: 6, textTransform: "uppercase", letterSpacing: "0.05em" }}>Error</div>
            <div style={{ color: "#b91c1c", fontSize: 14 }}>{errMsg}</div>
          </div>
        )}
        <PayloadSection title="Request Payload" data={reqBody} />
        <PayloadSection title="Response Payload" data={respBody} />
      </Layout>
    )
  }

  return (
    <Layout>
      <Head><title>Dashboard - Admin</title></Head>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", flexWrap: "wrap", gap: 12 }}>
        <div>
          <h1 style={{ fontSize: 22, fontWeight: 700, color: "#0f172a" }}>Dashboard</h1>
          <p style={{ color: "#64748b", fontSize: 13, marginTop: 2 }}>Overview of system activity</p>
        </div>
        <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
          {syncMsg && (
            <span style={{
              display: "flex", alignItems: "center", gap: 6,
              padding: "6px 14px", borderRadius: 8, fontSize: 13, fontWeight: 500,
              background: syncMsg.type === "success" ? "#ecfdf5" : "#fef2f2",
              color: syncMsg.type === "success" ? "#059669" : "#dc2626",
              border: `1px solid ${syncMsg.type === "success" ? "#a7f3d0" : "#fecaca"}`,
            }}>
              {syncMsg.type === "success" ? (
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><polyline points="20 6 9 17 4 12" /></svg>
              ) : (
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="12" r="10" /><line x1="15" y1="9" x2="9" y2="15" /><line x1="9" y1="9" x2="15" y2="15" /></svg>
              )}
              {syncMsg.text}
            </span>
          )}
          <button onClick={handleSync} disabled={syncing} style={syncBtnStyle(syncing)}>
            {syncing ? (
              <span style={{ display: "flex", alignItems: "center", gap: 6 }}>
                <span style={{ width: 12, height: 12, border: "2px solid rgba(255,255,255,0.3)", borderTopColor: "#fff", borderRadius: "50%", animation: "spin 0.6s linear infinite" }} />
                Syncing...
              </span>
            ) : (
              <span style={{ display: "flex", alignItems: "center", gap: 6 }}>
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <polyline points="23 4 23 10 17 10" /><polyline points="1 20 1 14 7 14" />
                  <path d="M3.51 9a9 9 0 0 1 14.85-3.36L23 10M1 14l4.64 4.36A9 9 0 0 0 20.49 15" />
                </svg>
                Sync Students
              </span>
            )}
          </button>
        </div>
      </div>

      {!loaded ? (
        <div style={{ display: "flex", gap: 16, marginTop: 24 }}>
          {[1, 2, 3].map(i => (
            <div key={i} style={{ flex: "1 0 140px", background: "#fff", padding: "20px 24px", borderRadius: 10, border: "1px solid #e2e8f0" }}>
              <div style={{ height: 14, width: "60%", background: "#f1f5f9", borderRadius: 4, marginBottom: 12 }} />
              <div style={{ height: 32, width: "40%", background: "#f1f5f9", borderRadius: 4 }} />
            </div>
          ))}
        </div>
      ) : (
        <div style={{ display: "flex", gap: 16, marginTop: 24, flexWrap: "wrap" }}>
          <StatCard icon={<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#2563eb" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M22 12h-4l-3 9L9 3l-3 9H2" /></svg>} label="Total Requests" value={stats?.total ?? "..."} color="#2563eb" />
          <StatCard icon={<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#059669" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2" /><circle cx="9" cy="7" r="4" /><path d="M23 21v-2a4 4 0 0 0-3-3.87" /><path d="M16 3.13a4 4 0 0 1 0 7.75" /></svg>} label="Students" value={stats?.by_user?.length ?? "..."} color="#059669" />
          <StatCard icon={<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#7c3aed" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="12" r="10" /><path d="M2 12h20" /><path d="M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z" /></svg>} label="Endpoints" value={stats?.by_endpoint?.length ?? "..."} color="#7c3aed" />
        </div>
      )}

      <div style={{ marginTop: 32 }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 12 }}>
          <h2 style={{ fontSize: 16, fontWeight: 600, color: "#0f172a" }}>Request Logs</h2>
          {data && <span style={{ color: "#64748b", fontSize: 13 }}>{data.total} total</span>}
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

        {selectedIds.length > 0 && (
          <div style={{ marginTop: 8, display: "flex", alignItems: "center", gap: 10 }}>
            <button onClick={() => setShowDeleteConfirm(true)} style={deleteBtnStyle}>
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <polyline points="3 6 5 6 21 6" /><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2" />
              </svg>
              Delete Selected ({selectedIds.length})
            </button>
            <span style={{ fontSize: 12, color: "#64748b" }}>{selectedIds.length} log(s) selected</span>
          </div>
        )}

        <div style={{ overflowX: "auto", borderRadius: 8, border: "1px solid #e2e8f0", background: "#fff" }}>
          <table style={tableStyle}>
            <thead>
              <tr>
                <th style={{ ...thStyle, width: 44, textAlign: "center" }}>
                  <div onClick={toggleSelectAll} style={cbBox}>
                    {data?.data?.length > 0 && selectedIds.length === data.data.length ? cbChecked : cbUnchecked}
                  </div>
                </th>
                <th style={{ ...thStyle, width: 50, textAlign: "center" }}>STT</th>
                <th style={{ ...thStyle, width: 110, textAlign: "center" }}>Date</th>
                <th style={{ ...thStyle, width: 80, textAlign: "center" }}>Time</th>
                <th style={{ ...thStyle, width: 180, textAlign: "center" }}>Student</th>
                <th style={{ ...thStyle, width: 80, textAlign: "center" }}>User ID</th>
                <th style={{ ...thStyle, width: 100, textAlign: "center" }}>Status</th>
                <th style={{ ...thStyle, width: 80, textAlign: "center" }}>Duration</th>
                <th style={{ ...thStyle, textAlign: "center" }}>Error</th>
              </tr>
            </thead>
            <tbody>
              {data?.data?.map((log, i) => {
                const s = log.student
                const err = log.error_message || ""
                const local = log.created_at ? toLocal(log.created_at) : ""
                const datePart = local ? local.slice(0, 10) : "-"
                const timePart = local ? local.slice(11, 19) : "-"
                const limit = data.limit
                const stt = (page - 1) * limit + i + 1
                return (
                  <tr key={log.id} onClick={() => setDetailId(log.id)} data-clickable="true" style={trStyle}>
                    <td style={{ ...tdStyle, width: 44 }} onClick={e => { e.stopPropagation(); toggleSelect(log.id) }}>
                      <div style={cbBox}>
                        {selectedIds.includes(log.id) ? cbChecked : cbUnchecked}
                      </div>
                    </td>
                    <td style={{ ...tdStyle, fontSize: 12, color: "#64748b", textAlign: "center", width: 50 }}>{stt}</td>
                    <td style={{ ...tdStyle, fontSize: 12, color: "#64748b", whiteSpace: "nowrap", width: 110 }}>{datePart}</td>
                    <td style={{ ...tdStyle, fontSize: 12, color: "#64748b", whiteSpace: "nowrap", width: 80 }}>{timePart}</td>
                    <td style={{ ...tdStyle, fontSize: 13, fontWeight: 500, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", width: 180 }}>
                      {s?.full_name || <span style={{ color: "#94a3b8" }}>Unknown</span>}
                    </td>
                    <td style={{ ...tdStyle, fontSize: 13, width: 80 }}>{log.user_id}</td>
                    <td style={{ ...tdStyle, width: 100 }}><StatusBadge status={log.status} /></td>
                    <td style={{ ...tdStyle, fontSize: 12, color: "#64748b", whiteSpace: "nowrap", width: 80 }}>{formatDuration(log.processing_time)}</td>
                    <td style={{ ...tdStyle, fontSize: 12, color: err ? "#dc2626" : "#e2e8f0", maxWidth: 400, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }} title={err || ""}>
                      {err || "-"}
                    </td>
                  </tr>
                )
              })}
              {data?.data?.length === 0 && (
                <tr><td colSpan={9} style={{ textAlign: "center", padding: "40px 16px", color: "#94a3b8", fontSize: 14 }}>No request logs found</td></tr>
              )}
            </tbody>
          </table>
        </div>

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
      </div>

      <div style={{ marginTop: 32, display: "flex", gap: 24, flexWrap: "wrap" }}>
        {stats?.by_user?.length > 0 && (
          <div style={{ flex: "1 1 400px", minWidth: 0 }}>
            <h2 style={{ fontSize: 16, fontWeight: 600, color: "#0f172a", marginBottom: 12 }}>Per-Student Usage</h2>
            <div style={{ overflowX: "auto", borderRadius: 8, border: "1px solid #e2e8f0", background: "#fff" }}>
              <table style={{ ...tableStyle, marginTop: 0 }}>
                <thead>
                  <tr>
                    <th style={thStyle}>User ID</th>
                    <th style={thStyle}>Name</th>
                    <th style={thStyle}>Class</th>
                    <th style={{ ...thStyle, textAlign: "right" }}>Requests</th>
                  </tr>
                </thead>
                <tbody>
                  {stats.by_user.map((u, i) => {
                    const s = u.student
                    const maxCount = Math.max(...stats.by_user.map(x => x.count))
                    const pct = maxCount > 0 ? (u.count / maxCount) * 100 : 0
                    return (
                      <tr key={i} style={trStyle}>
                        <td style={tdStyle}>{u.user_id}</td>
                        <td style={{ ...tdStyle, fontWeight: 500 }}>{s?.full_name || <span style={{ color: "#94a3b8" }}>Unknown</span>}</td>
                        <td style={{ ...tdStyle, fontSize: 13, color: "#64748b" }}>{s?.class_name || "-"}</td>
                        <td style={{ ...tdStyle, textAlign: "right" }}>
                          <div style={{ display: "flex", alignItems: "center", gap: 8, justifyContent: "flex-end" }}>
                            <div style={{ width: 60, height: 6, background: "#f1f5f9", borderRadius: 3, overflow: "hidden" }}>
                              <div style={{ width: `${pct}%`, height: "100%", background: "#3b82f6", borderRadius: 3 }} />
                            </div>
                            <span style={{ fontWeight: 600, fontSize: 13, minWidth: 24, textAlign: "right" }}>{u.count}</span>
                          </div>
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {stats?.by_endpoint?.length > 0 && (
          <div style={{ flex: "0 1 auto", minWidth: 250 }}>
            <h2 style={{ fontSize: 16, fontWeight: 600, color: "#0f172a", marginBottom: 12 }}>Per-Endpoint Usage</h2>
            <div style={{ overflowX: "auto", borderRadius: 8, border: "1px solid #e2e8f0", background: "#fff" }}>
              <table style={{ ...tableStyle, marginTop: 0 }}>
                <thead>
                  <tr>
                    <th style={thStyle}>Endpoint</th>
                    <th style={{ ...thStyle, textAlign: "right" }}>Count</th>
                  </tr>
                </thead>
                <tbody>
                  {stats.by_endpoint.map((ep, i) => (
                    <tr key={i} style={trStyle}>
                      <td style={{ ...tdStyle, fontFamily: "ui-monospace, SFMono-Regular, monospace", fontSize: 12 }}>{ep.endpoint}</td>
                      <td style={{ ...tdStyle, fontWeight: 600, textAlign: "right" }}>{ep.count}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </div>

      {showDeleteConfirm && (
        <div style={modalOverlayStyle}>
          <div style={modalStyle}>
            <h3 style={{ fontSize: 17, fontWeight: 700, color: "#0f172a", marginBottom: 8 }}>Delete Logs</h3>
            <p style={{ fontSize: 14, color: "#475569", lineHeight: 1.5, marginBottom: 4 }}>
              Are you sure you want to delete <strong>{selectedIds.length}</strong> log(s)?
            </p>
            <p style={{ fontSize: 13, color: "#dc2626", marginBottom: 20 }}>
              This action cannot be undone.
            </p>
            <div style={{ display: "flex", gap: 10, justifyContent: "flex-end" }}>
              <button onClick={() => { setShowDeleteConfirm(false); setDeleting(false) }}
                style={{ ...modalBtnStyle, background: "#f1f5f9", color: "#475569" }}>
                Cancel
              </button>
              <button onClick={confirmDelete} disabled={deleting}
                style={{ ...modalBtnStyle, background: deleting ? "#94a3b8" : "#dc2626", color: "#fff" }}>
                {deleting ? "Deleting..." : "Delete"}
              </button>
            </div>
          </div>
        </div>
      )}
    </Layout>
  )
}

function StatCard({ icon, label, value, color }) {
  return (
    <div style={{
      background: "#fff",
      padding: "20px 24px",
      borderRadius: 10,
      flex: "1 0 160px",
      border: "1px solid #e2e8f0",
      display: "flex",
      alignItems: "flex-start",
      gap: 14,
    }}>
      <div style={{
        width: 40, height: 40, borderRadius: 10,
        background: `${color}10`,
        display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0,
      }}>
        {icon}
      </div>
      <div>
        <div style={{ color: "#64748b", fontSize: 12, fontWeight: 500 }}>{label}</div>
        <div style={{ fontSize: 28, fontWeight: 700, color: "#0f172a", marginTop: 2 }}>{value}</div>
      </div>
    </div>
  )
}

function DetailField({ label, value, bold, mono, small }) {
  const val = value === null
    ? <span style={{ color: "#94a3b8", fontSize: 13 }}>Unknown</span>
    : typeof value === "string" && small
      ? <span style={{ fontSize: 13 }}>{value}</span>
      : value
  return (
    <div>
      <div style={{ color: "#64748b", fontSize: 11, fontWeight: 600, marginBottom: 4, textTransform: "uppercase", letterSpacing: "0.05em" }}>{label}</div>
      <div style={{ fontSize: 14, fontWeight: bold ? 600 : 400, color: "#0f172a", fontFamily: mono ? "ui-monospace, SFMono-Regular, monospace" : "inherit" }}>{val}</div>
    </div>
  )
}

function PayloadSection({ title, data }) {
  const [expanded, setExpanded] = useState(false)
  return (
    <div style={{ marginTop: 24 }}>
      <button onClick={() => setExpanded(!expanded)} style={{
        display: "flex", alignItems: "center", gap: 6,
        background: "none", border: "none", cursor: "pointer",
        fontSize: 15, fontWeight: 600, color: "#0f172a", padding: 0,
      }}>
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"
          style={{ transform: expanded ? "rotate(90deg)" : "rotate(0deg)", transition: "transform 0.15s" }}>
          <polyline points="9 18 15 12 9 6" />
        </svg>
        {title}
      </button>
      {expanded && (
        <pre style={{
          background: "#f8fafc", padding: 16, borderRadius: 8, overflow: "auto",
          fontSize: 12, maxHeight: 500, border: "1px solid #e2e8f0",
          whiteSpace: "pre-wrap", wordBreak: "break-word", color: "#334155",
          lineHeight: 1.5, marginTop: 10,
        }}>{JSON.stringify(data, null, 2)}</pre>
      )}
    </div>
  )
}

const filterBarStyle = {
  display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center",
  padding: 12, background: "#fff", borderRadius: 8, border: "1px solid #e2e8f0",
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

const syncBtnStyle = (disabled) => ({
  background: disabled ? "#94a3b8" : "#059669",
  color: "#fff",
  border: "none",
  padding: "8px 18px",
  borderRadius: 8,
  fontSize: 13,
  fontWeight: 600,
  cursor: disabled ? "default" : "pointer",
  transition: "background 0.15s",
})

const tableStyle = {
  width: "100%",
  borderCollapse: "collapse",
  fontSize: 14,
  marginTop: 0,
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
  cursor: "pointer",
  transition: "background 0.1s",
}

const backBtnStyle = {
  display: "inline-flex",
  alignItems: "center",
  background: "transparent",
  border: "none",
  color: "#2563eb",
  cursor: "pointer",
  fontSize: 13,
  fontWeight: 500,
  padding: "4px 0",
}

const detailGridStyle = {
  display: "grid",
  gridTemplateColumns: "repeat(auto-fill, minmax(160px, 1fr))",
  gap: 16,
  background: "#fff",
  padding: 20,
  borderRadius: 10,
  marginTop: 12,
  border: "1px solid #e2e8f0",
}

const queryBoxStyle = {
  marginTop: 20,
  background: "#fff",
  padding: 16,
  borderRadius: 10,
  border: "1px solid #e2e8f0",
  borderLeft: "3px solid #2563eb",
}

const errBoxStyle = {
  marginTop: 16,
  background: "#fef2f2",
  padding: 16,
  borderRadius: 10,
  border: "1px solid #fecaca",
  borderLeft: "3px solid #dc2626",
}

const cbBox = {
  width: 20, height: 20, borderRadius: 4, cursor: "pointer",
  display: "flex", alignItems: "center", justifyContent: "center",
  margin: "0 auto",
}

const cbUnchecked = (
  <svg width="16" height="16" viewBox="0 0 24 24" fill="none"
    stroke="#cbd5e1" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <rect x="3" y="3" width="18" height="18" rx="3" fill="#fff" stroke="#cbd5e1" />
  </svg>
)

const cbChecked = (
  <svg width="16" height="16" viewBox="0 0 24 24" fill="none"
    stroke="none" strokeLinecap="round" strokeLinejoin="round">
    <rect x="3" y="3" width="18" height="18" rx="3" fill="#2563eb" stroke="#2563eb" />
    <polyline points="7 12 10 15 17 9" stroke="#fff" strokeWidth="2.5" />
  </svg>
)

const deleteBtnStyle = {
  display: "inline-flex",
  alignItems: "center",
  gap: 6,
  background: "#dc2626",
  color: "#fff",
  border: "none",
  padding: "7px 16px",
  borderRadius: 6,
  cursor: "pointer",
  fontSize: 13,
  fontWeight: 600,
  transition: "background 0.15s",
}

const modalOverlayStyle = {
  position: "fixed",
  top: 0, left: 0, right: 0, bottom: 0,
  background: "rgba(0,0,0,0.4)",
  display: "flex",
  alignItems: "center",
  justifyContent: "center",
  zIndex: 1000,
}

const modalStyle = {
  background: "#fff",
  padding: "24px 28px",
  borderRadius: 12,
  maxWidth: 400,
  width: "90%",
  boxShadow: "0 20px 60px rgba(0,0,0,0.15)",
}

const modalBtnStyle = {
  padding: "8px 20px",
  borderRadius: 8,
  border: "none",
  cursor: "pointer",
  fontSize: 13,
  fontWeight: 600,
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
