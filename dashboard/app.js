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
  const c=el("div","","card job-card");
  const filename=video.name||"Video tanpa nama";
  const match=filename.match(/\\s-\\s(\\d+)\\sjam\\s-\\s[^/]+\\.mp4$/i);
  const hours=match?match[1]:"";
  const title=filename.replace(/\\s-\\s\\d+\\sjam\\s-\\s[^/]+\\.mp4$/i,"").replace(/\\.mp4$/i,"");
  const date=video.created?new Date(video.created):null;
  const dateText=date&&!Number.isNaN(date.getTime())?date.toLocaleString("id-ID"):"Tanggal tidak tersedia";
  c.append(el("strong",title+(hours?" · "+hours+" jam":"")),el("p","Selesai · "+dateText,"muted"));
  const meter=el("div","","job-progress"),bar=el("progress");
  bar.max=100;bar.value=100;bar.setAttribute("aria-label","Render selesai 100 persen");
  meter.append(bar);
  const line=el("div","","job-progress-line");
  line.append(el("strong","100%"),el("span","Selesai"));
  meter.append(line);c.append(meter);
  const a=el("a","Buka di Google Drive");
  a.href=video.view||("https://drive.google.com/file/d/"+encodeURIComponent(video.id)+"/view");
  a.target="_blank";a.rel="noopener";c.append(a);
  c.append(el("p",filename,"muted"));
  return c;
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