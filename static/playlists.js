const root = document.getElementById("playlist-list");
const form = document.getElementById("playlist-form");
const message = (text, cls="muted") => {
  const p = document.createElement("p");
  p.className = cls;
  p.textContent = text;
  return p;
};
async function api(url, options={}) {
  const res = await fetch(url, {headers: {"Content-Type":"application/json"}, ...options});
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || "Permintaan gagal.");
  return data;
}
async function load() {
  root.replaceChildren(message("Memuat playlist…"));
  try {
    const data = await api("/api/youtube/playlists");
    if (!data.playlists.length) {
      root.replaceChildren(message("Belum ada playlist di channel ini."));
      return;
    }
    root.replaceChildren(...data.playlists.map(p => {
      const card = document.createElement("section");
      card.className = "card";
      const title = document.createElement("strong");
      title.textContent = p.title;
      const meta = message(p.count + " video · " + p.privacy);
      const link = document.createElement("a");
      link.href = p.url; link.target = "_blank"; link.rel = "noopener";
      link.textContent = "Buka di YouTube";
      const addForm = document.createElement("form");
      addForm.className = "actions";
      const input = document.createElement("input");
      input.name = "video_id"; input.required = true;
      input.placeholder = "ID video YouTube (11 karakter)";
      input.maxLength = 11;
      const button = document.createElement("button");
      button.type = "submit"; button.textContent = "Tambahkan video";
      const status = document.createElement("span");
      status.className = "muted";
      addForm.append(input, button);
      addForm.onsubmit = async e => {
        e.preventDefault();
        button.disabled = true; status.textContent = "Menambahkan…";
        try {
          await api("/api/youtube/playlist-items", {method:"POST",
            body:JSON.stringify({playlist_id:p.id, video_id:input.value.trim()})});
          status.textContent = "Video berhasil ditambahkan.";
          input.value = "";
          await load();
        } catch(err) { status.textContent = err.message; }
        finally { button.disabled = false; }
      };
      card.append(title, meta, link, addForm, status);
      return card;
    }));
  } catch(err) {
    root.replaceChildren(message(err.message, "error"));
    if (/Hubungkan ulang|Token Google|izin YouTube|insufficientPermissions/i.test(err.message)) {
      const a = document.createElement("a");
      a.href = "/setup/google"; a.textContent = "Hubungkan ulang Google dengan izin YouTube";
      root.append(a);
    }
  }
}
form.addEventListener("submit", async e => {
  e.preventDefault();
  const button = form.querySelector("button[type=submit]");
  const error = document.getElementById("create-error");
  button.disabled = true; error.textContent = "";
  const values = Object.fromEntries(new FormData(form).entries());
  try {
    await api("/api/youtube/playlists", {method:"POST", body:JSON.stringify(values)});
    form.reset();
    await load();
  } catch(err) { error.textContent = err.message; }
  finally { button.disabled = false; }
});
load();
