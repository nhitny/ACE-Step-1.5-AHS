import { useEffect, useState } from "react"
import { useRouter } from "next/router"
import Layout from "../../components/Layout"
import Head from "next/head"

function parseJSON(data) {
  try { return JSON.parse(data) } catch { return null }
}

const API = process.env.NEXT_PUBLIC_API_URL || (typeof window !== "undefined" ? `http://${window.location.hostname}:9012` : "http://localhost:9012")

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
      padding: "2px 10px", borderRadius: 100, fontSize: 12, fontWeight: 600,
    }}>
      <span style={{ width: 6, height: 6, borderRadius: "50%", background: c.text }} />
      {status}
    </span>
  )
}

function DetailField({ label, value, bold }) {
  return (
    <div>
      <div style={{ color: "#64748b", fontSize: 11, fontWeight: 600, marginBottom: 4, textTransform: "uppercase", letterSpacing: "0.05em" }}>{label}</div>
      <div style={{ fontSize: 14, fontWeight: bold ? 600 : 400, color: "#0f172a" }}>{value}</div>
    </div>
  )
}

export default function JobDetail() {
  const router = useRouter()
  const { id } = router.query
  const [job, setJob] = useState(null)
  const [token, setToken] = useState("")

  useEffect(() => {
    const t = localStorage.getItem("admin_token")
    if (!t) return window.location.href = `/`
    setToken(t)
  }, [])

  useEffect(() => {
    if (!token || !id) return
    fetch(`${API}/api/jobs/${id}`, {
      headers: { Authorization: `Bearer ${token}` },
    }).then(r => r.json()).then(setJob)
  }, [token, id])

  if (!job) {
    return (
      <Layout>
        <Head><title>Job - Admin</title></Head>
        <div style={{ display: "flex", alignItems: "center", gap: 10, color: "#64748b", fontSize: 14, padding: 40, justifyContent: "center" }}>
          <span style={{ width: 16, height: 16, border: "2px solid #e2e8f0", borderTopColor: "#2563eb", borderRadius: "50%", animation: "spin 0.6s linear infinite" }} />
          Loading job details...
        </div>
      </Layout>
    )
  }

  const reqBody = parseJSON(job.request_body) || {}
  const respBody = parseJSON(job.response_body) || {}
  const errMsg = job.error_message || respBody.error || ""
  const query = reqBody.caption || reqBody.query || reqBody.prompt || ""

  return (
    <Layout>
      <Head><title>Job #{job.id} - Admin</title></Head>
      <a href={`/jobs`} style={{
        display: "inline-flex", alignItems: "center", gap: 4,
        color: "#2563eb", textDecoration: "none", fontSize: 13, fontWeight: 500,
      }}>
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <line x1="19" y1="12" x2="5" y2="12" /><polyline points="12 19 5 12 12 5" />
        </svg>
        Back to Jobs
      </a>
      <h1 style={{ marginTop: 8, fontSize: 22, fontWeight: 700, color: "#0f172a" }}>Job #{job.id}</h1>

      <div style={gridStyle}>
        <DetailField label="User ID" value={job.user_id} bold />
        <DetailField label="Student" value={job.student_name || <span style={{ color: "#94a3b8" }}>Unknown</span>} />
        <DetailField label="Endpoint" value={job.endpoint} />
        <DetailField label="Status" value={<StatusBadge status={job.status} />} />
        <DetailField label="Processing Time" value={job.processing_time ? `${job.processing_time}s` : "-"} />
        <DetailField label="Submitted" value={toLocal(job.created_at)} />
        <DetailField label="Completed" value={toLocal(job.finished_at) || <span style={{ color: "#94a3b8" }}>In progress</span>} />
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

      <h2 style={{ marginTop: 24, fontSize: 15, fontWeight: 600, color: "#0f172a" }}>Request Payload</h2>
      <pre style={preStyle}>{JSON.stringify(reqBody, null, 2)}</pre>

      <h2 style={{ marginTop: 24, fontSize: 15, fontWeight: 600, color: "#0f172a" }}>Response Payload</h2>
      <pre style={preStyle}>{JSON.stringify(respBody, null, 2)}</pre>
    </Layout>
  )
}

const gridStyle = {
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

const preStyle = {
  background: "#f8fafc",
  padding: 16,
  borderRadius: 8,
  overflow: "auto",
  fontSize: 12,
  maxHeight: 400,
  border: "1px solid #e2e8f0",
  whiteSpace: "pre-wrap",
  wordBreak: "break-word",
  color: "#334155",
  lineHeight: 1.5,
  marginTop: 8,
}
