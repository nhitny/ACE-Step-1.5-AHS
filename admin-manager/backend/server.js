const express = require("express");
const cors = require("cors");
const bcrypt = require("bcryptjs");
const jwt = require("jsonwebtoken");
const path = require("path");
const { initDB, getDB } = require("./db");

const app = express();
const PORT = 4000;
const JWT_SECRET = "admin-manager-secret-key-2024";

// External API URLs (configurable via env)
const MUSIC_API_URL = process.env.MUSIC_API_URL || "http://localhost:8001";
const MUSIC_API_KEY = process.env.MUSIC_API_KEY || "";
const SUMMER_API_URL = process.env.SUMMER_API_URL || "http://192.168.1.250:9040";

app.use(cors());
app.use(express.json({ limit: "10mb" }));

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

async function fetchJSON(url, options = {}) {
  const res = await fetch(url, {
    ...options,
    headers: {
      "Accept": "application/json",
      "Content-Type": "application/json",
      ...(options.headers || {}),
    },
  });
  if (!res.ok) {
    const text = await res.text().catch(() => "");
    throw new Error(`HTTP ${res.status} from ${url}: ${text}`);
  }
  return res.json();
}

async function fetchMusicAPI(endpoint) {
  const headers = {};
  if (MUSIC_API_KEY) headers["Authorization"] = `Bearer ${MUSIC_API_KEY}`;
  return fetchJSON(`${MUSIC_API_URL}${endpoint}`, { headers });
}

async function fetchSummerUsers() {
  try {
    return await fetchJSON(`${SUMMER_API_URL}/api/admin/users`);
  } catch (err) {
    console.error(`[Dashboard] Failed to fetch Summer users: ${err.message}`);
    return [];
  }
}

// Build a lookup map: user_id_str -> student object
function buildUserMap(users) {
  const map = {};
  for (const u of users) {
    map[String(u.id)] = u;
  }
  return map;
}

const db = initDB();

function auth(req, res, next) {
  const header = req.headers.authorization;
  if (!header || !header.startsWith("Bearer ")) {
    return res.status(401).json({ error: "Unauthorized" });
  }
  try {
    req.user = jwt.verify(header.split(" ")[1], JWT_SECRET);
    next();
  } catch {
    return res.status(401).json({ error: "Invalid token" });
  }
}

app.post("/api/login", (req, res) => {
  const { username, password } = req.body;
  const row = db.prepare("SELECT * FROM admins WHERE username = ?").get(username);
  if (!row || !bcrypt.compareSync(password, row.password)) {
    return res.status(401).json({ error: "Sai tài khoản hoặc mật khẩu" });
  }
  const token = jwt.sign({ id: row.id, username: row.username }, JWT_SECRET, { expiresIn: "7d" });
  res.json({ token, username: row.username });
});

app.post("/api/jobs", auth, (req, res) => {
  const { user_id, request_body, response_body, status, endpoint, error_message, processing_time } = req.body;
  const stmt = db.prepare(`
    INSERT INTO jobs (user_id, request_body, response_body, status, endpoint, error_message, processing_time, finished_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, CASE WHEN ? != '' THEN datetime('now') ELSE NULL END)
  `);
  const s = status || "PROCESSING";
  const hasFinished = s === "SUCCESS" || s === "FAILED";
  const result = stmt.run(
    user_id,
    request_body ? (typeof request_body === "string" ? request_body : JSON.stringify(request_body)) : "",
    response_body ? (typeof response_body === "string" ? response_body : JSON.stringify(response_body)) : "",
    s,
    endpoint || "",
    error_message || "",
    processing_time || 0,
    hasFinished ? "1" : ""
  );
  res.json({ id: result.lastInsertRowid });
});

app.get("/api/jobs", auth, (req, res) => {
  const { user_id, name, status: filterStatus, date_from, date_to, sort = "newest", page = 1, limit = 20 } = req.query;
  const offset = (Number(page) - 1) * Number(limit);
  let where = [];
  let params = [];

  if (user_id) {
    where.push("j.user_id = ?");
    params.push(user_id);
  }
  if (name) {
    where.push("s.full_name LIKE ?");
    params.push(`%${name}%`);
  }
  if (filterStatus) {
    where.push("j.status = ?");
    params.push(filterStatus);
  }
  if (date_from) {
    where.push("j.created_at >= ?");
    params.push(date_from);
  }
  if (date_to) {
    where.push("j.created_at <= ?");
    params.push(date_to + " 23:59:59");
  }

  const whereClause = where.length ? "WHERE " + where.join(" AND ") : "";
  const orderBy = sort === "oldest" ? "ASC" : "DESC";

  const rows = db.prepare(`
    SELECT j.*, s.full_name as student_name
    FROM jobs j
    LEFT JOIN students s ON CAST(j.user_id AS INTEGER) = s.id
    ${whereClause}
    ORDER BY j.created_at ${orderBy} LIMIT ? OFFSET ?
  `).all(...params, Number(limit), offset);

  const count = db.prepare(`
    SELECT COUNT(*) as total
    FROM jobs j
    LEFT JOIN students s ON CAST(j.user_id AS INTEGER) = s.id
    ${whereClause}
  `).get(...params);

  res.json({ jobs: rows, total: count.total, page: Number(page), limit: Number(limit) });
});

app.put("/api/jobs/:id", auth, (req, res) => {
  const { response_body, status, error_message, processing_time } = req.body;
  const existing = db.prepare("SELECT * FROM jobs WHERE id = ?").get(req.params.id);
  if (!existing) return res.status(404).json({ error: "Job not found" });

  db.prepare(`
    UPDATE jobs SET response_body = ?, status = ?, error_message = ?, processing_time = ?, finished_at = datetime('now')
    WHERE id = ?
  `).run(
    response_body ? (typeof response_body === "string" ? response_body : JSON.stringify(response_body)) : existing.response_body,
    status || existing.status,
    error_message !== undefined ? error_message : existing.error_message,
    processing_time !== undefined ? processing_time : existing.processing_time,
    req.params.id
  );
  res.json({ message: "Updated" });
});

app.get("/api/jobs/:id", auth, (req, res) => {
  const row = db.prepare(`
    SELECT j.*, s.full_name as student_name
    FROM jobs j
    LEFT JOIN students s ON CAST(j.user_id AS INTEGER) = s.id
    WHERE j.id = ?
  `).get(req.params.id);
  if (!row) return res.status(404).json({ error: "Job not found" });
  res.json(row);
});

app.get("/api/stats", auth, (req, res) => {
  const total = db.prepare("SELECT COUNT(*) as total FROM jobs").get().total;
  const success = db.prepare("SELECT COUNT(*) as total FROM jobs WHERE status = 'SUCCESS'").get().total;
  const failed = db.prepare("SELECT COUNT(*) as total FROM jobs WHERE status = 'FAILED'").get().total;
  const processing = db.prepare("SELECT COUNT(*) as total FROM jobs WHERE status = 'PROCESSING'").get().total;
  const avgTime = db.prepare("SELECT ROUND(AVG(processing_time), 2) as avg FROM jobs WHERE processing_time > 0").get().avg || 0;

  const byUser = db.prepare(`
    SELECT j.user_id, s.full_name as student_name, COUNT(*) as count
    FROM jobs j
    LEFT JOIN students s ON CAST(j.user_id AS INTEGER) = s.id
    GROUP BY j.user_id ORDER BY count DESC LIMIT 20
  `).all();

  res.json({ total, success, failed, processing, avgTime, byUser });
});

app.get("/api/students", auth, (req, res) => {
  const rows = db.prepare("SELECT * FROM students ORDER BY id").all();
  res.json(rows);
});

app.get("/api/students/:id", auth, (req, res) => {
  const row = db.prepare("SELECT * FROM students WHERE id = ?").get(req.params.id);
  if (!row) return res.status(404).json({ error: "Student not found" });
  res.json(row);
});

app.post("/api/seed-students", auth, (req, res) => {
  const students = req.body.students || [];
  const stmt = db.prepare(
    "INSERT OR REPLACE INTO students (id, full_name, birth_date, class_name, school, school_year) VALUES (?, ?, ?, ?, ?, ?)"
  );
  const insertMany = db.transaction((items) => {
    for (const s of items) {
      stmt.run(s.id, s.full_name, s.birth_date, s.class_name, s.school, s.school_year);
    }
  });
  insertMany(students);
  res.json({ message: `Seeded ${students.length} students` });
});

app.post("/api/seed", async (req, res) => {
  const hash = bcrypt.hashSync("admin123", 10);
  db.prepare("INSERT OR IGNORE INTO admins (username, password) VALUES (?, ?)").run("admin", hash);
  res.json({ message: "Admin seeded: admin / admin123" });
});

// ---------------------------------------------------------------------------
// Dashboard endpoints — reads from local DB (no external proxy)
// ---------------------------------------------------------------------------

app.get("/api/dashboard/logs", auth, (req, res) => {
  const { user_id, endpoint, date_from, date_to, page = 1, limit = 50, sort = "desc" } = req.query;
  const offset = (Number(page) - 1) * Number(limit);
  let where = [];
  let params = [];

  if (user_id) {
    where.push("j.user_id = ?");
    params.push(user_id);
  }
  if (endpoint) {
    where.push("j.endpoint = ?");
    params.push(endpoint);
  }
  if (date_from) {
    where.push("j.created_at >= ?");
    params.push(date_from);
  }
  if (date_to) {
    where.push("j.created_at <= ?");
    params.push(date_to + " 23:59:59");
  }

  const whereClause = where.length ? "WHERE " + where.join(" AND ") : "";
  const orderDir = sort === "asc" ? "ASC" : "DESC";

  const rows = db.prepare(`
    SELECT j.*, s.id as student_id, s.full_name as student_name,
           s.class_name, s.school, s.school_year, s.birth_date
    FROM jobs j
    LEFT JOIN students s ON CAST(j.user_id AS INTEGER) = s.id
    ${whereClause}
    ORDER BY j.created_at ${orderDir} LIMIT ? OFFSET ?
  `).all(...params, Number(limit), offset);

  const count = db.prepare(`
    SELECT COUNT(*) as total
    FROM jobs j
    LEFT JOIN students s ON CAST(j.user_id AS INTEGER) = s.id
    ${whereClause}
  `).get(...params);

  const data = rows.map((row) => ({
    id: row.id,
    user_id: row.user_id,
    endpoint: row.endpoint,
    method: "POST",
    ip_address: "",
    status: row.status,
    error_message: row.error_message,
    processing_time: row.processing_time,
    created_at: row.created_at,
    finished_at: row.finished_at,
    request_body: row.request_body,
    response_body: row.response_body,
    student: row.student_id
      ? { id: row.student_id, full_name: row.student_name, class_name: row.class_name, school: row.school, school_year: row.school_year, badges: [] }
      : null,
  }));

  res.json({ data, total: count.total, page: Number(page), limit: Number(limit) });
});

app.get("/api/dashboard/stats", auth, (req, res) => {
  const total = db.prepare("SELECT COUNT(*) as c FROM jobs").get().c;
  const byUser = db.prepare(`
    SELECT j.user_id, s.id as student_id, s.full_name, s.class_name, s.school, s.school_year, COUNT(*) as count
    FROM jobs j
    LEFT JOIN students s ON CAST(j.user_id AS INTEGER) = s.id
    GROUP BY j.user_id ORDER BY count DESC LIMIT 20
  `).all();
  const byEndpoint = db.prepare(`
    SELECT endpoint, COUNT(*) as count FROM jobs WHERE endpoint != '' GROUP BY endpoint ORDER BY count DESC
  `).all();

  const by_user = byUser.map((u) => ({
    user_id: u.user_id,
    count: u.count,
    student: u.student_id
      ? { id: u.student_id, full_name: u.full_name, class_name: u.class_name, school: u.school, school_year: u.school_year, badges: [] }
      : null,
  }));

  const by_endpoint = byEndpoint.map((ep) => ({ endpoint: ep.endpoint, count: ep.count }));

  res.json({ total, by_user, by_endpoint });
});

app.get("/api/dashboard/users", auth, async (req, res) => {
  try {
    const users = await fetchSummerUsers();
    res.json(users);
  } catch (err) {
    console.error(`[Dashboard] Error fetching users: ${err.message}`);
    res.status(502).json({ error: `Failed to fetch users: ${err.message}` });
  }
});

// ---------------------------------------------------------------------------
// Sync students from Summer API into local DB
// ---------------------------------------------------------------------------

async function syncStudents() {
  try {
    const users = await fetchSummerUsers();
    if (!Array.isArray(users) || users.length === 0) {
      console.log("[Sync] No users returned from Summer API, skipping.");
      return { count: 0 };
    }

    const stmt = db.prepare(
      "INSERT OR REPLACE INTO students (id, full_name, birth_date, class_name, school, school_year) VALUES (?, ?, ?, ?, ?, ?)"
    );
    const insertMany = db.transaction((items) => {
      for (const u of items) {
        stmt.run(
          Number(u.id) || u.id,
          u.full_name || "",
          u.birth_date || "",
          u.class_name || "",
          u.school || "",
          u.school_year || ""
        );
      }
    });
    insertMany(users);
    console.log(`[Sync] Synced ${users.length} students from Summer API.`);
    return { count: users.length };
  } catch (err) {
    console.error(`[Sync] Failed to sync students: ${err.message}`);
    return { count: 0, error: err.message };
  }
}

app.post("/api/sync-students", auth, async (req, res) => {
  const result = await syncStudents();
  res.json(result);
});

app.listen(PORT, async () => {
  console.log(`Backend running on http://localhost:${PORT}`);
  const result = await syncStudents();
  if (result.count > 0) {
    console.log(`[Startup] Synced ${result.count} students from Summer API.`);
  } else if (result.error) {
    console.log(`[Startup] Summer API not available (${result.error}), students can be synced later via /api/sync-students.`);
  } else {
    console.log(`[Startup] No students to sync from Summer API.`);
  }
});
