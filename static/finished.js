const box = document.getElementById("videos");
const el = (tag, text, cls) => {
  const e = document.createElement(tag);
  if (text) e.textContent = text;
  if (cls) e.className = cls;
  return e;
};

async function load() {
  const res = await fetch("/api/videos").catch(() => null);
  const data = res ? await res.json().catch(() => ({})) : {};
  if (!res || !res.ok) return box.replaceChildren(el("p", data.error || "Gagal memuat daftar.", "error"));
  if (!data.videos.length) return box.replaceChildren(el("p", "Belum ada video jadi.", "muted"));
  box.replaceChildren(...data.videos.map(v => {
    const card = el("div", "", "card");
    card.append(el("strong", v.name),
      el("p", `${(v.size / 1048576).toFixed(0)} MB · ${new Date(v.created).toLocaleString("id-ID")}`, "muted"));
    const row = el("div", "", "actions");
    for (const [label, href] of [["Tonton", v.view], ["Unduh", v.download]]) {
      const a = el("a", label);
      a.href = href; a.target = "_blank"; a.rel = "noopener";
      row.append(a);
    }
    const del = el("button", "Hapus", "link");
    del.onclick = async () => {
      if (!confirm(`Pindahkan "${v.name}" ke sampah?`)) return;
      await fetch("/api/videos/delete", { method: "POST",
        headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id: v.id }) });
      load();
    };
    row.append(del);
    card.append(row);
    return card;
  }));
}
load();
