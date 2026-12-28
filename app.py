"""Studio Instrumen: buat video musik instrumen 1-6 jam."""
import hmac
import logging
import os
import re
import secrets
import shutil
import time
import threading
from functools import wraps
from urllib.parse import urlencode

import requests
from flask import (Flask, abort, jsonify, redirect, render_template, request,
                   send_from_directory, session, url_for)
from werkzeug.middleware.proxy_fix import ProxyFix

import database
import render
import storage as storage_mod
from jobs import Jobs

AUDIO_EXT = {".mp3", ".wav", ".m4a", ".aac", ".flac", ".ogg"}
VIDEO_EXT = {".mp4", ".mov", ".webm"}
SLOTS = 6


def create_app():
    logging.basicConfig(level=logging.INFO)
    password = os.getenv("APP_PASSWORD")
    if not password:
        raise SystemExit("Setel variabel APP_PASSWORD dulu.")
    app = Flask(__name__)
    app.wsgi_app = ProxyFix(app.wsgi_app, x_proto=1, x_host=1)
    app.secret_key = os.getenv("SECRET_KEY") or secrets.token_hex(32)
    app.config.update(
        MAX_CONTENT_LENGTH=int(os.getenv("MAX_UPLOAD_MB", "500")) * 1024 * 1024,
        SESSION_COOKIE_SAMESITE="Lax", SESSION_COOKIE_HTTPONLY=True,
        SESSION_COOKIE_SECURE=bool(os.getenv("RAILWAY_ENVIRONMENT")))

    store = storage_mod.from_env()
    workdir = os.getenv("WORK_DIR", "/tmp/studio")
    jobs = Jobs(store, workdir, database.from_env()) if store else None
    if jobs:
        jobs.restore()
        # Upload YouTube berjalan di thread daemon; thread tidak bertahan saat Railway
        # me-restart container. Pulihkan status "uploading" lama agar bisa dicoba ulang.
        for restored_job in jobs.jobs.values():
            yt = restored_job.get("youtube", {})
            if yt.get("status") == "uploading":
                yt.update(
                    status="failed",
                    step="Upload terputus karena server dimulai ulang.",
                    error="Proses upload terhenti saat server diperbarui. Silakan coba Upload ke YouTube lagi.",
                )
                restored_job["youtube"] = yt
                jobs._save(restored_job)
    failures = []
    allowed_origin = os.getenv("DASHBOARD_ORIGIN", "https://kbzen.pages.dev").rstrip("/")
    supabase_url = os.getenv("SUPABASE_URL", "").rstrip("/")
    supabase_key = os.getenv("SUPABASE_SECRET_KEY", "").strip()

    @app.before_request
    def cors_preflight():
        # Tangani preflight secara eksplisit sebelum autentikasi route.
        if request.method == "OPTIONS" and request.path.startswith("/api/"):
            return app.make_response(("", 204))

    @app.after_request
    def add_cors_headers(response):
        origin = request.headers.get("Origin", "").rstrip("/")
        preview_host = origin.removeprefix("https://")
        preview_label = preview_host.removesuffix(".kbzen.pages.dev")
        preview_origin = (
            origin.startswith("https://")
            and preview_host.endswith(".kbzen.pages.dev")
            and bool(preview_label)
            and "." not in preview_label
        )
        allowed = origin in {"https://kbzen.pages.dev", allowed_origin} or preview_origin

        if allowed and request.path.startswith("/api/"):
            response.headers["Access-Control-Allow-Origin"] = origin
            response.headers["Vary"] = "Origin"
            response.headers["Access-Control-Allow-Methods"] = "GET, POST, OPTIONS"
            # Echo header yang diminta browser agar preflight tidak gagal
            # karena variasi kapitalisasi/nama header.
            requested_headers = request.headers.get("Access-Control-Request-Headers", "")
            response.headers["Access-Control-Allow-Headers"] = (
                requested_headers or "Authorization, Content-Type, apikey, X-Client-Info"
            )
            response.headers["Access-Control-Max-Age"] = "600"

        if request.method == "OPTIONS" and request.path.startswith("/api/"):
            app.logger.info(
                "CORS preflight origin=%s requested_headers=%s allow_origin=%s status=%s",
                origin,
                request.headers.get("Access-Control-Request-Headers", ""),
                response.headers.get("Access-Control-Allow-Origin", ""),
                response.status_code,
            )
        return response

    def valid_supabase_admin():
        auth_header = request.headers.get("Authorization", "")
        if not auth_header.startswith("Bearer ") or not supabase_url or not supabase_key:
            return False
        token = auth_header[7:].strip()
        try:
            u = requests.get(supabase_url + "/auth/v1/user", timeout=10,
                headers={"apikey": supabase_key, "Authorization": "Bearer " + token})
            if u.status_code != 200:
                return False
            user_id = u.json().get("id")
            if not user_id:
                return False
            q = requests.get(supabase_url + "/rest/v1/app_admins", timeout=10,
                params={"select": "user_id", "user_id": "eq." + user_id, "limit": "1"},
                headers={"apikey": supabase_key, "Authorization": "Bearer " + token})
            return q.status_code == 200 and bool(q.json())
        except requests.RequestException:
            app.logger.exception("Validasi token Supabase gagal")
            return False

    def login_required(fn):
        @wraps(fn)
        def wrapper(*a, **kw):
            if not session.get("ok") and not valid_supabase_admin():
                if request.path.startswith("/api/"):
                    return jsonify(error="Sesi Supabase tidak valid atau akun belum terdaftar sebagai admin."), 401
                return redirect(url_for("login"))
            return fn(*a, **kw)
        return wrapper

    @app.route("/login", methods=["GET", "POST"])
    def login():
        error = ""
        if request.method == "POST":
            now = time.time()
            failures[:] = [t for t in failures if now - t < 300]
            if len(failures) >= 10:
                error = "Terlalu banyak percobaan. Tunggu 5 menit."
            elif hmac.compare_digest(request.form.get("password", "").encode(),
                                     password.encode()):
                session["ok"] = True
                return redirect(url_for("create"))
            else:
                failures.append(now)
                error = "Kata sandi salah."
        return render_template("login.html", error=error)

    @app.post("/logout")
    def logout():
        session.clear()
        return redirect(url_for("login"))

    @app.get("/")
    @login_required
    def create():
        return render_template("create.html", page="buat", slots=SLOTS, ready=bool(store))

    @app.get("/video-jadi")
    @login_required
    def finished():
        return render_template("finished.html", page="jadi", ready=bool(store))

    @app.post("/api/jobs")
    @login_required
    def create_job():
        if not jobs:
            return jsonify(error="Google Drive belum terhubung."), 503
        try:
            hours = int(request.form.get("hours", ""))
        except ValueError:
            hours = 0
        if hours not in range(1, 7):
            return jsonify(error="Pilih durasi 1 sampai 6 jam."), 400
        title = re.sub(r"[^\w \-]", "", request.form.get("title", "")).strip()[:80] or "Instrumen"
        songs = [f for i in range(1, SLOTS + 1)
                 if (f := request.files.get(f"song{i}")) and f.filename]
        video = request.files.get("video")
        if not songs:
            return jsonify(error="Isi minimal 1 lagu."), 400
        if not video or not video.filename:
            return jsonify(error="Video latar wajib diisi."), 400

        job_id = jobs.new_dir()
        folder = jobs.dir(job_id)

        def save(file, stem, allowed, kind):
            ext = os.path.splitext(file.filename)[1].lower()
            if ext not in allowed:
                raise ValueError(f"Format {file.filename} tidak didukung.")
            name = stem + ext
            path = os.path.join(folder, name)
            file.save(path)
            try:
                duration, kinds = render.probe(path)
            except Exception:
                raise ValueError(f"{file.filename} rusak atau tidak bisa dibaca.")
            if kind not in kinds:
                raise ValueError(f"{file.filename} tidak berisi {kind}.")
            return name, duration

        try:
            names = [save(f, f"lagu{n}", AUDIO_EXT, "audio")[0]
                     for n, f in enumerate(songs, 1)]
            video_name, length = save(video, "latar", VIDEO_EXT, "video")
            if not 6.9 <= length <= 15.5:
                raise ValueError(f"Video latar harus 7-15 detik (file ini {length:.1f} detik).")
        except ValueError as e:
            shutil.rmtree(folder, ignore_errors=True)
            return jsonify(error=str(e)), 400
        jobs.add(job_id, title, hours, names, video_name)
        return jsonify(id=job_id), 201

    @app.get("/api/jobs")
    @login_required
    def list_jobs():
        if not jobs:
            return jsonify(jobs=[])
        keys = ("id", "title", "hours", "status", "progress", "step", "error", "output", "created")
        items = sorted(list(jobs.jobs.values()), key=lambda j: j.get("created", 0), reverse=True)
        return jsonify(jobs=[{k: j.get(k) for k in keys} for j in items[:30]])

    @app.get("/api/videos")
    @login_required
    def videos():
        if not store:
            return jsonify(videos=[])
        try:
            videos = store.list(["Video Jadi"])
            by_output = {j.get("output"): j for j in jobs.jobs.values()} if jobs else {}
            videos = [video for video in videos
                      if not (by_output.get(video["id"]) or {}).get("video_deleted")]
            for video in videos:
                job = by_output.get(video["id"])
                meta = (job or {}).get("youtube", {})
                # Terapkan disclosure AI pada semua video lama yang pernah diunggah
                # dan belum tercatat berhasil diperbarui.
                if job and meta.get("video_id") and meta.get("status") == "uploaded" and not meta.get("ai_disclosure_set"):
                    try:
                        ai_data, ai_error = youtube_request(
                            "PUT", "videos", params={"part": "status"},
                            json={"id": meta["video_id"], "status": {"containsSyntheticMedia": True}})
                        if ai_error:
                            meta["ai_disclosure_error"] = ai_error[0]
                            app.logger.error("Disclosure AI gagal untuk %s: %s", meta["video_id"], ai_error[0])
                        else:
                            meta["ai_disclosure_set"] = True
                            meta["ai_disclosure_error"] = ""
                            job["youtube"] = meta
                            persist_video_job(job)
                    except Exception as ai_exc:
                        meta["ai_disclosure_error"] = str(ai_exc)[:300]
                        app.logger.exception("Gagal mengatur disclosure AI untuk %s", meta["video_id"])
                video["youtube"] = meta
                video["shorts"] = (job or {}).get("shorts", [])
            return jsonify(videos=videos)
        except Exception as e:
            logging.exception("Gagal membaca Drive")
            return jsonify(error=str(e)[:300]), 502

    @app.post("/api/videos/settings")
    @login_required
    def save_video_settings():
        if not store or not jobs:
            return jsonify(error="Penyimpanan video belum tersedia."), 503
        file_id = request.form.get("id", "").strip()
        job = next((item for item in jobs.jobs.values()
                    if item.get("output") == file_id), None)
        if not file_id or not job:
            return jsonify(error="Data render untuk video ini tidak ditemukan."), 404

        youtube = job.get("youtube", {})
        youtube.update({
            "title": request.form.get("title", "")[:100],
            "description": request.form.get("description", "")[:5000],
            "tags": request.form.get("tags", "")[:2000],
            "scheduled_at": request.form.get("scheduled_at", "")[:40],
            "privacy": request.form.get("privacy", "private"),
        })
        thumbnail = request.files.get("thumbnail")
        if thumbnail and thumbnail.filename:
            ext = os.path.splitext(thumbnail.filename)[1].lower()
            if ext not in {".jpg", ".jpeg", ".png", ".webp"}:
                return jsonify(error="Thumbnail harus JPG, PNG, atau WEBP."), 400
            temp_dir = os.getenv("WORK_DIR", "/tmp/studio")
            os.makedirs(temp_dir, exist_ok=True)
            temp_path = os.path.join(temp_dir, "thumbnail-" + job["id"] + ext)
            try:
                thumbnail.save(temp_path)
                if os.path.getsize(temp_path) > 10 * 1024 * 1024:
                    return jsonify(error="Ukuran thumbnail maksimal 10 MB."), 400
                mime = {".jpg": "image/jpeg", ".jpeg": "image/jpeg",
                        ".png": "image/png", ".webp": "image/webp"}[ext]
                youtube["thumbnail"] = store.upload(
                    temp_path, ["Thumbnail"], job["id"] + ext, mime)
                youtube["thumbnail_mime"] = mime
            finally:
                if os.path.exists(temp_path):
                    os.remove(temp_path)
        job["youtube"] = youtube
        if jobs.db:
            jobs.db.save(job)
        else:
            jobs._save(job)
        return jsonify(ok=True, youtube=youtube)

    @app.get("/api/archive")
    @login_required
    def archive_items():
        audio, backgrounds, history = [], [], []
        if jobs:
            for job in sorted(jobs.jobs.values(), key=lambda item: item.get("created", 0), reverse=True):
                for name, file_id in (job.get("drive") or {}).items():
                    ext = os.path.splitext(name)[1].lower()
                    item = {"id": file_id, "name": name, "job_id": job.get("id"),
                            "title": job.get("title", ""), "created": job.get("created", 0),
                            "view": "https://drive.google.com/file/d/" + file_id + "/view",
                            "download": "https://drive.google.com/uc?export=download&id=" + file_id}
                    if ext in AUDIO_EXT:
                        audio.append(item)
                    elif ext in VIDEO_EXT:
                        backgrounds.append(item)
                yt = job.get("youtube", {})
                if yt.get("video_id") or yt.get("status") in ("uploaded", "failed", "uploading"):
                    history.append({
                        "title": yt.get("title") or job.get("title", "Video"),
                        "video_id": yt.get("video_id", ""),
                        "url": yt.get("url") or ("https://www.youtube.com/watch?v=" + yt["video_id"] if yt.get("video_id") else ""),
                        "status": yt.get("status", ""),
                        "step": yt.get("step", ""),
                        "error": yt.get("error", ""),
                        "uploaded_at": yt.get("uploaded_at", 0),
                        "created": job.get("created", 0)
                    })
        return jsonify(audio=audio, backgrounds=backgrounds, history=history)

    @app.post("/api/videos/delete")
    @login_required
    def delete_video():
        file_id = (request.get_json(silent=True) or {}).get("id")
        if not store or file_id not in {v["id"] for v in store.list(["Video Jadi"])}:
            abort(404)
        job = next((item for item in jobs.jobs.values()
                    if item.get("output") == file_id), None) if jobs else None
        if not job:
            return jsonify(error="Data video tidak ditemukan."), 404
        if job.get("status") != "selesai":
            return jsonify(error="Video yang masih diproses tidak dapat dihapus."), 409
        try:
            store.trash(file_id)
            for short in job.get("shorts", []):
                if short.get("id"):
                    store.trash(short["id"])
            job["video_deleted"] = True
            persist_video_job(job)
            return jsonify(ok=True, message="File video jadi dan Shorts dihapus. File musik serta video latar di Arsip tetap aman.")
        except Exception as exc:
            app.logger.exception("Gagal menghapus hasil video %s", file_id)
            return jsonify(error=str(exc)[:400]), 502

    @app.get("/local/<path:name>")
    @login_required
    def local_file(name):
        if not isinstance(store, storage_mod.LocalStorage):
            abort(404)
        return send_from_directory(store.root, name)

    youtube_oauth_states = {}

    # --- Google Drive OAuth: khusus penyimpanan Drive ---
    @app.get("/setup/google")
    @login_required
    def google_start():
        cid = os.getenv("GOOGLE_CLIENT_ID")
        if not cid or not os.getenv("GOOGLE_CLIENT_SECRET"):
            return "Isi GOOGLE_CLIENT_ID dan GOOGLE_CLIENT_SECRET di Railway dulu.", 400
        session["state"] = secrets.token_urlsafe(16)
        return redirect("https://accounts.google.com/o/oauth2/v2/auth?" + urlencode({
            "client_id": cid, "redirect_uri": url_for("google_callback", _external=True),
            "response_type": "code", "access_type": "offline", "prompt": "consent",
            "scope": "https://www.googleapis.com/auth/drive.file",
            "state": session["state"]}))

    @app.get("/oauth/callback")
    @login_required
    def google_callback():
        if not session.get("state") or request.args.get("state") != session.pop("state"):
            abort(400)
        r = requests.post(storage_mod.TOKEN_URL, timeout=60, data={
            "code": request.args.get("code", ""), "grant_type": "authorization_code",
            "client_id": os.getenv("GOOGLE_CLIENT_ID"),
            "client_secret": os.getenv("GOOGLE_CLIENT_SECRET"),
            "redirect_uri": url_for("google_callback", _external=True)})
        token = r.json().get("refresh_token")
        if not token:
            return "Gagal mengambil token. Ulangi dari /setup/google.", 400
        return render_template("token.html", token=token)


    # YouTube OAuth is independent from Google Drive OAuth.
    @app.post("/api/youtube/connect")
    @login_required
    def youtube_connect():
        cid = os.getenv("YOUTUBE_CLIENT_ID", "").strip()
        secret = os.getenv("YOUTUBE_CLIENT_SECRET", "").strip()
        if not cid or not secret:
            return jsonify(error="Isi YOUTUBE_CLIENT_ID dan YOUTUBE_CLIENT_SECRET di Railway terlebih dahulu."), 503
        state = secrets.token_urlsafe(32)
        youtube_oauth_states[state] = time.time() + 600
        auth_url = "https://accounts.google.com/o/oauth2/v2/auth?" + urlencode({
            "client_id": cid,
            "redirect_uri": url_for("youtube_oauth_callback", _external=True),
            "response_type": "code",
            "access_type": "offline",
            "prompt": "consent" if not os.getenv("YOUTUBE_REFRESH_TOKEN", "").strip() else "select_account",
            "include_granted_scopes": "false",
            "scope": "https://www.googleapis.com/auth/youtube",
            "state": state
        })
        return jsonify(url=auth_url)

    @app.get("/oauth/youtube/callback")
    def youtube_oauth_callback():
        state = request.args.get("state", "")
        expiry = youtube_oauth_states.pop(state, None)
        if not expiry or expiry < time.time():
            return "Permintaan OAuth YouTube tidak valid atau kedaluwarsa. Ulangi Hubungkan YouTube dari dashboard.", 400
        if request.args.get("error"):
            return "Otorisasi YouTube dibatalkan: " + request.args.get("error", ""), 400
        cid = os.getenv("YOUTUBE_CLIENT_ID", "").strip()
        secret = os.getenv("YOUTUBE_CLIENT_SECRET", "").strip()
        response = requests.post(storage_mod.TOKEN_URL, timeout=60, data={
            "code": request.args.get("code", ""),
            "grant_type": "authorization_code",
            "client_id": cid,
            "client_secret": secret,
            "redirect_uri": url_for("youtube_oauth_callback", _external=True)
        })
        payload = response.json() if response.content else {}
        token = payload.get("refresh_token")
        if response.status_code != 200:
            app.logger.error("YouTube OAuth token exchange failed: %s", response.text[:500])
            return "Otorisasi YouTube gagal. Pastikan redirect URI dan OAuth Client YouTube benar, lalu ulangi Hubungkan YouTube.", 400
        if not token:
            # Google often omits refresh_token on repeat authorization. Keep the
            # existing Railway token; never ask the user to replace it.
            if os.getenv("YOUTUBE_REFRESH_TOKEN", "").strip():
                return render_template("token.html", token=None,
                                       env_name="YOUTUBE_REFRESH_TOKEN", provider="YouTube",
                                       already_configured=True)
            app.logger.error("YouTube OAuth returned no refresh token: %s", response.text[:500])
            return "Google tidak mengirim refresh token. Cabut akses aplikasi dari akun Google lalu hubungkan ulang.", 400
        return render_template("token.html", token=token,
                               env_name="YOUTUBE_REFRESH_TOKEN", provider="YouTube")

    @app.get("/api/youtube/connection")
    @login_required
    def youtube_connection():
        configured = all(os.getenv(k, "").strip() for k in
                         ("YOUTUBE_CLIENT_ID", "YOUTUBE_CLIENT_SECRET", "YOUTUBE_REFRESH_TOKEN"))
        if not configured:
            return jsonify(connected=False, configured=False)
        # Verify the stored refresh token against Google's token endpoint and
        # confirm that it can read the authenticated YouTube channel.
        data, error = youtube_request("GET", "channels",
                                      params={"part": "snippet", "mine": "true"})
        if error:
            return jsonify(connected=False, configured=True,
                           verification_error=error[0])
        channels = data.get("items", [])
        if not channels:
            return jsonify(connected=False, configured=True,
                           verification_error="Token valid, tetapi Google tidak mengembalikan channel YouTube.")
        channel = channels[0].get("snippet", {}).get("title", "")
        return jsonify(connected=True, configured=True, channel=channel)

    def youtube_request(method, endpoint, **kwargs):
        refresh = os.getenv("YOUTUBE_REFRESH_TOKEN", "").strip()
        cid = os.getenv("YOUTUBE_CLIENT_ID", "").strip()
        secret = os.getenv("YOUTUBE_CLIENT_SECRET", "").strip()
        if not all((refresh, cid, secret)): return None, ('Koneksi Google belum lengkap.', 503)
        token_response = requests.post(storage_mod.TOKEN_URL, timeout=30, data={'client_id': cid, 'client_secret': secret, 'refresh_token': refresh, 'grant_type': 'refresh_token'})
        if token_response.status_code != 200: return None, ('Token Google gagal diperbarui. Hubungkan ulang Google dengan izin YouTube.', 401)
        token = token_response.json().get('access_token')
        response = requests.request(method, 'https://www.googleapis.com/youtube/v3/' + endpoint, timeout=45, headers={'Authorization': 'Bearer ' + token}, **kwargs)
        if response.status_code >= 400:
            try: message = response.json().get('error', {}).get('message', response.text)
            except ValueError: message = response.text
            return None, (str(message)[:400], response.status_code)
        return response.json() if response.content else {}, None

    @app.get('/playlist')
    @login_required
    def playlist_page():
        return render_template('playlists.html', page='playlist', ready=bool(store))

    @app.get('/api/youtube/playlists')
    @login_required
    def youtube_playlists():
        data, error = youtube_request('GET', 'playlists', params={'part': 'snippet,contentDetails,status', 'mine': 'true', 'maxResults': 50})
        if error: return jsonify(error=error[0]), error[1]
        return jsonify(playlists=[{'id': p['id'], 'title': p.get('snippet', {}).get('title', ''), 'description': p.get('snippet', {}).get('description', ''), 'privacy': p.get('status', {}).get('privacyStatus', 'private'), 'count': p.get('contentDetails', {}).get('itemCount', 0), 'url': 'https://www.youtube.com/playlist?list=' + p['id']} for p in data.get('items', [])])


    def persist_video_job(job):
        if jobs:
            if jobs.db:
                jobs.db.save(job)
            else:
                jobs._save(job)

    def upload_youtube_thumbnail(video_id, thumbnail_id):
        from PIL import Image
        import io
        thumb_path = os.path.join(workdir, "yt-thumb-" + str(video_id))
        store.download(thumbnail_id, thumb_path)
        try:
            with Image.open(thumb_path) as source:
                image = source.convert("RGB")
                image.thumbnail((1280, 720), Image.Resampling.LANCZOS)
                output = io.BytesIO()
                quality = 90
                while True:
                    output.seek(0)
                    output.truncate(0)
                    image.save(output, format="JPEG", quality=quality, optimize=True)
                    if output.tell() <= 2 * 1024 * 1024 or quality <= 55:
                        break
                    quality -= 5
                if output.tell() > 2 * 1024 * 1024:
                    raise RuntimeError("Thumbnail masih melebihi batas 2 MB setelah kompresi.")
                refresh = os.getenv("YOUTUBE_REFRESH_TOKEN", "").strip()
                cid = os.getenv("YOUTUBE_CLIENT_ID", "").strip()
                secret = os.getenv("YOUTUBE_CLIENT_SECRET", "").strip()
                token_response = requests.post(storage_mod.TOKEN_URL, timeout=30, data={
                    "client_id": cid, "client_secret": secret,
                    "refresh_token": refresh, "grant_type": "refresh_token"})
                if token_response.status_code != 200:
                    raise RuntimeError("Token YouTube gagal diperbarui: " + token_response.text[:250])
                access = token_response.json()["access_token"]
                response = requests.post(
                    "https://www.googleapis.com/upload/youtube/v3/thumbnails/set",
                    params={"videoId": video_id},
                    headers={"Authorization": "Bearer " + access, "Content-Type": "image/jpeg"},
                    data=output.getvalue(), timeout=120)
                if response.status_code not in (200, 201):
                    raise RuntimeError("YouTube menolak thumbnail: " + response.text[:350])
        finally:
            try:
                os.remove(thumb_path)
            except OSError:
                pass

    @app.post("/api/youtube/thumbnail")
    @login_required
    def youtube_set_thumbnail():
        body = request.get_json(silent=True) or {}
        file_id = str(body.get("id", "")).strip()
        job = next((item for item in jobs.jobs.values()
                    if item.get("output") == file_id), None) if jobs else None
        if not job or not store:
            return jsonify(error="Data video tidak ditemukan."), 404
        meta = job.get("youtube", {})
        video_id = meta.get("video_id")
        thumbnail_id = meta.get("thumbnail")
        if not video_id:
            return jsonify(error="Video YouTube belum memiliki ID upload."), 400
        if not thumbnail_id:
            return jsonify(error="Pilih file thumbnail, lalu klik Simpan pengaturan terlebih dahulu."), 400
        try:
            upload_youtube_thumbnail(video_id, thumbnail_id)
            meta["thumbnail_uploaded"] = True
            meta["thumbnail_error"] = ""
            job["youtube"] = meta
            persist_video_job(job)
            return jsonify(ok=True, message="Thumbnail berhasil dipasang di YouTube.")
        except Exception as exc:
            app.logger.exception("Gagal memasang thumbnail untuk %s", video_id)
            meta["thumbnail_uploaded"] = False
            meta["thumbnail_error"] = str(exc)[:400]
            job["youtube"] = meta
            persist_video_job(job)
            return jsonify(error=str(exc)[:400]), 502

    def youtube_upload_worker(job, file_id):
        folder = os.path.join(workdir, "youtube-" + job["id"])
        local = os.path.join(folder, "video.mp4")
        try:
            os.makedirs(folder, exist_ok=True)
            job["youtube"].update(status="uploading", progress=0, step="Mengunduh video dari Google Drive…", error="")
            persist_video_job(job)
            store.download(file_id, local)
            job["youtube"].update(progress=0, step="Video siap. Menghubungkan ke YouTube…")
            persist_video_job(job)
            size = os.path.getsize(local)
            if not size:
                raise RuntimeError("File video kosong.")
            refresh = os.getenv("YOUTUBE_REFRESH_TOKEN", "").strip()
            cid = os.getenv("YOUTUBE_CLIENT_ID", "").strip()
            secret = os.getenv("YOUTUBE_CLIENT_SECRET", "").strip()
            token_response = requests.post(storage_mod.TOKEN_URL, timeout=30, data={
                "client_id": cid, "client_secret": secret,
                "refresh_token": refresh, "grant_type": "refresh_token"})
            if token_response.status_code != 200:
                raise RuntimeError("Token Google tidak memiliki izin upload YouTube. Hubungkan ulang Google.")
            access = token_response.json()["access_token"]
            meta = job.get("youtube", {})
            title = (meta.get("title") or job.get("title") or "Serenity Zen Studio")[:100]
            description = (meta.get("description") or "")[:5000]
            tags = [t.strip() for t in re.split(r"[,\n]", meta.get("tags", "")) if t.strip()][:500]
            privacy = meta.get("privacy", "private")
            if privacy not in {"public", "unlisted", "private"}:
                privacy = "private"
            # Musik AI menjadi fokus utama video, jadi disclosure selalu Ya.
            status = {"privacyStatus": privacy, "selfDeclaredMadeForKids": False,
                      "containsSyntheticMedia": True}
            scheduled = (meta.get("scheduled_at") or "").strip()
            if scheduled:
                from datetime import datetime, timezone, timedelta
                publish_at = datetime.fromisoformat(scheduled).replace(tzinfo=timezone(timedelta(hours=7))).astimezone(timezone.utc)
                if publish_at.timestamp() > time.time():
                    status["privacyStatus"] = "private"
                    status["publishAt"] = publish_at.isoformat().replace("+00:00", "Z")
            body = {"snippet": {"title": title, "description": description,
                                "tags": tags, "categoryId": "10"},
                    "status": status}
            start = requests.post(
                "https://www.googleapis.com/upload/youtube/v3/videos",
                params={"uploadType": "resumable", "part": "snippet,status"},
                headers={"Authorization": "Bearer " + access,
                         "Content-Type": "application/json; charset=UTF-8",
                         "X-Upload-Content-Length": str(size),
                         "X-Upload-Content-Type": "video/mp4"},
                json=body, timeout=60)
            if start.status_code not in (200, 201) or not start.headers.get("Location"):
                raise RuntimeError("YouTube gagal memulai upload: " + start.text[:400])
            upload_url = start.headers["Location"]
            sent, chunk_size = 0, 8 * 1024 * 1024
            with open(local, "rb") as fh:
                while sent < size:
                    chunk = fh.read(chunk_size)
                    end = sent + len(chunk) - 1
                    response = requests.put(upload_url, data=chunk, headers={
                        "Authorization": "Bearer " + access,
                        "Content-Length": str(len(chunk)),
                        "Content-Type": "video/mp4",
                        "Content-Range": f"bytes {sent}-{end}/{size}"}, timeout=300)
                    if response.status_code in (200, 201):
                        uploaded = response.json()
                        break
                    if response.status_code != 308:
                        raise RuntimeError("Upload YouTube gagal: " + response.text[:400])
                    sent = end + 1
                    job["youtube"].update(progress=min(99, int(sent * 100 / size)), step="Mengunggah video ke YouTube…")
                    persist_video_job(job)
                else:
                    raise RuntimeError("Upload YouTube belum mengembalikan hasil akhir.")
            video_id = uploaded.get("id")
            if not video_id:
                raise RuntimeError("YouTube tidak mengembalikan ID video.")
            thumb_id = meta.get("thumbnail")
            if thumb_id:
                try:
                    upload_youtube_thumbnail(video_id, thumb_id)
                    job["youtube"]["thumbnail_uploaded"] = True
                    job["youtube"]["thumbnail_error"] = ""
                except Exception as thumb_exc:
                    job["youtube"]["thumbnail_uploaded"] = False
                    job["youtube"]["thumbnail_error"] = str(thumb_exc)[:400]
                    app.logger.exception("Thumbnail YouTube gagal untuk %s", video_id)
            job["youtube"].update(status="uploaded", progress=100, step="Upload selesai. Video sudah tersimpan di YouTube.", video_id=video_id,
                                  url="https://www.youtube.com/watch?v=" + video_id,
                                  uploaded_at=time.time(), error="",
                                  ai_disclosure_set=True, ai_disclosure_error="")
        except Exception as exc:
            app.logger.exception("Upload YouTube gagal untuk %s", job.get("id"))
            job["youtube"].update(status="failed", step="Upload gagal.", error=str(exc)[:500])
        finally:
            persist_video_job(job)
            shutil.rmtree(folder, ignore_errors=True)

    @app.post("/api/videos/upload")
    @login_required
    def upload_video_to_youtube():
        body = request.get_json(silent=True) or {}
        file_id = str(body.get("id", "")).strip()
        if not store or not jobs:
            return jsonify(error="Penyimpanan video belum tersedia."), 503
        if file_id not in {v["id"] for v in store.list(["Video Jadi"])}:
            return jsonify(error="Video tidak ditemukan di folder Video Jadi."), 404
        job = next((item for item in jobs.jobs.values() if item.get("output") == file_id), None)
        if not job:
            return jsonify(error="Data render video tidak ditemukan."), 404
        youtube = job.setdefault("youtube", {})
        if youtube.get("status") == "uploading":
            return jsonify(error="Video ini sedang diunggah."), 409
        if youtube.get("status") == "uploaded":
            return jsonify(error="Video ini sudah pernah diunggah.", youtube=youtube), 409
        if not youtube.get("title") or not youtube.get("description"):
            return jsonify(error="Simpan judul dan deskripsi YouTube terlebih dahulu."), 400
        youtube.update(
            status="uploading", progress=0, step="Menyiapkan upload…",
            started_at=time.time(), error=""
        )
        persist_video_job(job)
        threading.Thread(target=youtube_upload_worker, args=(job, file_id), daemon=True).start()
        return jsonify(ok=True, status="uploading"), 202

    @app.post('/api/youtube/playlists')
    @login_required
    def youtube_create_playlist():
        body = request.get_json(silent=True) or {}
        title = str(body.get('title', '')).strip()[:150]
        description = str(body.get('description', '')).strip()[:5000]
        privacy = body.get('privacy', 'public')
        if not title: return jsonify(error='Nama playlist wajib diisi.'), 400
        if privacy not in {'public', 'unlisted', 'private'}: return jsonify(error='Pilihan privasi tidak valid.'), 400
        data, error = youtube_request('POST', 'playlists', params={'part': 'snippet,status'}, json={'snippet': {'title': title, 'description': description}, 'status': {'privacyStatus': privacy}})
        if error: return jsonify(error=error[0]), error[1]
        return jsonify(ok=True, id=data.get('id'), url='https://www.youtube.com/playlist?list=' + data.get('id', '')), 201

    @app.post('/api/youtube/playlist-items')
    @login_required
    def youtube_add_playlist_item():
        body = request.get_json(silent=True) or {}
        playlist_id = str(body.get('playlist_id', '')).strip()
        video_id = str(body.get('video_id', '')).strip()
        if not playlist_id or not re.fullmatch(r'[A-Za-z0-9_-]{11}', video_id): return jsonify(error='Playlist atau ID video YouTube tidak valid.'), 400
        data, error = youtube_request('POST', 'playlistItems', params={'part': 'snippet'}, json={'snippet': {'playlistId': playlist_id, 'resourceId': {'kind': 'youtube#video', 'videoId': video_id}}})
        if error: return jsonify(error=error[0]), error[1]
        return jsonify(ok=True, id=data.get('id'))
    @app.errorhandler(413)
    def too_large(_):
        return jsonify(error="Total ukuran upload terlalu besar."), 413

    return app
