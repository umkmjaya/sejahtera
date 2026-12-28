const $ = id => document.getElementById(id);
const form = $("form");
const el = (tag, text, cls) => {
  const e = document.createElement(tag);
  if (text) e.textContent = text;
  if (cls) e.className = cls;
  return e;
};
let videoOk = false;

$("video").addEventListener("change", () => {
  const file = $("video").files[0], v = $("preview");
  videoOk = false; v.hidden = !file; $("vinfo").textContent = "";
  if (!file) return;
  v.src = URL.createObjectURL(file);
  v.onloadedmetadata = () => {
    videoOk = v.duration >= 6.9 && v.duration <= 15.5;
    $("vinfo").textContent = `Durasi ${v.duration.toFixed(1)} detik` +
      (videoOk ? "" : " — harus 7 sampai 15 detik");
  };
  // Format yang tidak bisa dipratinjau tetap diperiksa di server.
  v.onerror = () => { v.hidden = true; videoOk = true; };
});

form.addEventListener("submit", e => {
  e.preventDefault();
  const msg = $("msg");
  msg.textContent = "";
  if (![...form.querySelectorAll(".slot input")].some(i => i.files.length))
    return msg.textContent = "Isi minimal 1 lagu.";
  if (!$("video").files.length) return msg.textContent = "Pilih video latar.";
  if (!videoOk) return msg.textContent = "Video latar harus 7 sampai 15 detik.";

  const xhr = new XMLHttpRequest(), bar = $("upload");
  xhr.open("POST", "/api/jobs");
  xhr.upload.onprogress = p => { if (p.lengthComputable) bar.value = p.loaded / p.total * 100; };
  const done = () => { $("go").disabled = false; $("go").textContent = "Render video"; bar.hidden = true; };
  xhr.onload = () => {
    done();
    let data = {};
    try { data = JSON.parse(xhr.responseText); } catch {}
    if (xhr.status === 201) { form.reset(); $("preview").hidden = true; $("vinfo").textContent = ""; refresh(); }
    else msg.textContent = data.error || `Upload gagal (${xhr.status}).`;
  };
  xhr.onerror = () => { done(); msg.textContent = "Koneksi terputus saat upload."; };
  $("go").disabled = true; $("go").textContent = "Mengunggah…"; bar.value = 0; bar.hidden = false;
  xhr.send(new FormData(form));
});

async function refresh() {
  const res = await fetch("/api/jobs").catch(() => null);
  if (!res || !res.ok) return;
  const { jobs } = await res.json();
  if (!jobs.length) return;
  $("jobs").replaceChildren(...jobs.map(j => {
    const card = el("div", "", "card job");
    card.append(el("strong", `${j.title} · ${j.hours} jam`));
    if (j.status === "gagal") card.append(el("p", j.error, "error"));
    else if (j.status === "selesai") {
      const a = el("a", "Selesai — buka Video Jadi");
      a.href = "/video-jadi";
      card.append(a);
    } else {
      const bar = el("progress");
      bar.max = 100; bar.value = j.progress;
      card.append(bar, el("p", `${j.step} (${j.progress}%)`, "muted"));
    }
    return card;
  }));
}
refresh();
setInterval(refresh, 4000);
