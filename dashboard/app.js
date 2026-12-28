const $ = id => document.getElementById(id);
const el = (tag, text, cls) => {
  const e = document.createElement(tag);
  if (text) e.textContent = text;
  if (cls) e.className = cls;
  return e;
};
const { url, key } = window.CONFIG;
let session = JSON.parse(sessionStorage.getItem("session") || "null");
let timer;

function setSession(s) {
  session = s;
  if (s) sessionStorage.setItem("session", JSON.stringify(s));
  else sessionStorage.removeItem("session");
}

async function auth(grant, body) {
  const r = await fetch(`${url}/auth/v1/token?grant_type=${grant}`, {
    method: "POST", headers: { apikey: key, "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  if (!r.ok) throw new Error(r.status === 400 ? "Email atau kata sandi salah." : `Login gagal (${r.status}).`);
  setSession(await r.json());
}

async function query(path, retry = true) {
  const r = await fetch(`${url}/rest/v1/${path}`, {
    headers: { apikey: key, Authorization: `Bearer ${session.access_token}` },
  });
  if (r.status === 401 && retry) {
    try { await auth("refresh_token", { refresh_token: session.refresh_token }); }
    catch { show(false); throw new Error("Sesi habis."); }
    return query(path, false);
  }
  if (!r.ok) throw new Error(`Gagal memuat data (${r.status}).`);
  return r.json();
}

function card(job) {
  const c = el("div", "", "card");
  c.append(el("strong", `${job.title} · ${job.hours} jam`),
    el("p", `${job.status} · ${job.progress}% · ${new Date(job.created_at).toLocaleString("id-ID")}`, "muted"));
  if (job.status === "gagal") c.append(el("p", job.error, "error"));
  if (job.status === "selesai" && job.output) {
    const a = el("a", "Buka di Google Drive");
    a.href = `https://drive.google.com/file/d/${encodeURIComponent(job.output)}/view`;
    a.target = "_blank"; a.rel = "noopener";
    c.append(a);
  }
  return c;
}

function fill(id, jobs, empty) {
  $(id).replaceChildren(...(jobs.length ? jobs.map(card) : [el("p", empty, "muted")]));
}

async function load() {
  const notice = $("notice");
  try {
    const admin = await query("app_admins?select=user_id");
    const jobs = admin.length ? await query(
      "render_jobs?select=title,hours,status,progress,error,created_at,output:data->>output" +
      "&order=created_at.desc&limit=200") : [];
    notice.hidden = admin.length > 0;
    notice.textContent = "Akun ini belum didaftarkan sebagai admin.";
    const count = s => jobs.filter(j => s.includes(j.status)).length;
    $("n-total").textContent = jobs.length;
    $("n-jalan").textContent = count(["antre", "proses"]);
    $("n-selesai").textContent = count(["selesai"]);
    $("n-gagal").textContent = count(["gagal"]);
    fill("recent", jobs.slice(0, 5), "Belum ada proses render.");
    fill("videos", jobs.filter(j => j.status === "selesai"), "Belum ada video jadi.");
  } catch (e) {
    notice.hidden = false;
    notice.textContent = e.message;
  }
}

function route() {
  const page = ["buat", "jadi"].includes(location.hash.slice(1)) ? location.hash.slice(1) : "ringkasan";
  document.querySelectorAll("section").forEach(s => s.hidden = s.id !== page);
  document.querySelectorAll("nav a").forEach(a => a.classList.toggle("on", a.hash === "#" + page));
}

function show(loggedIn) {
  if (!loggedIn) setSession(null);
  $("login").hidden = loggedIn;
  $("app").hidden = !loggedIn;
  clearInterval(timer);
  if (loggedIn) { load(); timer = setInterval(load, 15000); }
}

for (let i = 1; i <= 6; i++) {
  const label = el("label", `Lagu ${i} `, "slot"), input = el("input");
  input.type = "file"; input.accept = ".mp3,.wav,.m4a,.aac,.flac,.ogg";
  label.append(input);
  $("slots").append(label);
  document.querySelector("select").append(new Option(`${i} jam`, i));
}

$("login-form").addEventListener("submit", async e => {
  e.preventDefault();
  $("login-error").textContent = "";
  try {
    await auth("password", Object.fromEntries(new FormData(e.target)));
    e.target.reset();
    show(true);
  } catch (err) { $("login-error").textContent = err.message; }
});
$("logout").onclick = () => show(false);
window.addEventListener("hashchange", route);
route();
show(Boolean(session));
