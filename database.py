"""Status pekerjaan render di Supabase (REST API, hanya dari server)."""
import os
from datetime import datetime, timezone

import requests


class SupabaseJobs:
    def __init__(self, url, key, session=None):
        self.url = url.rstrip("/") + "/rest/v1/render_jobs"
        self.http = session or requests.Session()
        self.headers = {"apikey": key}
        if key.startswith("eyJ"):  # kunci service_role lama (JWT)
            self.headers["Authorization"] = f"Bearer {key}"

    def save(self, job):
        row = {k: job[k] for k in ("id", "title", "hours", "status", "progress", "error")}
        row["data"] = {k: v for k, v in job.items() if k != "record"}
        now = datetime.now(timezone.utc)
        row["updated_at"] = now.isoformat()
        row["created_at"] = datetime.fromtimestamp(job["created"], timezone.utc).isoformat()
        r = self.http.post(self.url, json=row, params={"on_conflict": "id"}, timeout=30,
                           headers={**self.headers,
                                    "Prefer": "resolution=merge-duplicates,return=minimal"})
        if r.status_code >= 300:
            raise RuntimeError(f"Supabase {r.status_code}: {r.text[:300]}")

    def load(self, limit=100):
        """Pekerjaan terbaru, urut dari yang paling lama."""
        r = self.http.get(self.url, headers=self.headers, timeout=30, params={
            "select": "data", "order": "created_at.desc", "limit": limit})
        if r.status_code != 200:
            raise RuntimeError(f"Supabase {r.status_code}: {r.text[:300]}")
        return [row["data"] for row in reversed(r.json())]


def from_env():
    url = os.getenv("SUPABASE_URL", "").strip()
    key = os.getenv("SUPABASE_SECRET_KEY", "").strip()
    return SupabaseJobs(url, key) if url and key else None
