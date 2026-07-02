import { useEffect, useState } from "react"
import { useRouter } from "next/router"
import Layout from "../../components/Layout"

function parseJSON(data) {
  try { return JSON.parse(data) } catch { return null }
}

const API = typeof window !== "undefined" ? `http://${window.location.hostname}:4000` : "http://localhost:4000"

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

export default function JobDetail() {
  const router = useRouter()
  const { id } = router.query
  const [job, setJob] = useState(null)
  const [token, setToken] = useState("")

  useEffect(() => {
    const t = localStorage.getItem("admin_token")
    if (!t) return window.location.href = "/"
    setToken(t)
  }, [])

  useEffect(() => {
    if (!token || !id) return
    fetch(`${API}/api/jobs/${id}`, {
      headers: { Authorization: `Bearer ${token}` },
    }).then(r => r.json()).then(setJob)
  }, [token, id])

  if (!job) return <Layout><p style={{ color: "#64748b" }}>Loading...</p></Layout>

  const reqBody = parseJSON(job.request_body) || {}
  const respBody = parseJSON(job.response_body) || {}
  const errMsg = job.error_message || respBody.error || ""
  const query = reqBody.caption || reqBody.query || reqBody.prompt || ""

  return (
    <Layout>
      <a href="/jobs" style={{ color: "#2563eb", textDecoration: "none", fontSize: 14 }}>&larr; Back to Jobs</a>
      <h1 style={{ marginTop: 8, color: "#1e293b", fontSize: 22 }}>Job #{job.id}</h1>

      <div style={gridStyle}>
        <div>
          <div style={{ color: "#64748b", fontSize: 12, fontWeight: 500 }}>User ID</div>
          <div style={{ fontSize: 15, fontWeight: "bold", color: "#1e293b" }}>{job.user_id}</div>
        </div>
        <div>
          <div style={{ color: "#64748b", fontSize: 12, fontWeight: 500 }}>Học sinh</div>
          <div style={{ fontSize: 15, color: "#1e293b", fontWeight: 500 }}>{job.student_name || <span style={{ color: "#94a3b8" }}>Unknown</span>}</div>
        </div>
        <div>
          <div style={{ color: "#64748b", fontSize: 12, fontWeight: 500 }}>Endpoint</div>
          <div style={{ fontSize: 15, color: "#1e293b" }}>{job.endpoint}</div>
        </div>
        <div>
          <div style={{ color: "#64748b", fontSize: 12, fontWeight: 500 }}>Status</div>
          <div><span style={statusStyle(job.status)}>{job.status}</span></div>
        </div>
        <div>
          <div style={{ color: "#64748b", fontSize: 12, fontWeight: 500 }}>TG xử lý</div>
          <div style={{ fontSize: 15, color: "#1e293b" }}>{job.processing_time ? `${job.processing_time}s` : "-"}</div>
        </div>
        <div>
          <div style={{ color: "#64748b", fontSize: 12, fontWeight: 500 }}>Gửi lúc</div>
          <div style={{ fontSize: 14, color: "#1e293b" }}>{toLocal(job.created_at)}</div>
        </div>
        <div>
          <div style={{ color: "#64748b", fontSize: 12, fontWeight: 500 }}>Hoàn thành</div>
          <div style={{ fontSize: 14, color: "#1e293b" }}>{toLocal(job.finished_at) || <span style={{ color: "#94a3b8" }}>Đang xử lý</span>}</div>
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
