#!/usr/bin/env python3
"""ACE-Step Custom FastAPI server with task queue support."""

import concurrent.futures
import json
import os
import sqlite3
import sys
import threading
import time as time_module

import urllib.request
from contextlib import asynccontextmanager
from datetime import datetime
from typing import Any, Optional

import numpy as np
from fastapi import FastAPI, HTTPException, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, JSONResponse
from fastapi.encoders import jsonable_encoder
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field

try:
    from dotenv import load_dotenv
    load_dotenv()
except ImportError:
    pass

SKIP_MODELS = os.getenv("ACESTEP_SKIP_MODELS", "").lower() in ("1", "true", "yes")

_PROJECT_ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, _PROJECT_ROOT)

OUTPUT_DIR = os.path.abspath(os.getenv("OUTPUT_DIR", os.path.join(_PROJECT_ROOT, "output_v2")))

ADMIN_BACKEND_URL = os.getenv("ADMIN_BACKEND_URL", "http://localhost:4000")
ADMIN_TOKEN = os.getenv("ADMIN_TOKEN", "").strip()

WORKER_CONCURRENCY = int(os.getenv("WORKER_CONCURRENCY", "1"))

_req_counter = 0

# SQLite queue for /one-shot (no Redis needed)
_QUEUE_DB = os.path.join(os.path.dirname(os.path.abspath(__file__)), "task_queue.db")
_queue_lock = threading.Lock()
_worker_started = False

def _init_queue_db():
    with _queue_lock:
        db = sqlite3.connect(_QUEUE_DB, check_same_thread=False)
        db.execute("PRAGMA journal_mode=WAL")
        db.execute("""CREATE TABLE IF NOT EXISTS tasks (
            id TEXT PRIMARY KEY,
            status TEXT NOT NULL DEFAULT 'pending',
            request TEXT,
            result TEXT,
            created_at TEXT NOT NULL,
            updated_at TEXT NOT NULL
        )""")
        db.execute("CREATE INDEX IF NOT EXISTS idx_tasks_status ON tasks(status)")
        db.commit()
        return db

def _queue_insert(db, task_id, request_json):
    now = datetime.utcnow().isoformat()
    with _queue_lock:
        db.execute("INSERT INTO tasks (id, status, request, created_at, updated_at) VALUES (?, 'pending', ?, ?, ?)",
                   (task_id, request_json, now, now))
        db.commit()

def _queue_update(db, task_id, status, result_json=None):
    now = datetime.utcnow().isoformat()
    with _queue_lock:
        if result_json:
            db.execute("UPDATE tasks SET status=?, result=?, updated_at=? WHERE id=?",
                       (status, result_json, now, task_id))
        else:
            db.execute("UPDATE tasks SET status=?, updated_at=? WHERE id=?",
                       (status, now, task_id))
        db.commit()

def _queue_get_pending(db):
    with _queue_lock:
        row = db.execute("SELECT id, request FROM tasks WHERE status='pending' ORDER BY created_at LIMIT 1").fetchone()
        if row:
            db.execute("UPDATE tasks SET status='processing', updated_at=? WHERE id=?",
                       (datetime.utcnow().isoformat(), row[0]))
            db.commit()
        return row

def _queue_poll(db, task_id, timeout=300):
    deadline = time_module.time() + timeout
    while time_module.time() < deadline:
        with _queue_lock:
            row = db.execute("SELECT status, result FROM tasks WHERE id=?", (task_id,)).fetchone()
        if not row:
            return None
        status, result = row
        if status == "done":
            return json.loads(result) if result else {}
        if status == "failed":
            return json.loads(result) if result else {"error": "Processing failed"}
        time_module.sleep(1)
    return None

from acestep.handler import AceStepHandler
from acestep.llm_inference import LLMHandler
from acestep.inference import (
    create_sample,
    generate_music,
    GenerationParams,
    GenerationConfig,
)

# ---------------------------------------------------------------------------
# Pydantic models
# ---------------------------------------------------------------------------

class TaskQueuedResponse(BaseModel):
    task_id: str
    status: str = "queued"

class TaskStatusResponse(BaseModel):
    task_id: str
    status: str
    result: Optional[dict] = None

class SampleRequest(BaseModel):
    query: str = Field(..., description="Natural language music description")
    temperature: float = 0.85
    user_id: str = ""

class SampleResponse(BaseModel):
    caption: str = ""
    lyrics: str = ""
    bpm: Optional[int] = None
    duration: Optional[float] = None
    key_scale: str = ""
    time_signature: str = ""
    success: bool = True
    error: Optional[str] = None

class GenerateRequest(BaseModel):
    caption: str = Field(..., description="Music caption")
    lyrics: str = ""
    duration: int = 30
    bpm: int = 0
    key_scale: str = ""
    time_signature: str = ""
    vocal_language: str = "en"
    task_type: str = "text2music"
    thinking: bool = True
    inference_steps: int = 8
    guidance_scale: float = 7.0
    seed: int = -1
    batch_size: int = 1
    audio_format: str = "mp3"
    lm_temperature: float = 0.85
    save_dir: str = ""
    student_key: str = ""
    user_id: str = ""

class GenerateResponse(BaseModel):
    audios: list[dict] = Field(default_factory=list, description="List of {path, key, sample_rate, params}")
    extra_outputs: dict = Field(default_factory=dict)
    success: bool = True
    error: Optional[str] = None

class FormatRequest(BaseModel):
    prompt: str = Field(..., description="Caption/prompt to enhance")
    lyrics: str = ""
    temperature: float = 0.85
    user_id: str = ""

class FormatResponse(BaseModel):
    caption: str = ""
    lyrics: str = ""
    bpm: Optional[int] = None
    duration: Optional[float] = None
    key_scale: str = ""
    time_signature: str = ""
    success: bool = True
    error: Optional[str] = None

class OneShotRequest(BaseModel):
    query: str = Field(..., description="Natural language music description")
    instrumental: bool = False
    vocal_language: str = "en"
    duration: int = 30
    thinking: bool = True
    batch_size: int = 1
    audio_format: str = "mp3"
    save_dir: str = ""
    user_id: str = ""

class OneShotResponse(BaseModel):
    caption: str = ""
    lyrics: str = ""
    bpm: Optional[int] = None
    audios: list[dict] = Field(default_factory=list)
    success: bool = True
    error: Optional[str] = None

# ---------------------------------------------------------------------------
# Helpers
# ---------------------------------------------------------------------------

def _to_url_path(fs_path: str) -> str:
    """Convert a filesystem path under OUTPUT_DIR to a URL path."""
    fs_path = os.path.abspath(fs_path)
    out = os.path.abspath(OUTPUT_DIR)
    if fs_path.startswith(out):
        rel = os.path.relpath(fs_path, out)
        return f"/outputs/{rel}"
    return fs_path


def _save_metadata(save_dir: str, req: Any, audios: list[dict], *, generated: Optional[dict] = None) -> str:
    """Save a metadata JSON file alongside generated audio files."""
    input_data = req.model_dump() if hasattr(req, "model_dump") else dict(req)
    input_data.pop("student_key", None)
    input_data.pop("save_dir", None)
    metadata = {
        "timestamp": datetime.now().isoformat(),
        "input": input_data,
        "output": {
            "audios": [
                {"path": _to_url_path(a["path"]), "key": a["key"], "sample_rate": a.get("sample_rate")}
                for a in audios if a.get("path")
            ],
        },
    }
    if generated:
        metadata["output"]["generated"] = generated
    meta_path = os.path.join(save_dir, "metadata.json")
    with open(meta_path, "w", encoding="utf-8") as f:
        json.dump(metadata, f, indent=2, ensure_ascii=False)
    return meta_path

def _clean_for_json(obj: Any) -> Any:
    """Recursively convert non-serializable types (torch.Tensor, numpy, etc.)."""
    if isinstance(obj, dict):
        return {k: _clean_for_json(v) for k, v in obj.items()}
    if isinstance(obj, (list, tuple)):
        return [_clean_for_json(v) for v in obj]
    if hasattr(obj, "device"):
        return obj.detach().cpu().float().numpy().tolist()
    if isinstance(obj, np.ndarray):
        return obj.tolist()
    if isinstance(obj, np.integer):
        return int(obj)
    if isinstance(obj, np.floating):
        return float(obj)
    return obj

def _extract_audio_meta(audio: dict) -> dict:
    """Keep only metadata fields from an audio dict; discard large waveform arrays."""
    out = {}
    for key in ("path", "key", "sample_rate"):
        if key in audio:
            out[key] = audio[key]
    params = audio.get("params")
    if params and isinstance(params, dict):
        out["params"] = {k: _clean_for_json(v) for k, v in params.items()}
    return out


def _create_job(user_id: str, endpoint: str, request_body: dict) -> int | None:
    """Create a PROCESSING job and return its ID, or None on failure."""
    if not user_id or not ADMIN_TOKEN:
        return None
    job_id = None
    try:
        payload = json.dumps({
            "user_id": str(user_id),
            "endpoint": endpoint,
            "request_body": json.dumps(request_body),
            "status": "PROCESSING",
        }).encode()
        req = urllib.request.Request(
            f"{ADMIN_BACKEND_URL}/api/jobs",
            data=payload,
            headers={
                "Content-Type": "application/json",
                "Authorization": f"Bearer {ADMIN_TOKEN}",
            },
            method="POST",
        )
        with urllib.request.urlopen(req, timeout=3) as resp:
            job_id = json.loads(resp.read()).get("id")
    except Exception:
        pass
    return job_id


def _finish_job(job_id: int | None, response_body: dict, status: str, error_message: str = "", processing_time: float = 0):
    """Update a job with final status, response, and processing time."""
    if not job_id or not ADMIN_TOKEN:
        return
    def _do():
        try:
            payload = json.dumps({
                "response_body": json.dumps(response_body),
                "status": status,
                "error_message": error_message,
                "processing_time": processing_time,
            }).encode()
            req = urllib.request.Request(
                f"{ADMIN_BACKEND_URL}/api/jobs/{job_id}",
                data=payload,
                headers={
                    "Content-Type": "application/json",
                    "Authorization": f"Bearer {ADMIN_TOKEN}",
                },
                method="PUT",
            )
            urllib.request.urlopen(req, timeout=3)
        except Exception:
            pass
    threading.Thread(target=_do, daemon=True).start()


def _get_user_id(req_body: Any, request: Request) -> str:
    """Extract user_id from body, query param, or student_key."""
    uid = getattr(req_body, "user_id", "") or ""
    if not uid:
        uid = request.query_params.get("user_id", "")
    if not uid:
        uid = getattr(req_body, "student_key", "") or ""
    return uid


# ---------------------------------------------------------------------------
# FastAPI app
# ---------------------------------------------------------------------------

app = FastAPI(
    title="ACE-Step Custom API",
    version="1.0.0",
)

# ---------------------------------------------------------------------------
# CORS — allow all origins so browsers can call from any web frontend
# ---------------------------------------------------------------------------
_CORS_ORIGINS = os.getenv("CORS_ORIGINS", "*").split(",")
app.add_middleware(
    CORSMiddleware,
    allow_origins=_CORS_ORIGINS,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

app.state._initialized = False

# Serve outputs as static files
os.makedirs(OUTPUT_DIR, exist_ok=True)
app.mount("/outputs", StaticFiles(directory=OUTPUT_DIR), name="outputs")


# ---------------------------------------------------------------------------
# Endpoints
# ---------------------------------------------------------------------------

@app.get("/health")
def health():
    if not app.state._initialized:
        return {"status": "loading"}
    return {"status": "ok"}


@app.get("/audio/{path:path}")
def serve_audio(path: str):
    """Serve generated audio files by filesystem path."""
    full_path = os.path.join(OUTPUT_DIR, path)
    if not os.path.isfile(full_path):
        raise HTTPException(404, f"Audio file not found: {path}")
    return FileResponse(full_path)


def _to_dict(obj):
    if hasattr(obj, "to_dict"):
        return obj.to_dict()
    if isinstance(obj, dict):
        return obj
    return _clean_for_json(obj)


@app.post("/sample", response_model=SampleResponse)
def create_music_sample(req: SampleRequest, request: Request):
    _check_initialized()
    _check_models_ready()
    user_id = _get_user_id(req, request)
    job_id = _create_job(user_id, "/sample", req.model_dump())
    start_t = time_module.time()
    result = create_sample(
        app.state.handler.llm_handler,
        req.query,
        temperature=req.temperature,
    )
    cleaned = _to_dict(result) if result else {}
    resp = SampleResponse(
        caption=cleaned.get("caption", ""),
        lyrics=cleaned.get("lyrics", ""),
        bpm=cleaned.get("bpm"),
        duration=cleaned.get("duration"),
        key_scale=cleaned.get("key_scale", ""),
        time_signature=cleaned.get("time_signature", ""),
        success=cleaned.get("success", bool(cleaned)),
        error=cleaned.get("error"),
    )
    elapsed = round(time_module.time() - start_t, 2)
    status = "SUCCESS" if resp.success else "FAILED"
    _finish_job(job_id, resp.model_dump(), status, error_message=resp.error or "", processing_time=elapsed)
    return resp


@app.post("/format", response_model=FormatResponse)
def format_prompt(req: FormatRequest, request: Request):
    _check_initialized()
    _check_models_ready()
    user_id = _get_user_id(req, request)
    job_id = _create_job(user_id, "/format", req.model_dump())
    start_t = time_module.time()
    result = create_sample(
        app.state.handler.llm_handler,
        req.prompt,
        lyrics=req.lyrics or "",
        temperature=req.temperature,
    )
    cleaned = _to_dict(result) if result else {}
    resp = FormatResponse(
        caption=cleaned.get("caption", ""),
        lyrics=cleaned.get("lyrics", ""),
        bpm=cleaned.get("bpm"),
        duration=cleaned.get("duration"),
        key_scale=cleaned.get("key_scale", ""),
        time_signature=cleaned.get("time_signature", ""),
        success=cleaned.get("success", bool(cleaned)),
        error=cleaned.get("error"),
    )
    elapsed = round(time_module.time() - start_t, 2)
    status = "SUCCESS" if resp.success else "FAILED"
    _finish_job(job_id, resp.model_dump(), status, error_message=resp.error or "", processing_time=elapsed)
    return resp


@app.post("/generate", response_model=GenerateResponse)
def generate(req: GenerateRequest, request: Request):
    global _req_counter
    _req_counter += 1
    n = _req_counter
    user_id = _get_user_id(req, request)
    print(f"[#{n}] POST /generate  user_id={user_id}")
    _check_initialized()
    _check_models_ready()
    job_id = _create_job(user_id, "/generate", req.model_dump())
    start_t = time_module.time()
    try:
        from datetime import datetime as dt
        base = req.save_dir if req.save_dir else os.path.join(OUTPUT_DIR, "generated")
        save_dir = os.path.join(base, dt.now().strftime("%Y%m%d_%H%M%S"))
        os.makedirs(save_dir, exist_ok=True)

        params = GenerationParams(
            caption=req.caption,
            lyrics=req.lyrics,
            duration=req.duration,
            bpm=req.bpm,
            keyscale=req.key_scale,
            timesignature=req.time_signature,
            vocal_language=req.vocal_language,
            task_type=req.task_type,
            thinking=req.thinking,
            inference_steps=req.inference_steps,
            guidance_scale=req.guidance_scale,
            seed=req.seed,
            lm_temperature=req.lm_temperature,
        )
        config = GenerationConfig(
            batch_size=req.batch_size,
            audio_format=req.audio_format,
        )
        result = generate_music(
            app.state.handler, app.state.handler.llm_handler,
            params, config, save_dir=save_dir,
        )
        r = result.to_dict() if hasattr(result, "to_dict") else {}
        audios = [_extract_audio_meta(a) for a in r.get("audios", [])]
        extra = _clean_for_json(r.get("extra_outputs", {}))

        if audios:
            _save_metadata(save_dir, req, audios)

        for a in audios:
            if "path" in a:
                a["path"] = _to_url_path(a["path"])

        elapsed = round(time_module.time() - start_t, 2)
        paths = [a.get("path", "?") for a in audios]
        print(f"[#{n}] 200 OK /generate {' '.join(paths)} ({elapsed}s)")
        _finish_job(job_id, {"success": True, "audios": audios}, "SUCCESS", processing_time=elapsed)
        return GenerateResponse(audios=audios, extra_outputs=extra, success=True)
    except Exception as e:
        elapsed = round(time_module.time() - start_t, 2)
        print(f"[#{n}] ERROR /generate: {e} ({elapsed}s)")
        _finish_job(job_id, {"error": str(e)}, "FAILED", error_message=str(e), processing_time=elapsed)
        return GenerateResponse(success=False, error=str(e))


@app.post("/one-shot")
def one_shot(req: OneShotRequest, request: Request):
    global _req_counter
    _req_counter += 1
    n = _req_counter
    user_id = _get_user_id(req, request)
    _check_initialized()
    _check_models_ready()

    if not _worker_started:
        return JSONResponse(status_code=503, content={"success": False, "error": "Queue worker not started"})

    task_id = f"task{n}"
    db = _queue_db
    _queue_insert(db, task_id, json.dumps(req.model_dump()))

    print(f"[#{n}] POST /one-shot  user_id={user_id} (queued as {task_id})")

    return {"task_id": task_id, "status": "queued"}


@app.get("/task/{task_id}")
def get_task_status(task_id: str):
    db = _queue_db
    with _queue_lock:
        row = db.execute("SELECT status, result FROM tasks WHERE id=?", (task_id,)).fetchone()
    if not row:
        raise HTTPException(404, f"Task {task_id} not found")
    status, result_json = row
    resp = {"task_id": task_id, "status": status}
    if result_json:
        resp["result"] = json.loads(result_json)
    return resp





# ---------------------------------------------------------------------------
# SQLite queue helpers
# ---------------------------------------------------------------------------

_queue_db = None


def _process_one_shot_task(task_id, req_data):
    """Process one queued one-shot task. Called by worker thread."""
    user_id = req_data.get("user_id", "")
    query = req_data.get("query", "")
    instrumental = req_data.get("instrumental", False)
    vocal_language = req_data.get("vocal_language", "en")
    duration = req_data.get("duration", 30)
    thinking = req_data.get("thinking", True)
    batch_size = req_data.get("batch_size", 1)
    audio_format = req_data.get("audio_format", "mp3")
    save_dir = req_data.get("save_dir", "")

    handler = app.state.handler
    llm_handler = handler.llm_handler
    job_id = _create_job(user_id, "/one-shot", req_data)
    start_t = time_module.time()

    try:
        sample_result = create_sample(llm_handler, query, instrumental=instrumental, vocal_language=vocal_language)
        cleaned_sample = (sample_result.to_dict() if hasattr(sample_result, "to_dict") else
                          _clean_for_json(sample_result)) if sample_result else {}
        caption = cleaned_sample.get("caption", "")
        lyrics = cleaned_sample.get("lyrics", "")
        bpm = cleaned_sample.get("bpm")

        if not caption:
            elapsed = round(time_module.time() - start_t, 2)
            _finish_job(job_id, {"error": "Failed to generate caption"}, "FAILED",
                        error_message="Failed to generate caption", processing_time=elapsed)
            return {"success": False, "error": "Failed to generate caption from query"}

        from datetime import datetime as dt
        base = save_dir if save_dir else os.path.join(OUTPUT_DIR, "generated")
        save_dir_path = os.path.join(base, dt.now().strftime("%Y%m%d_%H%M%S"))
        os.makedirs(save_dir_path, exist_ok=True)

        params = GenerationParams(
            caption=caption, lyrics=lyrics, duration=duration,
            bpm=bpm or 0, keyscale=cleaned_sample.get("keyscale", ""),
            timesignature=cleaned_sample.get("timesignature", ""),
            vocal_language=vocal_language, task_type="text2music",
            thinking=thinking, inference_steps=8, guidance_scale=7.0,
            seed=-1, lm_temperature=0.85,
        )
        config = GenerationConfig(batch_size=batch_size, audio_format=audio_format)
        gen_result = generate_music(handler, llm_handler, params, config, save_dir=save_dir_path)
        r = gen_result.to_dict() if hasattr(gen_result, "to_dict") else {}
        audios = [_extract_audio_meta(a) for a in r.get("audios", [])]

        if audios:
            meta_input = dict(req_data)
            _save_metadata(save_dir_path, meta_input, audios, generated={
                "caption": caption, "lyrics": lyrics, "bpm": bpm,
                "keyscale": cleaned_sample.get("keyscale", ""),
                "timesignature": cleaned_sample.get("timesignature", ""),
                "lm_metadata": cleaned_sample,
            })

        for a in audios:
            if "path" in a:
                a["path"] = _to_url_path(a["path"])

        elapsed = round(time_module.time() - start_t, 2)
        _finish_job(job_id, {"success": True, "audios": audios}, "SUCCESS", processing_time=elapsed)
        return {
            "caption": caption, "lyrics": lyrics, "bpm": bpm,
            "audios": audios, "success": True,
            "_dir": save_dir_path,
        }

    except Exception as e:
        elapsed = round(time_module.time() - start_t, 2)
        print(f"[worker] Task {task_id} failed: {e} ({elapsed}s)")
        _finish_job(job_id, {"error": str(e)}, "FAILED", error_message=str(e), processing_time=elapsed)
        return {"success": False, "error": str(e), "_dir": ""}


def _worker_loop():
    """Background thread: poll SQLite and process tasks with up to WORKER_CONCURRENCY workers."""
    db = sqlite3.connect(_QUEUE_DB, check_same_thread=False)
    db.execute("PRAGMA journal_mode=WAL")
    executor = concurrent.futures.ThreadPoolExecutor(
        max_workers=WORKER_CONCURRENCY, thread_name_prefix="gen"
    )
    futures = {}
    max_queued = WORKER_CONCURRENCY * 2
    completed_count = 0
    print(f"[worker] Queue worker started (concurrency={WORKER_CONCURRENCY}), waiting for tasks...")
    while True:
        try:
            row = None
            if len(futures) < max_queued:
                row = _queue_get_pending(db)
                if row:
                    task_id, req_json = row
                    req_data = json.loads(req_json)
                    future = executor.submit(_process_one_shot_task, task_id, req_data)
                    futures[future] = {"task_id": task_id, "req_data": req_data}
            done = {f for f in futures if f.done()}
            for f in done:
                task_id = futures[f]["task_id"]
                try:
                    task_result = f.result()
                except Exception as e:
                    print(f"[worker] Task {task_id} exception: {e}")
                    task_result = {"success": False, "error": str(e), "_dir": ""}
                completed_count += 1
                status_mark = "✅" if task_result.get("success") else "❌"
                out_dir = task_result.get("_dir", "") or "?"
                print(f"[worker] {status_mark} #{completed_count} {os.path.basename(out_dir)} ({task_id[:8]})")
                _queue_update(db, task_id,
                              "done" if task_result.get("success") else "failed",
                              json.dumps(_clean_for_json(task_result)))
                del futures[f]
            if not row and not futures:
                time_module.sleep(0.2)
            elif futures:
                time_module.sleep(0.05)
        except Exception as e:
            print(f"[worker] Error: {e}")
            time_module.sleep(1)


# ---------------------------------------------------------------------------
# Internal helpers
# ---------------------------------------------------------------------------

def _check_initialized():
    if not app.state._initialized:
        raise HTTPException(503, "Server still loading models. Try again in a moment.")


def _check_models_ready():
    if getattr(app.state, "_models_ready", False):
        return
    raise HTTPException(503, "Models not ready yet.")


# ---------------------------------------------------------------------------
# Lifespan: on startup, initialize models & Redis
# ---------------------------------------------------------------------------

@app.on_event("startup")
def startup():
    print("[custom_api] Starting up...")
    os.makedirs(OUTPUT_DIR, exist_ok=True)

    if not SKIP_MODELS:
        print("[custom_api] Initializing AceStepHandler...")
        try:
            handler = AceStepHandler()
            config_path = os.getenv("ACESTEP_CONFIG_PATH", "acestep-v15-turbo")
            status, ok = handler.initialize_service(
                project_root=_PROJECT_ROOT,
                config_path=config_path,
                device="cuda",
            )
            if not ok:
                raise RuntimeError(f"DiT init failed: {status}")
            print(f"[custom_api] DiT ready: {status}")
            app.state.handler = handler

            print("[custom_api] Initializing LLMHandler...")
            llm_handler = LLMHandler()
            checkpoint_dir = os.path.join(_PROJECT_ROOT, "checkpoints")
            lm_model_path = os.getenv("ACESTEP_LM_MODEL_PATH", "acestep-5Hz-lm-0.6B")
            lm_status, lm_ok = llm_handler.initialize(
                checkpoint_dir=checkpoint_dir,
                lm_model_path=lm_model_path,
                backend=os.getenv("ACESTEP_LM_BACKEND", "vllm"),
                device="cuda",
            )
            if lm_ok:
                print(f"[custom_api] LLM ready: {lm_status}")
            else:
                print(f"[custom_api] LLM warning: {lm_status}")
            app.state.handler.llm_handler = llm_handler
            app.state._models_ready = True
            print("[custom_api] Models ready.")
        except Exception as e:
            print(f"[custom_api] Model init failed: {e}")
            app.state._models_ready = False
    else:
        print("[custom_api] SKIP_MODELS is set — running in queue-only mode.")
        app.state._models_ready = False

    # Start SQLite queue worker
    global _worker_started, _queue_db
    _queue_db = _init_queue_db()
    t = threading.Thread(target=_worker_loop, daemon=True)
    t.start()
    _worker_started = True
    print(f"[custom_api] SQLite queue worker started (concurrency={WORKER_CONCURRENCY}).")

    app.state._initialized = True
    print("[custom_api] Startup complete. Ready to serve.")


@app.on_event("shutdown")
def shutdown():
    print("[custom_api] Shutting down...")


if __name__ == "__main__":
    import uvicorn
    host = os.getenv("API_HOST", "0.0.0.0")
    port = int(os.getenv("API_PORT", "9063"))
    print(f"[custom_api] Starting on {host}:{port}")
    uvicorn.run(app, host=host, port=port, log_level="info", access_log=True)
