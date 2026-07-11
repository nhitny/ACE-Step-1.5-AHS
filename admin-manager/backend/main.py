import json
import logging
import os
from datetime import datetime, timezone
from typing import Any, List, Optional

import bcrypt
import httpx
import jwt
from fastapi import Depends, FastAPI, HTTPException, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from pydantic import BaseModel

from db import init_db, get_connection

logging.basicConfig(
    level=logging.INFO,
    format="[%(asctime)s] %(message)s",
    datefmt="%Y-%m-%dT%H:%M:%S",
)
logger = logging.getLogger(__name__)

app = FastAPI(title="Admin Manager Backend")

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

JWT_SECRET = "admin-manager-secret-key-2024"
INTERNAL_KEY = os.getenv("INTERNAL_KEY", "ace-step-internal-key-2024")
MUSIC_API_URL = os.getenv("MUSIC_API_URL", "http://localhost:8001")
MUSIC_API_KEY = os.getenv("MUSIC_API_KEY", "")
SUMMER_API_URL = os.getenv("SUMMER_API_URL", "http://192.168.1.250:9040")

init_db()


# ---------------------------------------------------------------------------
# Health check (no auth required)
# ---------------------------------------------------------------------------

@app.get("/health")
def health():
    return {"status": "ok"}


# ---------------------------------------------------------------------------
# Exception handler: convert all HTTP errors to { "error": "..." } format
# ---------------------------------------------------------------------------

@app.exception_handler(HTTPException)
async def http_exception_handler(request: Request, exc: HTTPException):
    return JSONResponse(
        status_code=exc.status_code,
        content={"error": exc.detail},
    )


# ---------------------------------------------------------------------------
# Request logging middleware
# ---------------------------------------------------------------------------

@app.middleware("http")
async def log_requests(request: Request, call_next):
    start = datetime.now(timezone.utc)
    response = await call_next(request)
    ms = (datetime.now(timezone.utc) - start).total_seconds() * 1000
    auth = "token" if request.headers.get("authorization") else "none"
    logger.info(
        f"{request.method} {request.url.path} -> {response.status_code} ({ms:.0f}ms, auth:{auth})"
    )
    return response


# ---------------------------------------------------------------------------
# Auth dependency
# ---------------------------------------------------------------------------

def verify_auth(request: Request):
    header = request.headers.get("authorization", "")
    if not header.startswith("Bearer "):
        raise HTTPException(status_code=401, detail="Unauthorized")
    token = header.split(" ", 1)[1]
    if token == INTERNAL_KEY:
        return {"id": 0, "username": "internal"}
    try:
        return jwt.decode(token, JWT_SECRET, algorithms=["HS256"])
    except jwt.InvalidTokenError:
        raise HTTPException(status_code=401, detail="Invalid token")


# ---------------------------------------------------------------------------
# Pydantic models
# ---------------------------------------------------------------------------

class LoginRequest(BaseModel):
    username: str
    password: str


class CreateJobRequest(BaseModel):
    user_id: str
    request_body: Any = ""
    response_body: Any = None
    status: Optional[str] = None
    endpoint: Optional[str] = None
    error_message: Optional[str] = None
    processing_time: Optional[float] = None


class UpdateJobRequest(BaseModel):
    response_body: Any = None
    status: Optional[str] = None
    error_message: Optional[str] = None
    processing_time: Optional[float] = None


class SeedStudentsRequest(BaseModel):
    students: List[dict] = []


# ---------------------------------------------------------------------------
# Helpers
# ---------------------------------------------------------------------------

def serialize_body(body: Any) -> str:
    if body is None or body == "":
        return ""
    if isinstance(body, str):
        return body
    return json.dumps(body, ensure_ascii=False)


async def fetch_summer_users_async():
    async with httpx.AsyncClient(timeout=10.0) as client:
        try:
            res = await client.get(f"{SUMMER_API_URL}/api/admin/users")
            res.raise_for_status()
            return res.json()
        except Exception as e:
            logger.error(f"[Dashboard] Failed to fetch Summer users: {e}")
            return []


def sync_students():
    conn = get_connection()
    try:
        with httpx.Client(timeout=10.0) as client:
            res = client.get(f"{SUMMER_API_URL}/api/admin/users")
            res.raise_for_status()
            users = res.json()
    except Exception as e:
        logger.error(f"[Sync] Failed to sync students: {e}")
        return {"count": 0, "error": str(e)}

    if not isinstance(users, list) or len(users) == 0:
        logger.info("[Sync] No users returned from Summer API, skipping.")
        return {"count": 0}

    for u in users:
        conn.execute(
            "INSERT OR REPLACE INTO students (id, full_name, birth_date, class_name, school, school_year) VALUES (?, ?, ?, ?, ?, ?)",
            (
                int(u.get("id", u.get("id", 0))),
                u.get("full_name", ""),
                u.get("birth_date", ""),
                u.get("class_name", ""),
                u.get("school", ""),
                u.get("school_year", ""),
            ),
        )
    conn.commit()
    logger.info(f"[Sync] Synced {len(users)} students from Summer API.")
    return {"count": len(users)}


# ---------------------------------------------------------------------------
# Routes
# ---------------------------------------------------------------------------

@app.post("/api/login")
def login(req: LoginRequest):
    conn = get_connection()
    row = conn.execute(
        "SELECT * FROM admins WHERE username = ?", (req.username,)
    ).fetchone()
    if not row:
        return JSONResponse(
            status_code=401,
            content={"error": "Sai tài khoản hoặc mật khẩu"},
        )
    stored = row["password"]
    if isinstance(stored, str):
        stored = stored.encode("utf-8")
    if not bcrypt.checkpw(req.password.encode("utf-8"), stored):
        return JSONResponse(
            status_code=401,
            content={"error": "Sai tài khoản hoặc mật khẩu"},
        )
    token = jwt.encode(
        {"id": row["id"], "username": row["username"]},
        JWT_SECRET,
        algorithm="HS256",
    )
    return {"token": token, "username": row["username"]}


@app.post("/api/jobs")
def create_job(req: CreateJobRequest, user: dict = Depends(verify_auth)):
    conn = get_connection()
    s = req.status or "PROCESSING"
    has_finished = s in ("SUCCESS", "FAILED")
    cur = conn.execute(
        """INSERT INTO jobs
           (user_id, request_body, response_body, status, endpoint,
            error_message, processing_time, finished_at)
           VALUES (?, ?, ?, ?, ?, ?, ?,
                   CASE WHEN ? != '' THEN datetime('now') ELSE NULL END)""",
        (
            req.user_id,
            serialize_body(req.request_body),
            serialize_body(req.response_body),
            s,
            req.endpoint or "",
            req.error_message or "",
            req.processing_time or 0,
            "1" if has_finished else "",
        ),
    )
    conn.commit()
    return {"id": cur.lastrowid}


@app.get("/api/jobs")
def list_jobs(
    user_id: Optional[str] = None,
    name: Optional[str] = None,
    status: Optional[str] = None,
    date_from: Optional[str] = None,
    date_to: Optional[str] = None,
    sort: str = "newest",
    page: int = 1,
    limit: int = 20,
    _user: dict = Depends(verify_auth),
):
    conn = get_connection()
    where = []
    params: List[Any] = []

    if user_id:
        where.append("j.user_id = ?")
        params.append(user_id)
    if name:
        where.append("s.full_name LIKE ?")
        params.append(f"%{name}%")
    if status:
        where.append("j.status = ?")
        params.append(status)
    if date_from:
        where.append("j.created_at >= ?")
        params.append(date_from)
    if date_to:
        where.append("j.created_at <= ?")
        params.append(f"{date_to} 23:59:59")

    where_clause = ("WHERE " + " AND ".join(where)) if where else ""
    order_dir = "ASC" if sort == "oldest" else "DESC"
    offset = (page - 1) * limit

    rows = conn.execute(
        f"""SELECT j.*, s.full_name as student_name
            FROM jobs j
            LEFT JOIN students s ON CAST(j.user_id AS INTEGER) = s.id
            {where_clause}
            ORDER BY j.created_at {order_dir} LIMIT ? OFFSET ?""",
        (*params, limit, offset),
    ).fetchall()

    count_row = conn.execute(
        f"""SELECT COUNT(*) as total
            FROM jobs j
            LEFT JOIN students s ON CAST(j.user_id AS INTEGER) = s.id
            {where_clause}""",
        params,
    ).fetchone()

    return {
        "jobs": [dict(r) for r in rows],
        "total": count_row["total"],
        "page": page,
        "limit": limit,
    }


@app.get("/api/jobs/{job_id}")
def get_job(job_id: int, _user: dict = Depends(verify_auth)):
    conn = get_connection()
    row = conn.execute(
        """SELECT j.*, s.full_name as student_name
           FROM jobs j
           LEFT JOIN students s ON CAST(j.user_id AS INTEGER) = s.id
           WHERE j.id = ?""",
        (job_id,),
    ).fetchone()
    if not row:
        raise HTTPException(status_code=404, detail="Job not found")
    return dict(row)


@app.put("/api/jobs/{job_id}")
def update_job(job_id: int, req: UpdateJobRequest, _user: dict = Depends(verify_auth)):
    conn = get_connection()
    existing = conn.execute(
        "SELECT * FROM jobs WHERE id = ?", (job_id,)
    ).fetchone()
    if not existing:
        raise HTTPException(status_code=404, detail="Job not found")

    conn.execute(
        """UPDATE jobs
           SET response_body = ?, status = ?, error_message = ?,
               processing_time = ?, finished_at = datetime('now')
           WHERE id = ?""",
        (
            serialize_body(req.response_body) if req.response_body is not None else existing["response_body"],
            req.status or existing["status"],
            req.error_message if req.error_message is not None else existing["error_message"],
            req.processing_time if req.processing_time is not None else existing["processing_time"],
            job_id,
        ),
    )
    conn.commit()
    return {"message": "Updated"}


@app.delete("/api/jobs/{job_id}")
def delete_job(job_id: int, _user: dict = Depends(verify_auth)):
    conn = get_connection()
    existing = conn.execute(
        "SELECT id FROM jobs WHERE id = ?", (job_id,)
    ).fetchone()
    if not existing:
        raise HTTPException(status_code=404, detail="Job not found")
    conn.execute("DELETE FROM jobs WHERE id = ?", (job_id,))
    conn.commit()
    return {"message": "Deleted"}


@app.get("/api/stats")
def get_stats(_user: dict = Depends(verify_auth)):
    conn = get_connection()
    total = conn.execute("SELECT COUNT(*) as c FROM jobs").fetchone()["c"]
    success = conn.execute(
        "SELECT COUNT(*) as c FROM jobs WHERE status = 'SUCCESS'"
    ).fetchone()["c"]
    failed = conn.execute(
        "SELECT COUNT(*) as c FROM jobs WHERE status = 'FAILED'"
    ).fetchone()["c"]
    processing = conn.execute(
        "SELECT COUNT(*) as c FROM jobs WHERE status = 'PROCESSING'"
    ).fetchone()["c"]
    avg_row = conn.execute(
        "SELECT ROUND(AVG(processing_time), 2) as avg FROM jobs WHERE processing_time > 0"
    ).fetchone()
    avg_time = avg_row["avg"] if avg_row["avg"] is not None else 0
    by_user = conn.execute(
        """SELECT j.user_id, s.full_name as student_name, COUNT(*) as count
           FROM jobs j
           LEFT JOIN students s ON CAST(j.user_id AS INTEGER) = s.id
           GROUP BY j.user_id ORDER BY count DESC LIMIT 20"""
    ).fetchall()

    return {
        "total": total,
        "success": success,
        "failed": failed,
        "processing": processing,
        "avgTime": avg_time,
        "byUser": [dict(r) for r in by_user],
    }


@app.get("/api/students")
def list_students(_user: dict = Depends(verify_auth)):
    conn = get_connection()
    rows = conn.execute("SELECT * FROM students ORDER BY id").fetchall()
    return [dict(r) for r in rows]


@app.get("/api/students/{student_id}")
def get_student(student_id: int, _user: dict = Depends(verify_auth)):
    conn = get_connection()
    row = conn.execute(
        "SELECT * FROM students WHERE id = ?", (student_id,)
    ).fetchone()
    if not row:
        raise HTTPException(status_code=404, detail="Student not found")
    return dict(row)


@app.post("/api/seed-students")
def seed_students(req: SeedStudentsRequest, _user: dict = Depends(verify_auth)):
    conn = get_connection()
    students = req.students
    for s in students:
        conn.execute(
            "INSERT OR REPLACE INTO students (id, full_name, birth_date, class_name, school, school_year) VALUES (?, ?, ?, ?, ?, ?)",
            (
                s.get("id"),
                s.get("full_name", ""),
                s.get("birth_date", ""),
                s.get("class_name", ""),
                s.get("school", ""),
                s.get("school_year", ""),
            ),
        )
    conn.commit()
    return {"message": f"Seeded {len(students)} students"}


@app.post("/api/seed")
def seed_admin():
    conn = get_connection()
    hashed = bcrypt.hashpw(b"admin123", bcrypt.gensalt()).decode("utf-8")
    conn.execute(
        "INSERT OR IGNORE INTO admins (username, password) VALUES (?, ?)",
        ("admin", hashed),
    )
    conn.commit()
    return {"message": "Admin seeded: admin / admin123"}


# ---------------------------------------------------------------------------
# Dashboard endpoints
# ---------------------------------------------------------------------------

@app.get("/api/dashboard/logs")
def dashboard_logs(
    user_id: Optional[str] = None,
    endpoint: Optional[str] = None,
    name: Optional[str] = None,
    date_from: Optional[str] = None,
    date_to: Optional[str] = None,
    page: int = 1,
    limit: int = 50,
    sort: str = "desc",
    _user: dict = Depends(verify_auth),
):
    conn = get_connection()
    where = []
    params: List[Any] = []

    if user_id:
        where.append("j.user_id = ?")
        params.append(user_id)
    if endpoint:
        where.append("j.endpoint = ?")
        params.append(endpoint)
    if name:
        where.append("s.full_name LIKE ?")
        params.append(f"%{name}%")
    if date_from:
        where.append("j.created_at >= ?")
        params.append(date_from)
    if date_to:
        where.append("j.created_at <= ?")
        params.append(f"{date_to} 23:59:59")

    where_clause = ("WHERE " + " AND ".join(where)) if where else ""
    order_dir = "ASC" if sort == "asc" else "DESC"
    offset = (page - 1) * limit

    rows = conn.execute(
        f"""SELECT j.*, s.id as student_id, s.full_name as student_name,
                   s.class_name, s.school, s.school_year, s.birth_date
            FROM jobs j
            LEFT JOIN students s ON CAST(j.user_id AS INTEGER) = s.id
            {where_clause}
            ORDER BY j.created_at {order_dir} LIMIT ? OFFSET ?""",
        (*params, limit, offset),
    ).fetchall()

    count_row = conn.execute(
        f"""SELECT COUNT(*) as total
            FROM jobs j
            LEFT JOIN students s ON CAST(j.user_id AS INTEGER) = s.id
            {where_clause}""",
        params,
    ).fetchone()

    data = []
    for row in rows:
        student = None
        if row["student_id"]:
            student = {
                "id": row["student_id"],
                "full_name": row["student_name"],
                "class_name": row["class_name"],
                "school": row["school"],
                "school_year": row["school_year"],
                "badges": [],
            }
        data.append(
            {
                "id": row["id"],
                "user_id": row["user_id"],
                "endpoint": row["endpoint"],
                "method": "POST",
                "ip_address": "",
                "status": row["status"],
                "error_message": row["error_message"],
                "processing_time": row["processing_time"],
                "created_at": row["created_at"],
                "finished_at": row["finished_at"],
                "request_body": row["request_body"],
                "response_body": row["response_body"],
                "student": student,
            }
        )

    return {
        "data": data,
        "total": count_row["total"],
        "page": page,
        "limit": limit,
    }


@app.get("/api/dashboard/stats")
def dashboard_stats(_user: dict = Depends(verify_auth)):
    conn = get_connection()
    total = conn.execute("SELECT COUNT(*) as c FROM jobs").fetchone()["c"]
    by_user_rows = conn.execute(
        """SELECT j.user_id, s.id as student_id, s.full_name,
                  s.class_name, s.school, s.school_year, COUNT(*) as count
           FROM jobs j
           LEFT JOIN students s ON CAST(j.user_id AS INTEGER) = s.id
           GROUP BY j.user_id ORDER BY count DESC LIMIT 20"""
    ).fetchall()
    by_endpoint_rows = conn.execute(
        """SELECT endpoint, COUNT(*) as count
           FROM jobs WHERE endpoint != ''
           GROUP BY endpoint ORDER BY count DESC"""
    ).fetchall()

    by_user = []
    for u in by_user_rows:
        student = None
        if u["student_id"]:
            student = {
                "id": u["student_id"],
                "full_name": u["full_name"],
                "class_name": u["class_name"],
                "school": u["school"],
                "school_year": u["school_year"],
                "badges": [],
            }
        by_user.append({"user_id": u["user_id"], "count": u["count"], "student": student})

    by_endpoint = [
        {"endpoint": ep["endpoint"], "count": ep["count"]}
        for ep in by_endpoint_rows
    ]

    return {"total": total, "by_user": by_user, "by_endpoint": by_endpoint}


@app.get("/api/dashboard/users")
async def dashboard_users(_user: dict = Depends(verify_auth)):
    users = await fetch_summer_users_async()
    return users


@app.post("/api/sync-students")
def sync_students_endpoint(_user: dict = Depends(verify_auth)):
    result = sync_students()
    return result


# ---------------------------------------------------------------------------
# Startup
# ---------------------------------------------------------------------------

if __name__ == "__main__":
    import uvicorn

    uvicorn.run(app, host="0.0.0.0", port=9012)
