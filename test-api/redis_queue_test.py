"""Unit tests for the Redis-backed one-shot queue."""

import importlib.util
import json
import os
import sys
import types
import unittest
from pathlib import Path

PROJECT_ROOT = Path(__file__).resolve().parents[1]
MODULE_PATH = PROJECT_ROOT / "custom_api" / "custom_api_v2.py"

os.environ.setdefault("ACESTEP_SKIP_MODELS", "1")
os.environ.setdefault("REDIS_QUEUE_KEY", "test:acestep:queue")
os.environ.setdefault("REDIS_TASK_KEY_PREFIX", "test:acestep:task:")
os.environ.setdefault("REDIS_TASK_TTL_SECONDS", "60")


def _install_import_stubs():
    """Install lightweight stubs for heavy optional imports."""
    loguru = types.ModuleType("loguru")
    loguru.logger = types.SimpleNamespace(
        info=lambda *args, **kwargs: None,
        warning=lambda *args, **kwargs: None,
        error=lambda *args, **kwargs: None,
        debug=lambda *args, **kwargs: None,
    )
    sys.modules.setdefault("loguru", loguru)

    handler_mod = types.ModuleType("acestep.handler")
    handler_mod.AceStepHandler = object
    sys.modules.setdefault("acestep.handler", handler_mod)

    llm_mod = types.ModuleType("acestep.llm_inference")
    llm_mod.LLMHandler = object
    sys.modules.setdefault("acestep.llm_inference", llm_mod)

    inference_mod = types.ModuleType("acestep.inference")
    inference_mod.create_sample = lambda *args, **kwargs: None
    inference_mod.generate_music = lambda *args, **kwargs: None
    inference_mod.GenerationParams = object
    inference_mod.GenerationConfig = object
    sys.modules.setdefault("acestep.inference", inference_mod)


def _load_module():
    _install_import_stubs()
    spec = importlib.util.spec_from_file_location("custom_api_v2_test", MODULE_PATH)
    module = importlib.util.module_from_spec(spec)
    sys.modules[spec.name] = module
    assert spec.loader is not None
    spec.loader.exec_module(module)
    return module


class FakeRedisClient:
    """In-memory Redis stand-in for queue unit tests."""

    def __init__(self):
        self.data = {}
        self.lists = {}
        self.counters = {}

    def auth(self):
        return None

    def select(self):
        return None

    def ping(self):
        return True

    def set(self, key, value, *, ex=None):
        self.data[key] = value
        return True

    def get(self, key):
        return self.data.get(key)

    def rpush(self, key, value):
        self.lists.setdefault(key, []).append(value)
        return len(self.lists[key])

    def blpop(self, key, timeout=0):
        queue = self.lists.get(key, [])
        if not queue:
            return None
        value = queue.pop(0)
        return [key, value]

    def incr(self, key):
        self.counters[key] = self.counters.get(key, 0) + 1
        return self.counters[key]


class RedisQueueTest(unittest.TestCase):
    """Verify the Redis queue contract used by /one-shot."""

    def setUp(self):
        self.module = _load_module()
        self.redis = FakeRedisClient()
        self.module._redis_client = self.redis

    def test_next_task_id_uses_redis_counter(self):
        self.assertEqual(self.module._next_task_id(), "task1")
        self.assertEqual(self.module._next_task_id(), "task2")
        self.assertEqual(self.redis.counters[self.module.REDIS_COUNTER_KEY], 2)

    def test_queue_insert_and_get_pending_roundtrip(self):
        task_id = "task-123"
        request_json = json.dumps({"query": "calm piano", "user_id": "7"})

        self.module._queue_insert(task_id, request_json)

        stored = json.loads(self.redis.get(self.module._task_key(task_id)))
        self.assertEqual(stored["status"], "queued")
        self.assertEqual(stored["request"], request_json)
        self.assertEqual(self.redis.lists[self.module.REDIS_QUEUE_KEY], [task_id])

        pending = self.module._queue_get_pending()
        self.assertEqual(pending[0], task_id)
        self.assertEqual(pending[1]["query"], "calm piano")

        updated = json.loads(self.redis.get(self.module._task_key(task_id)))
        self.assertEqual(updated["status"], "processing")

    def test_queue_update_persists_final_status_and_result(self):
        task_id = "task-456"
        request_json = json.dumps({"query": "lofi beat"})
        result_json = json.dumps({"success": True, "audios": [{"path": "/tmp/out.mp3"}]})

        self.module._queue_insert(task_id, request_json)
        self.module._queue_update(task_id, "done", result_json)

        payload = json.loads(self.redis.get(self.module._task_key(task_id)))
        self.assertEqual(payload["status"], "done")
        self.assertEqual(json.loads(payload["result"]), json.loads(result_json))

    def test_get_task_status_returns_404_for_missing_task(self):
        with self.assertRaises(self.module.HTTPException) as ctx:
            self.module.get_task_status("missing-task")
        self.assertEqual(ctx.exception.status_code, 404)


if __name__ == "__main__":
    unittest.main()
