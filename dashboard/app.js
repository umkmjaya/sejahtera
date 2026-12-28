const $ = id => document.getElementById(id);
const el = (tag,text,cls) => { const e=document.createElement(tag); if(text)e.textContent=text; if(cls)e.className=cls; return e; };
const {url,key,api}=window.CONFIG;
let session=JSON.parse(sessionStorage.getItem("session")||"null"),timer;
function setSession(s){session=s;if(s)sessionStorage.setItem("session",JSON.stringify(s));else sessionStorage.removeItem("session");}
function diagnostic(stage,detail){const box=$("notice-detail");if(box){box.hidden=false;box.textContent=detail;}}
function networkError(stage,target,error){const message=error&&error.message?error.message:String(error);return new Error("Gagal menghubungi "+stage+".\nURL: "+target+"\nAsal halaman: "+location.origin+"\nJenis: "+message+"\nKemungkinan: koneksi terputus, alamat server tidak merespons, atau permintaan diblokir CORS.");}
async function auth(grant,body){const target=url+"/auth/v1/token?grant_type="+grant;let r;try{r=await fetch(target,{method:"POST",headers:{apikey:key,"Content-Type":"application/json"},body:JSON.stringify(body)});}catch(e){throw networkError("Supabase Auth (login)",target,e);}if(!r.ok){const detail=await r.text().catch(()=>"(respons tidak terbaca)");throw new Error("Login Supabase gagal.\nURL: "+target+"\nHTTP: "+r.status+" "+r.statusText+"\nRespons: "+detail.slice(0,500));}setSession(await r.json());}
async function apiFetch(path,options={},retry=true){if(!session||!session.access_token)throw new Error("Silakan masuk kembali.");const target=api+path;const headers={...(options.headers||{}),Authorization:"Bearer "+session.access_token};let r;try{r=await fetch(target,{...options,headers});}catch(e){throw networkError("Railway API "+path,target,e);}if(r.status===401&&retry&&session.refresh_token){try{await auth("refresh_token",{refresh_token:session.refresh_token});return apiFetch(path,options,false);}catch(e){show(false);throw new Error("Sesi habis saat mengakses "+target+". Detail: "+e.message);}}const raw=await r.text().catch(()=>"(respons tidak terbaca)");let data={};try{data=raw?JSON.parse(raw):{};}catch(e){throw new Error("Respons server bukan JSON.\nURL: "+target+"\nHTTP: "+r.status+"\nRespons: "+raw.slice(0,500));}if(!r.ok)throw new Error("Railway API gagal.\nURL: "+target+"\nHTTP: "+r.status+" "+r.statusText+"\nRespons: "+(data.error||raw).slice(0,500));return data;}
function card(job){const c=el("div","","card job-card");const created=job.created?new Date(job.created*1000).toLocaleString("id-ID"):"";const pct=Math.max(0,Math.min(100,Number(job.progress)||0));const labels={antre:"Menunggu antrean",proses:"Sedang diproses",selesai:"Selesai",gagal:"Gagal"};c.append(el("strong",job.title+" · "+job.hours+" jam"),el("p",(labels[job.status]||job.status)+" · "+created,"muted"));const meter=el("div","","job-progress");const bar=el("progress");bar.max=100;bar.value=pct;bar.setAttribute("aria-label","Progres render "+pct+" persen");meter.append(bar);const line=el("div","","job-progress-line");line.append(el("strong",pct+"%"),el("span",job.status==="selesai"?"100% selesai":job.status==="gagal"?"Proses terhenti":"Pembaruan otomatis"));meter.append(line);c.append(meter);if(job.step)c.append(el("p",job.step,"job-step"));if(job.status==="gagal")c.append(el("p",job.error||"Render gagal.","error"));if(job.status==="selesai"&&job.output){const a=el("a","Buka di Google Drive");a.href="https://drive.google.com/file/d/"+encodeURIComponent(job.output)+"/view";a.target="_blank";a.rel="noopener";c.append(a);}if(job.name){const a=el("a",job.name);a.href=job.view||job.download||"#";a.target="_blank";c.append(a);}return c;}
function fill(id,jobs,empty){$(id).replaceChildren(...(jobs.length?jobs.map(card):[el("p",empty,"muted")]));}
function videoCard(video){
  const group=el("article","","video-group");
  const c=el("div","","card video-ready-card");
  const filename=video.name||"Video tanpa nama";
  const match=filename.match(/\\s-\\s(\\d+)\\sjam\\s-\\s[^/]+\\.mp4$/i);
  const hours=match?match[1]:"";
  const fallbackTitle=filename.replace(/\\s-\\s\\d+\\sjam\\s-\\s[^/]+\\.mp4$/i,"").replace(/\\.mp4$/i,"");
  const settings=video.youtube||{};
  const heading=el("h2",settings.title||fallbackTitle,"video-ready-title");
  c.append(heading);
  const player=el("iframe","","video-player");
  player.src="https://drive.google.com/file/d/"+encodeURIComponent(video.id)+"/preview";
  player.title="Preview "+(settings.title||fallbackTitle);
  player.allow="autoplay";
  player.allowFullscreen=true;
  c.append(player);
  const meta=el("p","Video panjang · "+(hours?hours+" jam · ":"")+((video.created&& !Number.isNaN(new Date(video.created).getTime()))?new Date(video.created).toLocaleString("id-ID"):"Tanggal tidak tersedia"),"muted");
  c.append(meta);
  const form=el("form","","youtube-prep-form");
  form.addEventListener("submit",async e=>{
    e.preventDefault();
    const button=form.querySelector('button[type="submit"]'),status=form.querySelector(".save-status");
    button.disabled=true;status.textContent="Menyimpan pengaturan…";
    const data=new FormData(form);data.append("id",video.id);
    try{await apiFetch("/api/videos/settings",{method:"POST",body:data});status.textContent="Pengaturan tersimpan. Belum dikirim ke YouTube.";heading.textContent=form.elements.title.value||fallbackTitle;}
    catch(err){status.textContent=err.message;}
    finally{button.disabled=false;}
  });
  const titleLabel=el("label","Judul YouTube");
  const titleInput=el("input");titleInput.type="text";titleInput.name="title";titleInput.maxLength=100;titleInput.value=settings.title||fallbackTitle;titleLabel.append(titleInput);form.append(titleLabel);
  const descLabel=el("label","Deskripsi");
  const desc=el("textarea");desc.name="description";desc.rows=5;desc.maxLength=5000;desc.value=settings.description||"";desc.placeholder="Tulis deskripsi video dalam bahasa Inggris…";descLabel.append(desc);form.append(descLabel);
  const tagsLabel=el("label","Tag (pisahkan dengan koma)");
  const tags=el("textarea");tags.name="tags";tags.rows=2;tags.maxLength=2000;tags.value=settings.tags||"";tags.placeholder="deep sleep, relaxing piano, rain sounds…";tagsLabel.append(tags);form.append(tagsLabel);
  const thumbLabel=el("label","Thumbnail (JPG, PNG, WEBP · maks. 10 MB)");
  const thumb=el("input");thumb.type="file";thumb.name="thumbnail";thumb.accept="image/jpeg,image/png,image/webp";thumbLabel.append(thumb);form.append(thumbLabel);
  if(settings.thumbnail){const preview=el("img","","thumbnail-preview");preview.src="https://drive.google.com/thumbnail?id="+encodeURIComponent(settings.thumbnail)+"&sz=w1200";preview.alt="Thumbnail YouTube tersimpan";form.append(preview);}
  const scheduleLabel=el("label","Tanggal dan jam tayang (WIB)");
  const schedule=el("input");schedule.type="datetime-local";schedule.name="scheduled_at";schedule.value=settings.scheduled_at||"";scheduleLabel.append(schedule);form.append(schedule);
  const note=el("p","Pengaturan ini hanya disimpan di studio. Belum ada upload atau penjadwalan ke YouTube.","muted");
  form.append(note);
  const actions=el("div","","video-prep-actions");
  const save=el("button","Simpan pengaturan","primary");save.type="submit";actions.append(save);
  const status=el("span","Belum disimpan","save-status");actions.append(status);form.append(actions);
  c.append(form);
  const drive=el("a","Buka video panjang di Google Drive");drive.href=video.view||("https://drive.google.com/file/d/"+encodeURIComponent(video.id)+"/view");drive.target="_blank";drive.rel="noopener";c.append(drive);
  c.append(el("p",filename,"muted video-filename"));
  group.append(c);

  const panel=el("section","","shorts-panel");
  panel.append(el("h2","2 Shorts otomatis","shorts-heading"));
  const grid=el("div","","shorts-grid");
  const shorts=Array.isArray(video.shorts)?video.shorts:[];
  if(shorts.length){
    shorts.forEach((short,index)=>{
      const item=el("div","","short-card");
      item.append(el("strong",short.title||("Short "+(index+1))));
      const preview=el("iframe","","short-player");
      preview.src="https://drive.google.com/file/d/"+encodeURIComponent(short.id)+"/preview";
      preview.title="Preview "+(short.title||("Short "+(index+1)));
      preview.allow="autoplay";preview.allowFullscreen=true;
      item.append(preview);
      const link=el("a","Buka di Google Drive");
      link.href="https://drive.google.com/file/d/"+encodeURIComponent(short.id)+"/view";
      link.target="_blank";link.rel="noopener";item.append(link);
      item.append(el("p",short.name||"Video Shorts 9:16","muted short-filename"));
      grid.append(item);
    });
  }else{
    grid.append(el("p","Shorts belum tersedia untuk video lama. Video yang dirender berikutnya akan dibuatkan 2 Shorts otomatis.","muted"));
  }
  panel.append(grid);
  group.append(panel);
  return group;
}
function fillVideos(videos){$("videos").replaceChildren(...(videos.length?videos.map(videoCard):[el("p","Belum ada video jadi.","muted")]));}
async function load(){const notice=$("notice"),detail=$("notice-detail");const results=await Promise.allSettled([apiFetch("/api/jobs"),apiFetch("/api/videos")]);const labels=["Daftar pekerjaan render (/api/jobs)","Daftar video Google Drive (/api/videos)"];const errors=[];results.forEach((r,i)=>{if(r.status==="rejected")errors.push(labels[i]+": "+r.reason.message);});if(errors.length){notice.hidden=false;notice.textContent="Gagal memuat data ("+errors.length+" sumber).";detail.hidden=false;detail.textContent=errors.join("\n\n--------------------\n\n");}else{notice.hidden=true;detail.hidden=true;const jobs=results[0].value.jobs||[],videos=results[1].value.videos||[];const count=s=>jobs.filter(j=>s.includes(j.status)).length;$("n-total").textContent=jobs.length;$("n-jalan").textContent=count(["antre","proses"]);$("n-selesai").textContent=count(["selesai"]);$("n-gagal").textContent=count(["gagal"]);fill("render-jobs",jobs,"Belum ada proses render.");fillVideos(videos);}}
function route(){const page=["buat","jadi"].includes(location.hash.slice(1))?location.hash.slice(1):"ringkasan";document.querySelectorAll("section").forEach(s=>s.hidden=s.id!==page);document.querySelectorAll("nav a").forEach(a=>a.classList.toggle("on",a.hash==="#"+page));}
for(let i=1;i<=6;i++){const label=el("label","Lagu "+i+" ","slot"),input=el("input");input.type="file";input.accept=".mp3,.wav,.m4a,.aac,.flac,.ogg";input.name="song"+i;label.append(input);$("slots").append(label);}
const videoInput=$("background-video");for(let i=1;i<=6;i++)$("hours").append(new Option(i+" jam",i));
$("login-form").addEventListener("submit",async e=>{e.preventDefault();$("login-error").textContent="";try{await auth("password",Object.fromEntries(new FormData(e.target)));e.target.reset();show(true);}catch(err){$("login-error").textContent=err.message;}});
$("create-form").addEventListener("submit",async e=>{e.preventDefault();const button=$("render-button"),status=$("upload-status"),data=new FormData();data.append("title",$("title").value);data.append("hours",$("hours").value);for(let i=1;i<=6;i++){const f=document.querySelector('input[name="song'+i+'"]').files[0];if(f)data.append("song"+i,f);}if(videoInput.files[0])data.append("video",videoInput.files[0]);button.disabled=true;status.textContent="Mengunggah file… jangan tutup halaman.";try{const result=await apiFetch("/api/jobs",{method:"POST",body:data});status.textContent="Upload berhasil. Pekerjaan "+result.id+" masuk antrean render.";e.target.reset();load();}catch(err){status.textContent=err.message;diagnostic("Upload & render",err.message);}finally{button.disabled=false;}});
$("logout").onclick=()=>show(false);window.addEventListener("hashchange",route);route();
function show(loggedIn){if(!loggedIn)setSession(null);$("login").hidden=loggedIn;$("app").hidden=!loggedIn;clearInterval(timer);if(loggedIn){load();timer=setInterval(load,5000);}}
show(Boolean(session));