"""Penyimpanan Google Drive (REST API) atau folder lokal untuk uji coba."""
import json
import os
import shutil
import threading
import time

import requests

API = "https://www.googleapis.com/drive/v3"
UPLOAD = "https://www.googleapis.com/upload/drive/v3/files"
TOKEN_URL = "https://oauth2.googleapis.com/token"
FOLDER = "application/vnd.google-apps.folder"
CHUNK = 16 * 1024 * 1024  # kelipatan 256 KB, syarat upload resumable


class DriveStorage:
    def __init__(self, client_id, client_secret, refresh_token,
                 root_name="Studio Instrumen", session=None):
        self.cred = (client_id, client_secret, refresh_token)
        self.root_name = root_name
        self.http = session or requests.Session()
        self._token, self._expires = None, 0
        self._folders = {}
        self._public_files = set()
        self._lock = threading.RLock()

    def _headers(self):
        with self._lock:
            if time.time() > self._expires - 60:
                cid, secret, refresh = self.cred
                r = self.http.post(TOKEN_URL, timeout=60, data={
                    "client_id": cid, "client_secret": secret,
                    "refresh_token": refresh, "grant_type": "refresh_token"})
                if r.status_code != 200:
                    raise RuntimeError(f"Login Google Drive gagal: {r.text[:300]}")
                self._token = r.json()["access_token"]
                self._expires = time.time() + r.json().get("expires_in", 3600)
            return {"Authorization": f"Bearer {self._token}"}

    def _call(self, method, url, ok=(200, 204), **kw):
        """Request dengan percobaan ulang untuk gangguan sementara."""
        extra = kw.pop("headers", {})
        kw.setdefault("timeout", 300)
        for attempt in range(5):
            try:
                r = self.http.request(method, url, headers={**self._headers(), **extra}, **kw)
                if r.status_code in ok:
                    return r
                if r.status_code != 429 and r.status_code < 500:
                    raise RuntimeError(f"Google Drive {r.status_code}: {r.text[:300]}")
            except requests.RequestException:
                if attempt == 4:
                    raise
            time.sleep(2 ** attempt)
        raise RuntimeError("Google Drive tidak merespons setelah 5 percobaan")

    def _list(self, query):
        files, page = [], None
        while True:
            params = {"q": query, "pageSize": 200, "spaces": "drive",
                      "orderBy": "createdTime desc",
                      "fields": "nextPageToken,files(id,name,size,createdTime,webViewLink)"}
            if page:
                params["pageToken"] = page
            data = self._call("GET", f"{API}/files", params=params).json()
            files += data.get("files", [])
            page = data.get("nextPageToken")
            if not page:
                return files

    def folder(self, *path):
        """ID folder (dibuat bila belum ada), di bawah folder utama."""
        with self._lock:
            parent = "root"
            for i, name in enumerate((self.root_name, *path)):
                key = (parent, name)
                if key not in self._folders:
                    safe = name.replace("\\", "\\\\").replace("'", "\\'")
                    found = self._list(f"name='{safe}' and '{parent}' in parents and "
                                       f"mimeType='{FOLDER}' and trashed=false")
                    self._folders[key] = found[0]["id"] if found else self._call(
                        "POST", f"{API}/files", json={
                            "name": name, "mimeType": FOLDER, "parents": [parent]}).json()["id"]
                parent = self._folders[key]
            return parent

    def ensure_public(self, file_id):
        """Izinkan pemutar Google Drive menampilkan file melalui tautan."""
        with self._lock:
            if file_id in self._public_files:
                return
            try:
                self._call("POST", f"{API}/files/{file_id}/permissions",
                           json={"type": "anyone", "role": "reader"})
            except RuntimeError as exc:
                if "409" not in str(exc):
                    raise
            self._public_files.add(file_id)

    def upload(self, local, path, name, mime, progress=None):
        size = os.path.getsize(local)
        start = self._call(
            "POST", UPLOAD, params={"uploadType": "resumable"},
            headers={"X-Upload-Content-Type": mime, "X-Upload-Content-Length": str(size)},
            json={"name": name, "parents": [self.folder(*path)]})
        url, sent = start.headers["Location"], 0
        with open(local, "rb") as fh:
            while True:
                fh.seek(sent)
                chunk = fh.read(CHUNK)
                end = sent + len(chunk) - 1
                r = self._call("PUT", url, ok=(200, 201, 308), data=chunk, headers={
                    "Content-Range": f"bytes {sent}-{end}/{size}"})
                if r.status_code != 308:
                    file_id = r.json()["id"]
                    self.ensure_public(file_id)
                    return file_id
                got = r.headers.get("Range")  # byte yang sudah diterima Drive
                sent = int(got.rsplit("-", 1)[1]) + 1 if got else 0
                if progress:
                    progress(sent / size)

    def download(self, file_id, local):
        r = self._call("GET", f"{API}/files/{file_id}", params={"alt": "media"}, stream=True)
        with open(local, "wb") as fh:
            for chunk in r.iter_content(1024 * 1024):
                fh.write(chunk)

    def list(self, path):
        files = self._list(f"'{self.folder(*path)}' in parents and trashed=false "
                            f"and mimeType!='{FOLDER}'")
        for f in files:
            self.ensure_public(f["id"])
        return [{
            "id": f["id"], "name": f["name"], "size": int(f.get("size", 0)),
            "created": f.get("createdTime", ""), "view": f.get("webViewLink"),
            "download": f"https://drive.google.com/uc?export=download&id={f['id']}",
        } for f in files]

    def update_text(self, file_id, text):
        self._call("PATCH", f"{UPLOAD}/{file_id}", params={"uploadType": "media"},
                   data=text.encode(), headers={"Content-Type": "application/json"})

    def read_json(self, file_id):
        return self._call("GET", f"{API}/files/{file_id}", params={"alt": "media"}).json()

    def trash(self, file_id):
        self._call("PATCH", f"{API}/files/{file_id}", json={"trashed": True})


class LocalStorage:
    """Hanya untuk uji coba di komputer sendiri (STORAGE=local)."""

    def __init__(self, root):
        self.root = os.path.abspath(root)
        os.makedirs(self.root, exist_ok=True)

    def _abs(self, file_id):
        p = os.path.abspath(os.path.join(self.root, file_id))
        if not p.startswith(self.root + os.sep):
            raise ValueError("ID file tidak valid")
        return p

    def upload(self, local, path, name, mime, progress=None):
        file_id = "/".join([*path, name])
        os.makedirs(os.path.dirname(self._abs(file_id)), exist_ok=True)
        shutil.copy(local, self._abs(file_id))
        return file_id

    def download(self, file_id, local):
        shutil.copy(self._abs(file_id), local)

    def list(self, path):
        folder = self._abs("/".join(path))
        if not os.path.isdir(folder):
            return []
        items = []
        for name in os.listdir(folder):
            full = os.path.join(folder, name)
            if os.path.isfile(full):
                file_id = "/".join([*path, name])
                url = f"/local/{file_id}"
                items.append({"id": file_id, "name": name, "size": os.path.getsize(full),
                              "created": time.strftime("%Y-%m-%dT%H:%M:%SZ",
                                                       time.gmtime(os.path.getmtime(full))),
                              "view": url, "download": url})
        return sorted(items, key=lambda x: x["created"], reverse=True)

    def update_text(self, file_id, text):
        with open(self._abs(file_id), "w") as fh:
            fh.write(text)

    def read_json(self, file_id):
        with open(self._abs(file_id)) as fh:
            return json.load(fh)

    def trash(self, file_id):
        os.remove(self._abs(file_id))


def from_env():
    if os.getenv("STORAGE") == "local":
        return LocalStorage(os.getenv("LOCAL_DIR", "data"))
    keys = ("GOOGLE_CLIENT_ID", "GOOGLE_CLIENT_SECRET", "GOOGLE_REFRESH_TOKEN")
    values = [os.getenv(k, "").strip() for k in keys]
    if not all(values):
        return None
    return DriveStorage(*values, root_name=os.getenv("DRIVE_FOLDER", "Studio Instrumen"))
