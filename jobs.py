"""Antrean render: satu per satu. Status disimpan di Supabase (atau Drive) agar tahan restart."""
import json
import logging
import os
import queue
import shutil
import threading
import time
import uuid

import render

log = logging.getLogger("jobs")
HOUR = int(os.getenv("HOUR_SECONDS", "3600"))  # diubah hanya saat uji coba
STATUS = ["Pekerjaan"]
MIME = {".mp3": "audio/mpeg", ".wav": "audio/wav", ".m4a": "audio/mp4", ".aac": "audio/aac",
        ".flac": "audio/flac", ".ogg": "audio/ogg", ".mp4": "video/mp4",
        ".mov": "video/quicktime", ".webm": "video/webm"}


class Jobs:
    def __init__(self, storage, workdir, db=None):
        self.storage, self.workdir, self.db = storage, workdir, db
        self.jobs = {}
        self.queue = queue.Queue()
        os.makedirs(workdir, exist_ok=True)
        threading.Thread(target=self._run, daemon=True).start()

    def dir(self, job_id):
        return os.path.join(self.workdir, job_id)

    def new_dir(self):
        job_id = uuid.uuid4().hex[:10]
        os.makedirs(self.dir(job_id))
        return job_id

    def add(self, job_id, title, hours, songs, video):
        """songs/video: nama file di folder kerja pekerjaan ini."""
        job = {"id": job_id, "title": title, "hours": hours, "songs": songs,
               "video": video, "drive": {}, "status": "antre", "progress": 0,
               "step": "Menunggu giliran", "error": "", "created": time.time()}
        self.jobs[job_id] = job
        if self.db:
            self._save(job)
        self.queue.put(job_id)

    def restore(self):
        """Muat ulang riwayat; pekerjaan yang belum selesai diantrekan lagi."""
        try:
            for job in self._load():
                self.jobs.setdefault(job["id"], job)
                if job["status"] in ("antre", "proses"):
                    needed = [*job["songs"], job["video"]]
                    if all(n in job["drive"] for n in needed):
                        job.update(status="antre", progress=0, step="Diulang setelah restart")
                        self.queue.put(job["id"])
                    else:
                        job.update(status="gagal", error="Server restart sebelum file "
                                   "tersimpan di Drive. Silakan upload ulang.")
                        self._save(job)
        except Exception:
            log.exception("Gagal memuat riwayat pekerjaan")

    def _load(self):
        if self.db:
            yield from self.db.load()
            return
        for item in reversed(self.storage.list(STATUS)):
            job = self.storage.read_json(item["id"])
            job["record"] = item["id"]
            yield job

    def _save(self, job):
        try:
            if self.db:
                self.db.save(job)
                return
            data = {k: v for k, v in job.items() if k != "record"}
            text = json.dumps(data)
            if not job.get("record"):
                tmp = os.path.join(self.workdir, job["id"] + ".json")
                with open(tmp, "w") as fh:
                    fh.write(text)
                job["record"] = self.storage.upload(
                    tmp, STATUS, job["id"] + ".json", "application/json")
                os.remove(tmp)
            else:
                self.storage.update_text(job["record"], text)
        except Exception:
            log.exception("Gagal menyimpan status pekerjaan")

    def _run(self):
        while True:
            job = self.jobs[self.queue.get()]
            try:
                self._process(job)
                job.update(status="selesai", progress=100, step="Selesai")
            except Exception as e:
                log.exception("Pekerjaan %s gagal", job["id"])
                job.update(status="gagal", error=str(e)[-600:])
            finally:
                self._save(job)
                shutil.rmtree(self.dir(job["id"]), ignore_errors=True)

    def _process(self, job):
        folder = self.dir(job["id"])
        os.makedirs(folder, exist_ok=True)

        last_persist = {"at": 0.0, "pct": -1}
        def progress(pct, step):
            job.update(progress=max(0, min(99, int(pct))), step=step)
            now = time.monotonic()
            if (pct >= 100 or pct - last_persist["pct"] >= 2
                    or now - last_persist["at"] >= 5):
                self._save(job)
                last_persist.update(at=now, pct=pct)

        job["status"] = "proses"
        self._save(job)
        names = [*job["songs"], job["video"]]
        for name in names:
            local = os.path.join(folder, name)
            if name not in job["drive"]:
                progress(1, "Mengunggah file musik dan video latar ke Google Drive")
                job["drive"][name] = self.storage.upload(
                    local, ["Media", job["id"]], name, MIME[os.path.splitext(name)[1]])
            elif not os.path.exists(local):
                progress(2, "Mengunduh kembali file musik dan video latar dari Google Drive")
                self.storage.download(job["drive"][name], local)
        progress(4, "File media siap. Memeriksa ruang penyimpanan server")

        seconds = job["hours"] * HOUR
        need = render.estimate_bytes(seconds) + 600 * 1024 * 1024
        free = shutil.disk_usage(folder).free
        if free < need:
            raise RuntimeError(f"Disk server kurang: perlu ±{need / 1e9:.1f} GB, "
                               f"tersisa {free / 1e9:.1f} GB.")
        out = os.path.join(folder, "hasil.mp4")
        render.render([os.path.join(folder, n) for n in job["songs"]],
                      os.path.join(folder, job["video"]), out, seconds, folder, progress)
        # Siapkan dua Shorts vertikal sebelum file kerja dibersihkan.
        short_paths = render.make_shorts(out, folder, seconds, progress)
        job["shorts"] = []
        for index, short_path in enumerate(short_paths, 1):
            short_name = f"{job['title']} - Short {index} - {job['id']}.mp4"
            short_id = self.storage.upload(
                short_path, ["Video Jadi", "Shorts"], short_name, "video/mp4",
                lambda x, i=index: progress(86 + int(x * 6), f"Mengunggah Shorts {i} ke Google Drive"))
            job["shorts"].append({"id": short_id, "name": short_name, "title": f"Short {index}"})

        name = f"{job['title']} - {job['hours']} jam - {job['id']}.mp4"
        progress(92, "Mengunggah video panjang ke Google Drive")
        job["output"] = self.storage.upload(
            out, ["Video Jadi"], name, "video/mp4",
            lambda x: progress(92 + int(x * 7), "Mengunggah video panjang ke Google Drive"))
