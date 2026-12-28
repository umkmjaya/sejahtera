"""Render FFmpeg: loop video latar yang lembut + playlist lagu berurutan."""
import json
import os
import subprocess

WIDTH = int(os.getenv("VIDEO_WIDTH", "1280"))
HEIGHT = int(os.getenv("VIDEO_HEIGHT", "720"))
FPS = int(os.getenv("VIDEO_FPS", "24"))
VIDEO_KBPS = int(os.getenv("VIDEO_KBPS", "1200"))
AUDIO_KBPS = int(os.getenv("AUDIO_KBPS", "192"))
CROSSFADE = 1.0  # detik peleburan ujung video ke awalnya
# File pengguna hanya boleh dibaca sebagai file lokal (tanpa URL di dalamnya).
SAFE_INPUT = ["-protocol_whitelist", "file,pipe,fd"]


def estimate_bytes(seconds):
    return int(seconds * (VIDEO_KBPS + AUDIO_KBPS) * 1000 / 8)


def probe(path):
    out = subprocess.run(
        ["ffprobe", "-v", "error", *SAFE_INPUT, "-show_entries",
         "format=duration:stream=codec_type", "-of", "json", path],
        capture_output=True, text=True, check=True, timeout=120,
    ).stdout
    data = json.loads(out)
    kinds = {s.get("codec_type") for s in data.get("streams", [])}
    return float(data["format"]["duration"]), kinds


def run_ffmpeg(args, total=None, progress=None):
    cmd = ["ffmpeg", "-hide_banner", "-nostdin", "-y", "-loglevel", "error",
           "-progress", "pipe:1", "-nostats", *args]
    log_path = args[-1] + ".log"
    with open(log_path, "w") as log:
        p = subprocess.Popen(cmd, stdout=subprocess.PIPE, stderr=log, text=True)
        for line in p.stdout:
            key, _, val = line.strip().partition("=")
            if key == "out_time_us" and total and progress and val.isdigit():
                progress(min(int(val) / 1e6 / total, 1.0))
        code = p.wait()
    with open(log_path, errors="replace") as log:
        err = log.read()[-1500:]
    os.remove(log_path)
    if code != 0:
        raise RuntimeError(f"FFmpeg gagal (kode {code}): {err}")


def make_loop(video, out):
    """Potongan loop tanpa sambungan kasar: bagian akhir melebur ke bagian awal."""
    duration, _ = probe(video)
    f = CROSSFADE
    norm = (f"scale={WIDTH}:{HEIGHT}:force_original_aspect_ratio=increase,"
            f"crop={WIDTH}:{HEIGHT},fps={FPS},format=yuv420p,setsar=1")
    graph = (
        f"[0:v:0]{norm},split[a][b];"
        f"[a]trim=start={f},setpts=PTS-STARTPTS,fps={FPS}[main];"
        f"[b]trim=end={f},setpts=PTS-STARTPTS,fps={FPS}[head];"
        f"[main][head]xfade=transition=fade:duration={f}:offset={duration - 2 * f:.3f}[v]"
    )
    run_ffmpeg([
        *SAFE_INPUT, "-i", video, "-filter_complex", graph, "-map", "[v]", "-an",
        "-c:v", "libx264", "-preset", "medium", "-b:v", f"{VIDEO_KBPS}k",
        "-maxrate", f"{VIDEO_KBPS * 3 // 2}k", "-bufsize", f"{VIDEO_KBPS * 3}k",
        "-g", str(FPS * 2), out,
    ])


def make_playlist(songs, out):
    """Gabungkan lagu sesuai urutan slot menjadi satu WAV (tanpa jeda encoder)."""
    args, graph = [], []
    for i, song in enumerate(songs):
        args += [*SAFE_INPUT, "-i", song]
        graph.append(f"[{i}:a:0]aresample=44100,"
                     f"aformat=sample_fmts=s16:channel_layouts=stereo[a{i}]")
    joined = "".join(f"[a{i}]" for i in range(len(songs)))
    graph.append(f"{joined}concat=n={len(songs)}:v=0:a=1[a]")
    run_ffmpeg([*args, "-filter_complex", ";".join(graph), "-map", "[a]",
                "-c:a", "pcm_s16le", "-rf64", "auto", out])


def render(songs, video, out, seconds, workdir, progress=lambda pct, step: None):
    loop = os.path.join(workdir, "loop.mp4")
    playlist = os.path.join(workdir, "playlist.wav")
    progress(5, "Membuat loop video lembut")
    make_loop(video, loop)
    progress(15, "Menyusun urutan lagu")
    make_playlist(songs, playlist)
    progress(25, "Merender video panjang")
    fade = min(5, seconds / 10)
    # Video cukup disalin (tanpa encode ulang), jadi render berjam-jam tetap cepat.
    run_ffmpeg([
        "-stream_loop", "-1", "-i", loop,
        "-stream_loop", "-1", "-i", playlist,
        "-map", "0:v:0", "-map", "1:a:0", "-c:v", "copy",
        "-af", f"afade=t=out:st={seconds - fade}:d={fade}",
        "-c:a", "aac", "-b:a", f"{AUDIO_KBPS}k",
        "-t", str(seconds), "-movflags", "+faststart", out,
    ], total=seconds, progress=lambda x: progress(25 + int(x * 55), "Merender video panjang"))



def make_shorts(source, out_dir, total_seconds, progress=lambda pct, step: None):
    """Buat dua cuplikan vertikal 30 detik dari titik berbeda video panjang."""
    duration = 30
    starts = [max(0, total_seconds * 0.20), max(0, total_seconds * 0.65)]
    outputs = []
    for index, start in enumerate(starts, 1):
        start = min(start, max(0, total_seconds - duration))
        target = os.path.join(out_dir, f"short{index}.mp4")
        progress(80 + index * 3, f"Membuat Shorts {index} dari video panjang")
        run_ffmpeg([
            "-ss", f"{start:.3f}", *SAFE_INPUT, "-i", source, "-t", str(duration),
            "-vf", "scale=720:1280:force_original_aspect_ratio=increase,"
                   "crop=720:1280,fps=30,format=yuv420p,setsar=1",
            "-map", "0:v:0", "-map", "0:a:0", "-c:v", "libx264",
            "-preset", "veryfast", "-crf", "24", "-c:a", "aac", "-b:a", "128k",
            "-movflags", "+faststart", target,
        ], total=duration, progress=lambda value, i=index: progress(
            80 + i * 3 + int(value * 1), f"Membuat Shorts {i} dari video panjang"))
        outputs.append(target)
    return outputs
