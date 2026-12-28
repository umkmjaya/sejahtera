"""Uji alur penuh (1 jam dipersingkat) dan klien Drive dengan server tiruan."""
import io, os, subprocess, sys, tempfile, time, unittest

TMP = tempfile.mkdtemp()
os.environ.update(STORAGE="local", LOCAL_DIR=f"{TMP}/drive", WORK_DIR=f"{TMP}/work",
                  APP_PASSWORD="rahasia", HOUR_SECONDS="30")
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
import app as app_mod, database, render, storage
from jobs import Jobs

def media(name, *args):
    path = f"{TMP}/{name}"
    subprocess.run(["ffmpeg", "-y", "-loglevel", "error", *args, path], check=True)
    return open(path, "rb").read()

SONG1 = media("a.mp3", "-f", "lavfi", "-i", "sine=440:d=4")
SONG2 = media("b.wav", "-f", "lavfi", "-i", "sine=880:d=3")
VIDEO = media("v.mp4", "-f", "lavfi", "-i", "testsrc=s=640x360:r=30:d=8", "-pix_fmt", "yuv420p")
SHORT = media("s.mp4", "-f", "lavfi", "-i", "testsrc=s=320x240:d=3", "-pix_fmt", "yuv420p")

class Flow(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.app = app_mod.create_app()

    def client(self):
        c = self.app.test_client()
        c.post("/login", data={"password": "rahasia"})
        return c

    def post(self, c, video=VIDEO, songs=(("song1", SONG1, "a.mp3"), ("song4", SONG2, "b.wav")), hours="2"):
        data = {"title": "Tes/..", "hours": hours, "video": (io.BytesIO(video), "v.mp4")}
        for field, blob, name in songs:
            data[field] = (io.BytesIO(blob), name)
        return c.post("/api/jobs", data=data, content_type="multipart/form-data")

    def test_auth_and_validation(self):
        anon = self.app.test_client()
        self.assertEqual(anon.get("/api/videos").status_code, 401)
        self.assertEqual(anon.get("/").status_code, 302)
        c = self.client()
        for page in ("/", "/video-jadi"):
            self.assertEqual(c.get(page).status_code, 200)
        self.assertIn("minimal 1", self.post(c, songs=()).json["error"])
        self.assertIn("7-15", self.post(c, video=SHORT).json["error"])
        self.assertEqual(self.post(c, hours="7").status_code, 400)
        self.assertEqual(self.post(c, songs=(("song1", b"bukan audio", "x.mp3"),)).status_code, 400)

    def test_render_to_video_jadi(self):
        c = self.client()
        r = self.post(c)
        self.assertEqual(r.status_code, 201, r.json)
        for _ in range(180):
            job = c.get("/api/jobs").json["jobs"][0]
            if job["status"] in ("selesai", "gagal"):
                break
            time.sleep(1)
        self.assertEqual(job["status"], "selesai", job["error"])
        video = c.get("/api/videos").json["videos"][0]
        path = f"{TMP}/drive/{video['id']}"
        duration, kinds = render.probe(path)
        self.assertAlmostEqual(duration, 60, delta=0.5)
        self.assertEqual(kinds, {"audio", "video"})
        self.assertEqual(len(os.listdir(f"{TMP}/drive/Media/{job['id']}")), 3)
        os.system(f"cp '{path}' /tmp/hasil_uji.mp4")
        self.assertEqual(c.post("/api/videos/delete", json={"id": video["id"]}).status_code, 200)

class Resp:
    def __init__(self, code, body=None, headers=None):
        self.status_code, self.body, self.headers, self.text = code, body or {}, headers or {}, ""
    def json(self):
        return self.body

class FakeDrive:
    def __init__(self):
        self.received = b""
        self.failed = False
    def post(self, url, **kw):
        return Resp(200, {"access_token": "t", "expires_in": 3600})
    def request(self, method, url, headers=None, **kw):
        if method == "GET":
            return Resp(200, {"files": []})
        if method == "PUT":
            if not self.failed:          # satu gangguan sementara
                self.failed = True
                return Resp(503)
            total = int(headers["Content-Range"].split("/")[1])
            self.received += kw["data"]
            if len(self.received) < total:
                return Resp(308, headers={"Range": f"bytes=0-{len(self.received) - 1}"})
            return Resp(200, {"id": "file"})
        if kw.get("params", {}).get("uploadType"):
            return Resp(200, headers={"Location": "https://upload/session"})
        return Resp(200, {"id": "folder"})

class Drive(unittest.TestCase):
    def test_resumable_upload(self):
        storage.CHUNK = 256 * 1024
        data = os.urandom(700 * 1024)
        open(f"{TMP}/big", "wb").write(data)
        fake = FakeDrive()
        d = storage.DriveStorage("a", "b", "c", session=fake)
        self.assertEqual(d.upload(f"{TMP}/big", ["Video Jadi"], "x.mp4", "video/mp4"), "file")
        self.assertEqual(fake.received, data)

class FakeRest:
    def __init__(self):
        self.rows = {}
    def post(self, url, json=None, **kw):
        self.rows[json["id"]] = json
        return Resp(201)
    def get(self, url, **kw):
        rows = sorted(self.rows.values(), key=lambda r: r["created_at"], reverse=True)
        return Resp(200, [{"data": r["data"]} for r in rows])

class Database(unittest.TestCase):
    def test_save_load_and_restart(self):
        fake = FakeRest()
        db = database.SupabaseJobs("https://x.supabase.co", "sb_secret_x", session=fake)
        self.assertNotIn("Authorization", db.headers)
        job = {"id": "abc", "title": "T", "hours": 1, "status": "antre", "progress": 0,
               "error": "", "songs": ["lagu1.mp3"], "video": "latar.mp4", "drive": {},
               "created": time.time()}
        db.save(job)
        jobs = Jobs(None, f"{TMP}/w2", db)
        jobs.restore()   # file belum ada di Drive: harus ditandai gagal
        self.assertEqual(fake.rows["abc"]["status"], "gagal")

if __name__ == "__main__":
    unittest.main()
