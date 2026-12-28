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
function makeYoutubeMetadata(seed,hours){
  const raw=(seed||"Peaceful Instrumental Music").replace(/\.mp4$/i,"").replace(/[_-]+/g," ").replace(/\s+/g," ").trim();
  const lower=raw.toLowerCase();
  const tags=["relaxing instrumental music","peaceful music","calming music","background music","stress relief music","music for relaxation","serenity zen studio"];
  let mood="Relaxation", use="relaxation, quiet time, and unwinding", scene="peaceful instrumental music";
  if(/sleep|deep sleep|insomnia|bedtime/.test(lower)){mood="Deep Sleep";use="sleep, bedtime, and a calm nighttime routine";scene="soothing instrumental music for deep sleep";}
  else if(/focus|study|concentration|work/.test(lower)){mood="Focus & Study";use="studying, reading, working, and concentration";scene="calm instrumental background music for focus and study";}
  else if(/meditat|mindful|yoga|zen/.test(lower)){mood="Meditation";use="meditation, mindfulness, yoga, and breathing exercises";scene="peaceful meditation instrumental music";}
  else if(/rain|rainy|storm|thunder/.test(lower)){mood="Rainy Relaxation";use="relaxing, reading, sleeping, and enjoying a peaceful rainy atmosphere";scene="soft instrumental music with a peaceful rainy atmosphere";tags.push("rain sounds","rainy night ambience","relaxing rain music");}
  else if(/ocean|ocean waves|sea|beach|wave/.test(lower)){mood="Ocean Relaxation";use="relaxation, meditation, reading, and peaceful background listening";scene="peaceful instrumental music inspired by the ocean";tags.push("ocean waves","ocean ambience","sea sounds");}
  else if(/piano/.test(lower)){scene="soft relaxing piano music";tags.push("relaxing piano","soft piano music","peaceful piano");}
  else if(/guitar/.test(lower)){scene="gentle relaxing guitar instrumentals";tags.push("relaxing guitar","acoustic instrumental","soft guitar music");}
  else if(/ambient|atmospher/.test(lower)){scene="calm ambient instrumental music";tags.push("ambient music","peaceful ambience","calm soundscape");}
  const duration=hours?hours+" Hours":"Long Play";
  let title;
  if(/rain/.test(lower)&&/piano/.test(lower)) title="Rainy Night Piano for Relaxation & Sleep | "+duration;
  else if(/piano/.test(lower)) title="Peaceful Piano Music for "+mood+" | "+duration;
  else if(/sleep|deep sleep/.test(lower)) title="Soothing Instrumental Music for Deep Sleep | "+duration;
  else if(/focus|study|concentration|work/.test(lower)) title="Calm Instrumental Music for Focus & Study | "+duration;
  else if(/meditat|mindful|yoga|zen/.test(lower)) title="Peaceful Meditation Music for Mind & Body | "+duration;
  else title="Peaceful Instrumental Music for Relaxation | "+duration;
  const description="Settle into a calmer moment with "+scene+".\n\nThis long-play instrumental session is created for "+use+". Let the gentle sounds play in the background while you take a break, read, rest, or make space for a peaceful moment.\n\n🎧 For the best experience, listen at a comfortable volume.\n\nIf this music helps you relax, consider liking the video and subscribing to Serenity Zen Studio for more peaceful instrumental sessions.\n\n#RelaxingMusic #InstrumentalMusic #"+mood.replace(/[^a-z0-9]+/gi,"");
  const ignoredWords=new Set(["jam","hour","hours","hr","hrs","minute","minutes","min","mins","second","seconds","sec","secs","video","final","render"]);
  const titleWords=raw.toLowerCase().split(/[^a-z0-9]+/).filter(w=>
    w.length>2 &&
    !ignoredWords.has(w) &&
    !/^\\d+$/.test(w) &&
    !/^[a-f0-9]{8,}$/i.test(w) &&
    !/^[a-z0-9]{12,}$/i.test(w)
  );
  tags.push("instrumental music","calm instrumental","peaceful background music","relaxing background music","music for stress relief","soothing music",...titleWords);
  const unique=[...new Set(tags.map(tag=>tag.trim().replace(/\\s+/g," ")))].filter(tag=>
    tag &&
    !/(^|\\s)(jam|hours?|hrs?|minutes?|mins?)(\\s|$)/i.test(tag) &&
    !/(^|\\s)[a-f0-9]{8,}(\\s|$)/i.test(tag)
  );
  let tagText="";
  for(const tag of unique){const next=tagText?tagText+", "+tag:tag;if(next.length>500)break;tagText=next;}
  return {title:title.slice(0,100),description:description.slice(0,5000),tags:tagText};
}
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
  const autoButton=el("button","Isi metadata otomatis","secondary");
  autoButton.type="button";
  autoButton.addEventListener("click",()=>{
    const generated=makeYoutubeMetadata(titleInput.value||fallbackTitle,hours);
    titleInput.value=generated.title;
    desc.value=generated.description;
    tags.value=generated.tags;
    heading.textContent=generated.title;
    autoButton.textContent="Metadata berhasil dibuat";
    setTimeout(()=>autoButton.textContent="Isi metadata otomatis",2500);
  });
  form.append(autoButton);
  const titleLabel=el("label","Judul YouTube");
  const titleInput=el("input");titleInput.type="text";titleInput.name="title";titleInput.maxLength=100;titleInput.value=settings.title||fallbackTitle;titleLabel.append(titleInput);form.append(titleLabel);
  const descLabel=el("label","Deskripsi");
  const desc=el("textarea");desc.name="description";desc.rows=5;desc.maxLength=5000;desc.value=settings.description||"";desc.placeholder="Tulis deskripsi video dalam bahasa Inggris…";descLabel.append(desc);form.append(descLabel);
  const tagsLabel=el("label","Tag (pisahkan dengan koma)");
  const tags=el("textarea");tags.name="tags";tags.rows=2;tags.maxLength=2000;tags.value=settings.tags||"";tags.placeholder="deep sleep, relaxing piano, rain sounds…";tagsLabel.append(tags);form.append(tagsLabel);
  const thumbLabel=el("label","Thumbnail (JPG, PNG, WEBP · maks. 10 MB)");
  const thumb=el("input");thumb.type="file";thumb.name="thumbnail";thumb.accept="image/jpeg,image/png,image/webp";thumbLabel.append(thumb);form.append(thumbLabel);
  if(settings.thumbnail){const preview=el("img","","thumbnail-preview");preview.src="https://drive.google.com/thumbnail?id="+encodeURIComponent(settings.thumbnail)+"&sz=w1200";preview.alt="Thumbnail YouTube tersimpan";form.append(preview);}
  const privacyLabel=el("label","Visibilitas YouTube");
  const privacy=el("select");privacy.name="privacy";[["private","Pribadi (disarankan untuk pemeriksaan)"],["unlisted","Tidak publik"],["public","Publik"]].forEach(([v,t])=>{const o=el("option",t);o.value=v;privacy.append(o);});privacy.value=settings.privacy||"private";privacyLabel.append(privacy);form.append(privacyLabel);
  const scheduleLabel=el("label","Tanggal dan jam tayang (WIB)");
  const schedule=el("input");schedule.type="datetime-local";schedule.name="scheduled_at";schedule.value=settings.scheduled_at||"";scheduleLabel.append(schedule);form.append(schedule);
  const note=el("p",settings.status==="uploaded"?"Video sudah dikirim ke YouTube.":settings.status==="uploading"?"Upload YouTube sedang berjalan ("+(settings.progress||0)+"%).":settings.status==="failed"?"Upload terakhir gagal: "+(settings.error||"Periksa koneksi Google."):"Simpan metadata terlebih dahulu, lalu klik Upload ke YouTube.","muted");
  form.append(note);
  const uploadMeter=el("div","","youtube-upload-progress");
  const uploadHead=el("div","","youtube-upload-progress-head");
  const uploadStage=el("strong",settings.step||(settings.status==="uploading"?"Menyiapkan upload…":settings.status==="uploaded"?"Upload selesai":settings.status==="failed"?"Upload gagal":"Menunggu upload"));
  const uploadPercent=el("span",Math.max(0,Math.min(100,Number(settings.progress)||0))+"%");
  uploadHead.append(uploadStage,uploadPercent);
  const uploadBar=el("progress");uploadBar.max=100;uploadBar.value=Math.max(0,Math.min(100,Number(settings.progress)||0));
  uploadBar.setAttribute("aria-label","Progres upload YouTube");
  uploadMeter.append(uploadHead,uploadBar);
  if(settings.status==="uploading"||settings.status==="uploaded"||settings.status==="failed")form.append(uploadMeter);
  if(settings.status==="failed"&&settings.error)form.append(el("p",settings.error,"error youtube-upload-error"));
  if(settings.status==="uploaded"&&settings.url){const uploadedLink=el("a","Buka video di YouTube");uploadedLink.href=settings.url;uploadedLink.target="_blank";uploadedLink.rel="noopener";form.append(uploadedLink);}
  if(settings.status==="uploaded"){
    if(settings.thumbnail_uploaded)form.append(el("p","Thumbnail sudah terpasang di YouTube.","muted"));
    if(settings.thumbnail_error)form.append(el("p","Thumbnail belum terpasang: "+settings.thumbnail_error,"error"));
  }
  const actions=el("div","","video-prep-actions");
  const save=el("button","Simpan pengaturan","primary");save.type="submit";actions.append(save);
  const upload=el("button",settings.status==="uploaded"?"Sudah diunggah":settings.status==="uploading"?"Mengunggah…":"Upload ke YouTube","primary");upload.type="button";upload.disabled=settings.status==="uploaded"||settings.status==="uploading";upload.addEventListener("click",async()=>{upload.disabled=true;note.textContent="Railway sedang mengirim video ke YouTube…";try{const settingsData=new FormData(form);settingsData.append("id",video.id);await apiFetch("/api/videos/settings",{method:"POST",body:settingsData});await apiFetch("/api/videos/upload",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({id:video.id})});note.textContent="Upload dimulai di Railway. Progres akan diperbarui otomatis."; }catch(err){note.textContent=err.message;upload.disabled=false;}});actions.append(upload);
  if(settings.status==="uploaded"){
    const thumbButton=el("button","Kirim thumbnail ke YouTube","secondary");thumbButton.type="button";
    thumbButton.addEventListener("click",async()=>{
      thumbButton.disabled=true;note.textContent="Menyimpan thumbnail ke YouTube…";
      try{
        const data=new FormData(form);data.append("id",video.id);
        await apiFetch("/api/videos/settings",{method:"POST",body:data});
        const result=await apiFetch("/api/youtube/thumbnail",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({id:video.id})});
        note.textContent=result.message||"Thumbnail berhasil dipasang.";
      }catch(err){note.textContent="Thumbnail gagal dipasang: "+err.message;}
      finally{thumbButton.disabled=false;}
    });actions.append(thumbButton);
  }
  const deleteButton=el("button","Hapus video jadi","danger");deleteButton.type="button";
  deleteButton.addEventListener("click",async()=>{
    if(!window.confirm("Hapus file video jadi dan 2 Shorts dari Google Drive? File musik dan video latar di Arsip tidak akan dihapus. Video yang sudah diunggah ke YouTube tetap ada di channel."))return;
    deleteButton.disabled=true;note.textContent="Menghapus file video jadi…";
    try{const result=await apiFetch("/api/videos/delete",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({id:video.id})});note.textContent=result.message||"File video dihapus.";lastVideosSignature=null;await load();}
    catch(err){note.textContent="Gagal menghapus: "+err.message;deleteButton.disabled=false;}
  });
  actions.append(deleteButton);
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
let lastVideosSignature=null;
function fillVideos(videos,force=false){const signature=JSON.stringify(videos);if(!force&&signature===lastVideosSignature)return;lastVideosSignature=signature;$("videos").replaceChildren(...(videos.length?videos.map(videoCard):[el("p","Belum ada video jadi.","muted")]));}
async function load(){const notice=$("notice"),detail=$("notice-detail");const results=await Promise.allSettled([apiFetch("/api/jobs"),apiFetch("/api/videos")]);const labels=["Daftar pekerjaan render (/api/jobs)","Daftar video Google Drive (/api/videos)"];const errors=[];results.forEach((r,i)=>{if(r.status==="rejected")errors.push(labels[i]+": "+r.reason.message);});if(errors.length){notice.hidden=false;notice.textContent="Gagal memuat data ("+errors.length+" sumber).";detail.hidden=false;detail.textContent=errors.join("\n\n--------------------\n\n");}else{notice.hidden=true;detail.hidden=true;const jobs=results[0].value.jobs||[],videos=results[1].value.videos||[];const count=s=>jobs.filter(j=>s.includes(j.status)).length;$("n-total").textContent=jobs.length;$("n-jalan").textContent=count(["antre","proses"]);$("n-selesai").textContent=count(["selesai"]);$("n-gagal").textContent=count(["gagal"]);fill("render-jobs",jobs,"Belum ada proses render.");fillVideos(videos);}}
async function loadArchive(tab="audio"){
  const root=$("archive-content");
  if(!root)return;
  root.replaceChildren(el("p","Memuat arsip…","muted"));
  try{
    const data=await apiFetch("/api/archive");
    const items=tab==="audio"?(data.audio||[]):tab==="backgrounds"?(data.backgrounds||[]):(data.history||[]);
    if(!items.length){root.replaceChildren(el("p",tab==="audio"?"Belum ada file musik diarsip.":tab==="backgrounds"?"Belum ada video latar diarsip.":"Belum ada riwayat upload YouTube.","muted"));return;}
    root.replaceChildren(...items.map(item=>{
      const c=el("article","","card archive-item");
      const dateValue=tab==="history"?(item.uploaded_at||item.created):(item.created);
      const date=dateValue?new Date(dateValue*1000).toLocaleString("id-ID"):"Tanggal tidak tersedia";
      c.append(el("strong",item.title||item.name||"Video"),el("p",date,"muted"));
      if(tab==="history"){
        const state=item.status==="uploaded"?"Berhasil diunggah":item.status==="failed"?"Upload gagal":item.status==="uploading"?"Sedang upload":"Riwayat";
        c.append(el("p",state,"muted"));
        if(item.error)c.append(el("p",item.error,"error"));
        if(item.url){const a=el("a","Buka di YouTube");a.href=item.url;a.target="_blank";a.rel="noopener";c.append(a);}
      }else{
        c.append(el("p",item.name,"muted"));
        const a=el("a","Buka file di Google Drive");a.href=item.view;a.target="_blank";a.rel="noopener";c.append(a);
        const download=el("a","Unduh");download.href=item.download;download.target="_blank";download.rel="noopener";download.style.marginLeft="18px";c.append(download);
      }
      return c;
    }));
  }catch(err){root.replaceChildren(el("p",err.message,"error"));}
}
document.querySelectorAll("[data-archive-tab]").forEach(button=>button.addEventListener("click",()=>{
  document.querySelectorAll("[data-archive-tab]").forEach(b=>b.classList.toggle("on",b===button));
  loadArchive(button.dataset.archiveTab);
}));
async function loadPlaylists(){
  const root=$("playlist-list");
  if(!root)return;
  root.replaceChildren(el("p","Memuat playlist…","muted"));
  try{
    const data=await apiFetch("/api/youtube/playlists");
    const items=data.playlists||[];
    if(!items.length){root.replaceChildren(el("p","Belum ada playlist di channel ini.","muted"));return;}
    root.replaceChildren(...items.map(p=>{
      const c=el("article","","card");
      c.append(el("strong",p.title),el("p",p.count+" video · "+p.privacy,"muted"));
      const link=el("a","Buka di YouTube");link.href=p.url;link.target="_blank";link.rel="noopener";c.append(link);
      const f=el("form","","playlist-add-form");
      const input=el("input");input.name="video_id";input.required=true;input.maxLength=11;input.placeholder="ID video YouTube (11 karakter)";
      const button=el("button","Tambahkan video","secondary");button.type="submit";
      const status=el("span","","muted");
      f.append(input,button);
      f.addEventListener("submit",async e=>{
        e.preventDefault();button.disabled=true;status.textContent="Menambahkan…";
        try{await apiFetch("/api/youtube/playlist-items",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({playlist_id:p.id,video_id:input.value.trim()})});status.textContent="Video berhasil ditambahkan.";input.value="";await loadPlaylists();}
        catch(err){status.textContent=err.message;}
        finally{button.disabled=false;}
      });
      c.append(f,status);return c;
    }));
  }catch(err){
    root.replaceChildren(el("p",err.message,"error"));
  }
}
const playlistForm=$("playlist-form");
if(playlistForm)playlistForm.addEventListener("submit",async e=>{
  e.preventDefault();
  const button=playlistForm.querySelector('button[type="submit"]');
  const error=$("playlist-error");error.textContent="";button.disabled=true;
  const values=Object.fromEntries(new FormData(playlistForm).entries());
  try{await apiFetch("/api/youtube/playlists",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(values)});playlistForm.reset();await loadPlaylists();}
  catch(err){error.textContent=err.message;}
  finally{button.disabled=false;}
});

async function loadYoutubeConnection(){
  const status=$("youtube-connection-status"),error=$("youtube-connect-error"),button=$("youtube-connect"),help=$("youtube-setup-help");
  if(!status)return;
  status.textContent="Memverifikasi token dan channel YouTube…";error.textContent="";
  if(help)help.hidden=true;
  try{
    const data=await apiFetch("/api/youtube/connection");
    if(data.connected){
      status.textContent="YouTube terhubung dan terverifikasi"+(data.channel?" — "+data.channel:"")+".";
      button.textContent="Otorisasi ulang YouTube";
      if(help)help.hidden=true;
    }else if(data.configured){
      status.textContent="Kredensial terpasang, tetapi channel belum berhasil diverifikasi.";
      error.textContent=data.verification_error||"Periksa kembali izin OAuth YouTube.";
      button.textContent="Hubungkan ulang YouTube";
      if(help)help.hidden=true;
    }else{
      status.textContent="YouTube belum terhubung. Kredensial YouTube belum lengkap di Railway.";
      button.textContent="Hubungkan YouTube";
      if(help)help.hidden=false;
    }
  }catch(err){
    status.textContent="Status koneksi belum dapat diperiksa.";
    error.textContent=err.message;
    button.textContent="Coba periksa lagi";
  }
}
const youtubeConnectButton=$("youtube-connect");
if(youtubeConnectButton)youtubeConnectButton.addEventListener("click",async()=>{
  const error=$("youtube-connect-error");error.textContent="";youtubeConnectButton.disabled=true;
  try{const data=await apiFetch("/api/youtube/connect",{method:"POST"});window.location.href=data.url;}
  catch(err){error.textContent=err.message;youtubeConnectButton.disabled=false;}
});

function route(){const page=["buat","jadi","arsip","playlist","koneksi"].includes(location.hash.slice(1))?location.hash.slice(1):"ringkasan";document.querySelectorAll("section").forEach(s=>s.hidden=s.id!==page);document.querySelectorAll("nav a").forEach(a=>a.classList.toggle("on",a.hash==="#"+page));if(page==="arsip"&&session)loadArchive(document.querySelector("[data-archive-tab].on")?.dataset.archiveTab||"audio");if(page==="playlist"&&session)loadPlaylists();if(page==="koneksi"&&session)loadYoutubeConnection();}
for(let i=1;i<=6;i++){const label=el("label","Lagu "+i+" ","slot"),input=el("input");input.type="file";input.accept=".mp3,.wav,.m4a,.aac,.flac,.ogg";input.name="song"+i;label.append(input);$("slots").append(label);}
const videoInput=$("background-video");for(let i=1;i<=6;i++)$("hours").append(new Option(i+" jam",i));
$("login-form").addEventListener("submit",async e=>{e.preventDefault();$("login-error").textContent="";try{await auth("password",Object.fromEntries(new FormData(e.target)));e.target.reset();show(true);}catch(err){$("login-error").textContent=err.message;}});
$("create-form").addEventListener("submit",async e=>{e.preventDefault();const button=$("render-button"),status=$("upload-status"),data=new FormData();data.append("title",$("title").value);data.append("hours",$("hours").value);for(let i=1;i<=6;i++){const f=document.querySelector('input[name="song'+i+'"]').files[0];if(f)data.append("song"+i,f);}if(videoInput.files[0])data.append("video",videoInput.files[0]);button.disabled=true;status.textContent="Mengunggah file… jangan tutup halaman.";try{const result=await apiFetch("/api/jobs",{method:"POST",body:data});status.textContent="Upload berhasil. Pekerjaan "+result.id+" masuk antrean render.";e.target.reset();load();}catch(err){status.textContent=err.message;diagnostic("Upload & render",err.message);}finally{button.disabled=false;}});
$("logout").onclick=()=>show(false);window.addEventListener("hashchange",route);route();
function show(loggedIn){if(!loggedIn)setSession(null);$("login").hidden=loggedIn;$("app").hidden=!loggedIn;clearInterval(timer);if(loggedIn){route();load();timer=setInterval(load,5000);}}
show(Boolean(session));