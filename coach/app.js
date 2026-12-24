/* Jarvis – persönliche Trainings- und Ernährungs-App */
(async () => {
"use strict";
const $ = id => document.getElementById(id);
const VERSION = 4;
const DEFAULT_SETTINGS = {
  supplements:["Kreatin (5 g)"], cycle:["U1","U2","Pause"], restSeconds:150,
  proteinTarget:160, fiberTarget:30, favorites:[], plan:{U1:[],U2:[]},
  reminders:{kreatin:{on:true,time:"21:00"},training:{on:true,time:"17:00"}},
  noteFolders:[{id:"uni",name:"Uni & Oviedo",icon:"uni"},{id:"karriere",name:"Praktikum & Karriere",icon:"karriere"},{id:"training",name:"Training & Ernährung",icon:"training"},{id:"privat",name:"Ideen & Privates",icon:"privat"}], goalDate:"2027-01-31", goalLabel:"Ende des Auslandssemesters", playlistUrl:"", soundcloudUrl:"", autoMusic:"soundcloud", startSound:true
};
const iso = d => d.toLocaleDateString("sv-SE");
const TODAY = () => iso(new Date());
const shift = (s,n) => { const d=new Date(s+"T12:00:00"); d.setDate(d.getDate()+n); return iso(d); };
const dLabel = ds => `${ds.slice(8)}.${ds.slice(5,7)}.`;
const esc = s => String(s ?? "").replace(/[&<>"]/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;"}[c]));
const r = n => Math.round(Number(n)||0);
const de = (n,d=1) => { const v=Math.round((Number(n)||0)*10**d)/10**d; return String(v).replace(".",","); };
const fmtKg = k => k==null ? "KG" : de(k);
const e1 = (kg,reps) => kg*(1+reps/30);
const nowTime = () => new Date().toLocaleTimeString("de-DE",{hour:"2-digit",minute:"2-digit"});

let tab = "heute", cur = TODAY(), settings = structuredClone(DEFAULT_SETTINGS);
let unit = null, unitManual = false, selEx = null, selMeas = "biceps";
const days = new Map();
let reports = [];
const notes = new Map();
let noteQ = "", noteTag = "", noteFolder = null;
let sb = null, session = null;
const extraRows = {};

/* ---------------- storage + offline queue ---------------- */
const LS = {get:k=>{try{return JSON.parse(localStorage.getItem(k));}catch(e){return null;}}, set:(k,v)=>{try{localStorage.setItem(k,JSON.stringify(v));}catch(e){}}};
let pending = LS.get("jv-pending") || {};
const setStatus = t => { $("status").textContent = t; };
const cacheAll = () => LS.set("jv-cache",{settings,days:[...days.values()],reports,notes:[...notes.values()]});
let flushing=false;
async function flush(){
  if(flushing||!sb||!session) return; flushing=true;
  try{
    for(const [path,data] of Object.entries(pending)){
      const [table,id]=path.split("/");
      const {error}= data===null ? await sb.from(table).delete().eq("id",id) : await sb.from(table).upsert({id,data,updated_at:new Date().toISOString()});
      if(error) throw error;
      delete pending[path]; LS.set("jv-pending",pending);
    }
    setStatus("Synchronisiert");
  }catch(e){ setStatus(navigator.onLine?"Speichern fehlgeschlagen, neuer Versuch folgt":"Offline – wird später gespeichert"); }
  flushing=false;
}
function write(path,data){ pending[path]=data; LS.set("jv-pending",pending); cacheAll(); return flush(); }
const emptyDay = date => ({date, meals:[], supps:{}, training:{type:"",sets:[]}, weight:null, waist:null});
const getDay = date => { const d=structuredClone(days.get(date)||emptyDay(date)); d.meals=d.meals||[]; d.supps=d.supps||{}; d.training=d.training||{type:"",sets:[]}; d.training.sets=d.training.sets||[]; return d; };
const saveDay = d => { days.set(d.date,d); render(); return write("days/"+d.date,d); };
const saveSettings = s => { settings=s; render(); return write("settings/main",s); };
const sorted = () => [...days.values()].sort((a,b)=>a.date<b.date?-1:1);
/* Vitamine: Referenzwerte DGE/ÖGE 2024 für Männer (Altersgruppe 25–<51; B6 laut DGE 1,6 mg für erwachsene Männer).
   Datenformat: meal.vit / item.vit / per100.vit = {a:µg,d:µg,e:mg,c:mg,b1:mg,b2:mg,b6:mg,b12:µg,fol:µg,mg:mg,zn:mg,fe:mg,ca:mg,k:mg,jod:µg} – fehlender Schlüssel = unbekannt */
const VITS=[["a","Vitamin A","µg",850],["d","Vitamin D","µg",20],["e","Vitamin E","mg",14],["c","Vitamin C","mg",110],["b1","Vitamin B1","mg",1.2],["b2","Vitamin B2","mg",1.4],["b6","Vitamin B6","mg",1.6],["b12","Vitamin B12","µg",4],["fol","Folat","µg",300],
  /* Mineralstoffe (DGE/ÖGE, Männer ab 19): Mg Schätzwert 2021, Zink bei mittlerer Phytatzufuhr, Kalium Schätzwert; im selben vit-Objekt gespeichert */
  ["mg","Magnesium","mg",350,"min"],["zn","Zink","mg",14,"min"],["fe","Eisen","mg",11,"min"],["ca","Calcium","mg",1000,"min"],["k","Kalium","mg",4000,"min"],["jod","Jod","µg",200,"min"]];
const VIT_FOCUS=["d","c","fol","b12","mg","zn","fe","ca"];
const VIT_DEFAULT=Object.fromEntries(VITS.map(v=>[v[0],v[3]]));
const vitTarget=k=>{ const t=settings.vitTargets?.[k]; return t==null?VIT_DEFAULT[k]:+t||0; };
const hasVit=v=>v&&typeof v==="object"&&Object.keys(v).some(k=>v[k]!=null&&!isNaN(+v[k]));
const vitScale=(v,f)=>hasVit(v)?Object.fromEntries(Object.entries(v).filter(([,x])=>x!=null&&!isNaN(+x)).map(([k,x])=>[k,+x*f])):null;
const vitAdd=(a,b)=>{ if(!hasVit(b)) return a; const o={...(a||{})}; for(const [k,x] of Object.entries(b)) if(x!=null&&!isNaN(+x)) o[k]=(o[k]||0)+(+x); return o; };
const vitRound=v=>hasVit(v)?Object.fromEntries(Object.entries(v).filter(([,x])=>x!=null&&!isNaN(+x)).map(([k,x])=>[k,Math.round(+x*100)/100])):null;
const mealVit=m=>hasVit(m.vit)?m.vit:(m.items||[]).reduce((a,i)=>vitAdd(a,i.vit),null);
/* Supplements: settings.suppNut = {"<Name>":{<vit-Schlüssel>:Menge}} – abgehakte Supplements zählen mit */
const suppVit=d=>(settings.supplements||[]).reduce((a,sn)=>d.supps?.[sn]&&hasVit(settings.suppNut?.[sn])?vitAdd(a,settings.suppNut[sn]):a,null);
const vitTotals=d=>vitAdd((d.meals||[]).reduce((a,m)=>vitAdd(a,mealVit(m)),{}),suppVit(d));
/* OFF liefert Vitamine in g pro 100 g */
const OFF_VIT={a:["vitamin-a_100g",1e6],d:["vitamin-d_100g",1e6],e:["vitamin-e_100g",1e3],c:["vitamin-c_100g",1e3],b1:["vitamin-b1_100g",1e3],b2:["vitamin-b2_100g",1e3],b6:["vitamin-b6_100g",1e3],b12:["vitamin-b12_100g",1e6],fol:["vitamin-b9_100g",1e6],mg:["magnesium_100g",1e3],zn:["zinc_100g",1e3],fe:["iron_100g",1e3],ca:["calcium_100g",1e3],k:["potassium_100g",1e3],jod:["iodine_100g",1e6]};
const offVit=n=>{ const o={}; for(const [k,[f,m]] of Object.entries(OFF_VIT)){ let x=n[f]; if(k==="fol"&&x==null) x=n["folates_100g"]; if(x!=null&&x!==""&&!isNaN(+x)) o[k]=+x*m; } return hasVit(o)?o:null; };
const totals = d => (d.meals||[]).reduce((a,m)=>({kcal:a.kcal+(+m.kcal||0),carbs:a.carbs+(+m.carbs||0),protein:a.protein+(+m.protein||0),fat:a.fat+(+m.fat||0),fiber:a.fiber+(+m.fiber||0)}),{kcal:0,carbs:0,protein:0,fat:0,fiber:0});

/* ---------------- ui helpers ---------------- */
let toastT=null;
function toast(msg,cls=""){ const t=$("toast"); t.textContent=msg; t.className="toast "+cls; t.hidden=false; clearTimeout(toastT); toastT=setTimeout(()=>t.hidden=true,2600); }
function openSheet(html,onMount){
  const host=$("sheethost");
  host.innerHTML=`<div class="scrim" id="scrim"><div class="sheet" role="dialog" aria-modal="true"><div class="grab"></div>${html}</div></div>`;
  $("scrim").addEventListener("click",e=>{ if(e.target.id==="scrim") closeSheet(); });
  onMount && onMount(host.querySelector(".sheet"));
}
function closeSheet(){ stopScan(); const host=$("sheethost"), sc=host.querySelector(".scrim");
  if(!sc||window.matchMedia("(prefers-reduced-motion: reduce)").matches){ host.innerHTML=""; return; }
  sc.classList.add("closing"); setTimeout(()=>{ if(sc.parentNode===host) host.innerHTML=""; },170); }
const ICON = {
  check:'<svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12l5 5 9-10"/></svg>',
  plus:'<svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><path d="M12 5v14M5 12h14"/></svg>',
  star:'<svg class="icon" viewBox="0 0 24 24" fill="currentColor"><path d="M12 3l2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1L3.2 9.5l6.1-.9z"/></svg>',
  music:'<svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 18V5l11-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="17" cy="16" r="3"/></svg>',
  camera:'<svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 8h3l2-3h6l2 3h3v11H4z"/><circle cx="12" cy="13" r="3.5"/></svg>',
};

/* ---------------- training logic ---------------- */
function history(name){
  const out=[]; sorted().forEach(d=>{ const s=(d.training?.sets||[]).find(x=>x.name===name); if(s&&s.detail?.length) out.push({date:d.date,detail:s.detail}); }); return out;
}
// bester Satz = höchstes Gewicht, bei Gleichstand mehr Wiederholungen (echte Werte, keine Schätzung)
function bestSet(detail){ return detail.reduce((b,x)=>better(x,b)?x:b,null); }
function better(a,b){ if(!a) return false; if(!b) return true; const ak=a.kg||0, bk=b.kg||0; return ak>bk || (ak===bk && (a.reps||0)>(b.reps||0)); }
const fmtSet = x => x ? (x.kg ? `${fmtKg(x.kg)} kg × ${x.reps}` : `${x.reps} Wdh`) : "–";
function bestEver(h){ return h.reduce((b,x)=>{ const c=bestSet(x.detail); return better(c,b)?c:b; },null); }
const step = kg => kg>=40?5:kg>=20?2:1;
function suggestion(p,last){
  const [lo,hi]=p.reps;
  if(!last) return {text:`${p.sets} × ${lo}–${hi} Wdh, Gewicht frei wählen`,kg:null,reps:lo};
  const d=last.detail, top=Math.max(0,...d.map(x=>x.kg||0)), bw=!top;
  const atTop=d.length>=p.sets && d.slice(0,p.sets).every(x=>x.reps>=hi);
  if(bw){
    if(atTop) return {text:`Alle Sätze ${hi}+ → mit Zusatzgewicht starten (z. B. 5 kg)`,kg:5,reps:lo,up:true};
    const g=Math.min(hi,Math.max(...d.map(x=>x.reps))+1); return {text:`Körpergewicht, Ziel ${g}+ Wdh im ersten Satz`,kg:null,reps:g};
  }
  if(atTop){ const nk=Math.round((top+step(top))*10)/10; return {text:`Steigern auf ca. ${fmtKg(nk)} kg × ${lo}+`,kg:nk,reps:lo,up:true}; }
  const g=Math.min(hi,(d[0]?.reps||lo)+1);
  return {text:`${fmtKg(top)} kg halten · Ziel ${g} Wdh im ersten Satz`,kg:top,reps:g};
}
function nextDue(){
  const cyc=settings.cycle||["U1","U2","Pause"], t=TODAY(), tt=days.get(t)?.training?.type;
  if(tt && cyc.includes(tt) && tt!=="Pause") return {unit:tt,today:true};
  const past=sorted().filter(d=>d.date<t && ["U1","U2"].includes(d.training?.type) && (d.training.sets||[]).length).pop();
  if(!past) return {unit:"U1"};
  const i=cyc.indexOf(past.training.type), gap=Math.round((new Date(t)-new Date(past.date))/864e5);
  let u=cyc[(i+1)%cyc.length]; if(u==="Pause" && gap>=2) u=cyc[(i+2)%cyc.length];
  return {unit:u,gap,last:past};
}
function progressData(){
  const ex=new Map();
  sorted().forEach(d=>(d.training?.sets||[]).forEach(s=>{
    const det=s.detail||[]; if(!det.length) return; const b=bestSet(det); if(!b) return;
    const e=ex.get(s.name)||{name:s.name,bw:!b.kg,pts:[]};
    e.pts.push({date:d.date,kg:b.kg||null,reps:b.reps,v:b.kg||b.reps}); ex.set(s.name,e);
  }));
  ex.forEach(e=>{ e.bw=!e.pts.some(x=>x.kg); e.pts.forEach(x=>x.v=e.bw?x.reps:(x.kg||0)); });
  return [...ex.values()];
}
function classify(e){
  const P=e.pts, f=P[0], l=P[P.length-1];
  const bestBefore=P.slice(0,-1).reduce((b,x)=>better(x,b)?x:b,null);
  const before3=P.slice(0,-3).reduce((b,x)=>better(x,b)?x:b,null);
  let st="stabil";
  if(P.length<3) st="wenig";
  else if(better(l,bestBefore)) st="best";
  else if(P.length>=4 && !P.slice(-3).some(x=>better(x,before3))) st="stagniert";
  const dKg=(l.kg||0)-(f.kg||0), dR=l.reps-f.reps;
  const sg=v=>v>0?"+":v?"":"±", delta = !e.bw&&dKg!==0 ? `${sg(dKg)}${de(dKg)} kg` : `${sg(dR)}${dR} Wdh`;
  const up = e.bw ? dR>=0 : (dKg>0 || (dKg===0 && dR>=0));
  return {f,l,st,delta,up,dropped:!e.bw && l.kg<f.kg};
}
const stChip = st => ({best:'<span class="chip pr">Bestwert</span>',stagniert:'<span class="chip warn">stagniert</span>',wenig:'<span class="chip">wenig Daten</span>',stabil:'<span class="chip">stabil</span>'}[st]);

/* ---------------- streaks ---------------- */
function streaks(){
  const t=TODAY(), pt=+settings.proteinTarget||0;
  const sess=sorted().filter(d=>(d.training?.sets||[]).some(s=>(s.detail||[]).length)).map(d=>d.date);
  let train=0;
  if(sess.length && Math.round((new Date(t)-new Date(sess[sess.length-1]))/864e5)<=2){
    train=1; for(let i=sess.length-1;i>0;i--){ const g=Math.round((new Date(sess[i])-new Date(sess[i-1]))/864e5); if(g<=2) train++; else break; } }
  let prot=0; if(pt){ let day=t; if(totals(days.get(day)||emptyDay(day)).protein<pt) day=shift(day,-1); while(totals(days.get(day)||emptyDay(day)).protein>=pt){prot++;day=shift(day,-1);} }
  const kre=settings.supplements.find(s=>/kreatin/i.test(s)); let k=0;
  if(kre){ let day=t; if(!days.get(day)?.supps?.[kre]) day=shift(day,-1); while(days.get(day)?.supps?.[kre]){k++;day=shift(day,-1);} }
  const goal=goalNow(), left=goal?dayDiff(t,goal.date):null;
  return {goal,train,prot,kre:k,hasKre:!!kre,left,pt};
}

/* ---------------- Plateau-Coach (v40): nur echte Werte, kein geschätztes 1RM ---------------- */
// Fortschritt = ein Satz, den bisher kein gleich früher oder späterer Satz mit mind. gleichem Gewicht UND gleichen Wdh erreicht hat
function progressed(h,i){ const prev=h.slice(0,i);
  return h[i].detail.some((x,k)=>(k===0||prev.some(s=>s.detail.length>k)) && !prev.some(s=>s.detail.some((y,j)=>j>=k&&(y.kg||0)>=(x.kg||0)&&(y.reps||0)>=(x.reps||0)))); }
function stallCount(h){ let n=0; for(let i=h.length-1;i>0;i--){ if(progressed(h,i)) break; n++; } return n; }
const topKg=x=>Math.max(0,...x.detail.map(s=>s.kg||0));
const half=x=>Math.round(x*2)/2;
const mmss=s=>`${Math.floor(s/60)}:${String(s%60).padStart(2,"0")}`;
function plateau(p,h){
  if(h.length<4) return null; const n=stallCount(h); if(n<3) return null;
  const [lo,hi]=p.reps, L=h[h.length-1].detail, top=topKg(h[h.length-1]), S=L.slice(0,p.sets);
  if(S.length>=p.sets&&S.every(x=>x.reps>=hi)) return null;                      // dann greift schon „Steigern“
  const recent=Math.max(...h.slice(-4,-1).map(topKg));
  const a=(kind,text,o={})=>({n,kind,text,kg:top||null,reps:Math.min(hi,(L[0]?.reps||lo)+1),...o});
  if(top&&top<recent) return a("aufbau",`Bei ${fmtKg(top)} kg bleiben, bis ${p.sets} × ${hi} stehen. Erst dann wieder schwerer.`);
  const f=x=>x.detail[0]?.reps||0;
  if(top&&f(h[h.length-1])<lo&&f(h[h.length-2])<lo){
    const known=Math.max(0,...h.flatMap(x=>x.detail.map(s=>s.kg||0)).filter(k=>k<top*.97&&k>=top*.8)), kg=known||half(top*.925);
    return a("schwer",`${fmtKg(top)} kg sind für ${lo}–${hi} Wdh noch zu schwer. Zurück auf ${fmtKg(kg)} kg, bis ${p.sets} × ${hi} stehen.`,{kg,reps:lo}); }
  if(n>=6&&top){ const kg=half(top*.9); return a("entlasten",`Seit ${n} Einheiten fest. Einmal ca. ${fmtKg(kg)} kg für saubere ${hi} Wdh, danach wieder ${fmtKg(top)} kg.`,{kg,reps:hi}); }
  const s1=L[0],s2=L[1];
  if(s1&&s2&&(s1.kg||0)===(s2.kg||0)&&s1.reps-s2.reps>=2){ const rest=Math.min(240,Math.max(180,(+settings.restSeconds||150)+60));
    return a("pause",`Satz 2 bricht um ${s1.reps-s2.reps} Wdh ein. ${mmss(rest)} min Pause, dann Satz 2 auf ${s2.reps+1} Wdh.`,{reps:s1.reps}); }
  const w=s2&&(s2.reps<s1.reps||(s2.kg||0)<(s1.kg||0)||s1.reps>=hi)?1:0, g=L[w];
  return a("mini",`Nur ein Ziel: Satz ${w+1} mit ${g.kg?fmtKg(g.kg)+" kg":"Körpergewicht"} auf ${g.reps+1} Wdh.`,{reps:w?s1.reps:Math.min(hi,s1.reps+1)});
}
const planAll=()=>{ const m=new Map(); [...(settings.plan?.U1||[]),...(settings.plan?.U2||[])].forEach(p=>{ if(!m.has(p.name)) m.set(p.name,p); }); return m; };
function plateaus(until){ return [...planAll().values()].map(p=>{ const h=history(p.name).filter(x=>!until||x.date<=until); const c=plateau(p,h); return c&&{p,c,last:h[h.length-1]}; }).filter(Boolean).sort((a,b)=>b.c.n-a.c.n); }
function plateauCard(){
  const L=plateaus(); const known=[...planAll().values()].filter(p=>history(p.name).length>=4).length;
  if(!known) return "";
  return `<section class="card"><div class="row between"><h2>Plateau-Coach</h2><span class="hint">${L.length} von ${known} Übungen</span></div>
    ${L.length?(L=>`<div class="list">${L.slice(0,2).join("")}</div>${L.length>2?`<details class="vitbox more"><summary class="row between"><span>${L.length-2} weitere</span><span class="chev">▾</span></summary><div class="list">${L.slice(2).join("")}</div></details>`:""}`)(L.map(({p,c,last})=>`<div class="it plt"><div class="t"><div>${esc(p.name)}</div><div class="hint num">Zuletzt ${last.detail.map(x=>x.kg?`${fmtKg(x.kg)}×${x.reps}`:x.reps).join(" · ")}</div><p>${esc(c.text)}</p></div><span class="chip warn">${c.n} Einh.</span></div>`)):`<p class="empty">Kein Plateau. Alle Übungen haben sich in den letzten drei Einheiten bewegt.</p>`}
  </section>`;
}

/* ---------------- Eiweiß-Lotse ---------------- */
let lotse=[];
function proteinPicks(gap){
  const seen=new Map(), from=shift(TODAY(),-60);
  sorted().reverse().forEach(d=>{ if(d.date<from) return; (d.meals||[]).forEach(m=>{ const e=seen.get(m.name); if(e) e.n++; else seen.set(m.name,{m,n:1}); }); });
  (settings.favorites||[]).forEach(m=>{ const e=seen.get(m.name); if(e) e.n+=2; else seen.set(m.name,{m,n:3}); });
  const cand=[...seen.values()].filter(({m})=>{ const p=+m.protein||0,k=+m.kcal||0; return k>0&&p>=Math.min(15,gap*.5)&&p/k>=.06&&p<=gap*1.6+10&&!/^(essen|wrap|toast|mittagessen|abendessen|frühstück|snack)$/i.test(m.name.trim()); })
    .map(e=>{ const p=+e.m.protein,k=+e.m.kcal; return {...e,s:Math.min(p,gap)/gap-.4*Math.max(0,p-gap)/gap-k/2500+Math.min(e.n,5)*.03}; }).sort((a,b)=>b.s-a.s);
  const out=[], keys=new Set();
  for(const c of cand){ const key=norm(c.m.name).replace(/[^a-z ]/g," ").split(/\s+/).filter(w=>w.length>3)[0]||c.m.name; if(keys.has(key)) continue; keys.add(key); out.push(c.m); if(out.length===3) break; }
  return out;
}
function lotseSheet(){
  const pt=+settings.proteinTarget||0, gap=pt-totals(getDay(TODAY())).protein; lotse=proteinPicks(gap); if(!lotse.length) return;
  openSheet(`<div class="row between"><h2>Noch ${r(gap)} g Eiweiß</h2><button class="x" data-close aria-label="Schließen">×</button></div>
    <div class="lots">${lotse.map((m,i)=>{ const left=gap-m.protein; return `<button class="lot" data-lotse="${i}"><span class="lot-p num">+${r(m.protein)}</span><span class="lot-t"><b>${esc(m.name)}</b><small>${left<=0?"Damit geschafft":`Danach noch ${r(left)} g`}</small></span>${ICON.plus}</button>`; }).join("")}</div>
    <p class="hint">Deine eigenen Mahlzeiten. Antippen trägt sie ein.</p>`, sh=>sh.addEventListener("click",e=>{ if(e.target.closest("[data-close]")) return closeSheet(); const lo=e.target.closest("[data-lotse]"); if(lo&&!lo.disabled){ lo.disabled=true; cur=TODAY(); const m=lotse[+lo.dataset.lotse]; setTimeout(()=>{ closeSheet(); addMeal(m); },120); } }));
}

/* ---------------- Wiegen + echter Verbrauch ---------------- */
const weighIns=()=>sorted().filter(x=>+x.weight>0).map(x=>({date:x.date,v:+x.weight}));
const dayDiff=(a,b)=>Math.round((new Date(b+"T12:00:00")-new Date(a+"T12:00:00"))/864e5);
function weighDue(){
  const t=TODAY(); if(cur!==t||+days.get(t)?.weight>0||LS.get("jv-wskip")===t) return false;
  const l=weighIns().pop(), wd=new Date(t+"T12:00:00").getDay(); if(l&&dayDiff(l.date,t)<2) return false;
  return wd===1||wd===4||!l||dayDiff(l.date,t)>7;
}
function weighCard(){
  if(!weighDue()) return ""; const l=weighIns().pop();
  return `<section class="card weigh"><div class="row between"><h2>Kurz wiegen</h2><button class="linkbtn" data-act="wq-skip" style="margin:0">Heute nicht</button></div>
    <div class="row"><input class="field num" id="wq-kg" type="number" step="0.1" inputmode="decimal" placeholder="${l?de(l.v):"kg"}" aria-label="Gewicht in kg"><span class="muted">kg</span><button class="btn pri" data-act="wq-save">Speichern</button></div>
    <p class="hint">${l?`Zuletzt ${de(l.v)} kg am ${dLabel(l.date)}`:"Noch kein Eintrag"} · am besten morgens, nüchtern.</p></section>`;
}
function saveWeight(v){ v=+String(v).replace(",","."); if(!(v>=35&&v<=250)){ toast("Bitte ein Gewicht zwischen 35 und 250 kg eingeben"); return false; }
  const d=getDay(TODAY()); d.weight=Math.round(v*10)/10; saveDay(d); toast("Gewicht gespeichert"); return true; }
// Energiebilanz: Verbrauch ≈ Ø gegessene kcal − Gewichtstrend × 7700 kcal/kg (Regressionsgerade über max. 6 Wochen)
function burn(){
  const t=TODAY(), W=weighIns().filter(x=>x.date>=shift(t,-42)), need=4, span=W.length?dayDiff(W[0].date,W[W.length-1].date):0;
  const res={n:W.length,need,span,ok:false}; if(W.length<need||span<14) return res;
  const a=W[0].date,b=W[W.length-1].date, K=[]; for(let ds=a;ds<b;ds=shift(ds,1)){ const k=totals(days.get(ds)||emptyDay(ds)).kcal; if(k>=1200) K.push(k); }
  res.cover=K.length/span; if(res.cover<.7) return res;
  const X=W.map(w=>dayDiff(a,w.date)), mx=X.reduce((s,x)=>s+x,0)/X.length, my=W.reduce((s,w)=>s+w.v,0)/W.length;
  const slope=X.reduce((s,x,i)=>s+(x-mx)*(W[i].v-my),0)/X.reduce((s,x)=>s+(x-mx)**2,0);
  const kcal=K.reduce((s,k)=>s+k,0)/K.length; return {...res,ok:true,kcal,week:slope*7,tdee:Math.round((kcal-slope*7700)/50)*50};
}
function burnCard(){
  const x=burn();
  if(x.ok) return `<section class="card"><div class="row between"><h2>Echter Verbrauch</h2><span class="chip">Schätzung</span></div>
    <div class="stats"><div class="stat"><span class="lbl">Verbrauch</span><b class="num">${x.tdee}</b><span class="d muted">kcal/Tag</span></div><div class="stat"><span class="lbl">Gegessen</span><b class="num">${r(x.kcal)}</b><span class="d muted">Ø kcal</span></div><div class="stat"><span class="lbl">Trend</span><b class="num">${x.week>=0?"+":"−"}${de(Math.abs(x.week),2)}</b><span class="d muted">kg/Woche</span></div></div>
    <p class="hint">Aus ${x.n} Wiegungen in ${x.span} Tagen und deinen Einträgen. Wasserschwankungen und geschätzte Mahlzeiten machen den Wert ungenau, rechne mit ein paar hundert kcal Spielraum.</p></section>`;
  const miss=x.n<x.need?`Noch ${x.need-x.n} ${x.need-x.n===1?"Wiegung":"Wiegungen"} über mindestens zwei Wochen`:x.span<14?`Noch ${14-x.span} Tage zwischen erster und letzter Wiegung`:"Es fehlen zu viele Essenstage im Zeitraum";
  return `<section class="card"><div class="row between"><h2>Echter Verbrauch</h2><span class="hint">${Math.min(x.n,x.need)} von ${x.need}</span></div><div class="prog"><i style="width:${Math.min(1,x.n/x.need)*100}%"></i></div><p class="hint">${miss}, dann schätzt Jarvis aus Gewicht und Essen, wie viele Kalorien du wirklich verbrauchst.</p></section>`;
}

/* ---------------- Ziel-Countdown mit Folgeziel ---------------- */
function goalNow(){ const t=TODAY(), L=[{date:settings.goalDate,label:settings.goalLabel},settings.goalNext||{}].filter(g=>g.date); return L.find(g=>g.date>=t)||null; }

/* ---------------- Wochenbericht (rechnet die App selbst) ---------------- */
const monday=ds=>{ const d=new Date(ds+"T12:00:00"); return shift(ds,-((d.getDay()+6)%7)); };
const hasSets=d=>(d?.training?.sets||[]).some(s=>(s.detail||[]).length);
let weekOff=0;
function weekData(mon){
  const D=[...Array(7)].map((_,i)=>({ds:shift(mon,i),d:days.get(shift(mon,i))})), end=shift(mon,6), pt=+settings.proteinTarget||0;
  const S=D.filter(x=>hasSets(x.d)), sets=S.reduce((a,x)=>a+x.d.training.sets.reduce((b,s)=>b+(s.detail||[]).length,0),0);
  const food=D.filter(x=>x.ds<TODAY()).map(x=>totals(x.d||emptyDay(x.ds))).filter(t=>t.kcal>0), av=k=>food.length?food.reduce((a,t)=>a+t[k],0)/food.length:null;
  const prs=[]; S.forEach(x=>x.d.training.sets.forEach(s=>{ const b=bestSet(s.detail||[]); if(!b) return; const before=history(s.name).filter(h=>h.date<x.ds); if(before.length&&better(b,bestEver(before))){ const o=prs.find(q=>q.name===s.name); if(o) o.b=b; else prs.push({name:s.name,b}); } }));
  const kreN=settings.supplements.find(s=>/kreatin/i.test(s));
  return {mon,end,D,sess:S.length,sets,food:food.length,kcal:av("kcal"),prot:av("protein"),hit:pt?food.filter(t=>t.protein>=pt).length:null,prs,kre:kreN?D.filter(x=>x.d?.supps?.[kreN]).length:null,w:D.filter(x=>+x.d?.weight>0).length};
}
function weekCard(){
  const last=shift(monday(TODAY()),-7), first=sorted().find(d=>hasSets(d)||(d.meals||[]).length); if(!first||first.date>shift(last,6)) return "";
  const maxOff=dayDiff(monday(first.date),last)/7; weekOff=Math.max(0,Math.min(maxOff,weekOff));
  const w=weekData(shift(last,-7*weekOff)), v=weekData(shift(w.mon,-7)), pt=+settings.proteinTarget||0, rep=reports.find(x=>x.id===w.mon);
  const head=w.sess>=4?(w.prs.length?"Starke Woche":"Solide Woche"):w.sess>=2?"Halbe Kraft":w.sess?"Ruhige Woche":"Kein Training";
  const diff=(a,b)=>b==null||a==null?"":a===b?"wie davor":`${a>b?"+":"−"}${Math.abs(a-b)} zur Vorwoche`;
  const goals=[]; if(!weekOff){ plateaus().slice(0,2).forEach(({p,c})=>goals.push(`${p.name}: ${c.text}`));
    if(pt&&w.food&&w.hit<5) goals.push(`An 5 Tagen ${pt} g Eiweiß. Letzte Woche: ${w.hit} von ${w.food} erfassten Tagen.`);
    if(!w.w) goals.push("Zweimal wiegen, sonst bleibt der Verbrauch unbekannt."); }
  return `<section class="card" id="weekcard"><div class="row between wrapf"><h2>Wochenbericht</h2><div class="datenav wknav"><button data-week="1" aria-label="Frühere Woche" ${weekOff>=maxOff?"disabled":""}>‹</button><span class="num">${dLabel(w.mon)}–${dLabel(w.end)}</span><button data-week="-1" aria-label="Spätere Woche" ${weekOff?"":"disabled"}>›</button></div></div>
    <div class="wkhead">${head}</div>
    <div class="wkdays">${w.D.map(({ds,d})=>`<div class="${hasSets(d)?"on":""}"><span>${new Date(ds+"T12:00:00").toLocaleDateString("de-DE",{weekday:"short"}).slice(0,2)}</span><b>${hasSets(d)?esc(d.training.type||"✓"):"–"}</b></div>`).join("")}</div>
    <div class="stats"><div class="stat"><span class="lbl">Einheiten</span><b class="num">${w.sess}</b><span class="d muted">${weekOff>=maxOff?"":diff(w.sess,v.sess)}</span></div>
      <div class="stat"><span class="lbl">Ø Eiweiß</span><b class="num">${w.prot==null?"–":r(w.prot)}</b><span class="d muted">${w.hit==null||!w.food?"":`Ziel ${w.hit}/${w.food} Tage`}</span></div>
      <div class="stat"><span class="lbl">Ø kcal</span><b class="num">${w.kcal==null?"–":r(w.kcal)}</b><span class="d muted">${w.food} ${w.food===1?"Tag":"Tage"} erfasst</span></div></div>
    ${w.prs.length?`<div><div class="lbl">Bestwerte</div><div class="wkprs">${w.prs.map(x=>`<span class="chip pr">★ ${esc(x.name.replace(/ \(.*\)/,""))} ${fmtSet(x.b)}</span>`).join("")}</div></div>`:w.sess?`<p class="hint">Kein neuer Bestwert in dieser Woche.</p>`:""}
    ${goals.length?`<div><div class="lbl">Für diese Woche</div><ol class="wkgoals">${goals.map(g=>`<li>${esc(g)}</li>`).join("")}</ol></div>`:""}
    ${rep?`<details class="vitbox"><summary class="row between"><span class="lbl">Kommentar von Claude</span><span class="chev">▾</span></summary><div class="report" style="margin-top:8px">${esc(rep.data.text||"")}</div></details>`:""}</section>`;
}
function weekTeaser(){ const t=TODAY(), wd=new Date(t+"T12:00:00").getDay(), mon=monday(t); if(cur!==t||(wd!==1&&wd!==2)||LS.get("jv-wkseen")===mon) return ""; const w=weekData(shift(mon,-7)); if(!w.sess&&!w.food) return "";
  return `<button class="card tease" data-act="wk-open"><span><b>Wochenbericht ist da</b><small>${w.sess} ${w.sess===1?"Einheit":"Einheiten"} · ${w.prs.length} ${w.prs.length===1?"Bestwert":"Bestwerte"}${w.prot?` · Ø ${r(w.prot)} g Eiweiß`:""}</small></span><i>›</i></button>`; }

/* ---------------- Jahresrückblick ---------------- */
function yearOf(){ const t=TODAY(); return +t.slice(0,4)-(t.slice(5)<"02-01"?1:0); }
function yearData(y){
  const D=sorted().filter(d=>d.date.startsWith(y+"-")), S=D.filter(hasSets), F=D.filter(d=>(d.meals||[]).length); if(S.length<5) return null;
  let sets=0,reps=0,vol=0,prs=0; const ex=new Map();
  S.forEach(d=>d.training.sets.forEach(s=>{ const b=bestSet(s.detail||[]); if(!b) return; s.detail.forEach(x=>{sets++;reps+=x.reps;vol+=(x.kg||0)*x.reps;});
    const e=ex.get(s.name)||{name:s.name,n:0,first:b,best:null}; e.n++; if(e.best&&better(b,e.best)) prs++; if(!e.best||better(b,e.best)) e.best=b; ex.set(s.name,e); }));
  const E=[...ex.values()], ups=E.filter(e=>e.n>=6&&e.first.kg&&e.best.kg>e.first.kg).map(e=>({...e,pct:(e.best.kg/e.first.kg-1)*100})).sort((a,b)=>b.pct-a.pct).slice(0,3);
  const wd=Array(7).fill(0); S.forEach(d=>wd[(new Date(d.date+"T12:00:00").getDay()+6)%7]++);
  const T=F.map(d=>({ds:d.date,...totals(d)})), prot=T.reduce((a,t)=>a+t.protein,0), topP=T.reduce((a,t)=>!a||t.protein>a.protein?t:a,null), meals=F.reduce((a,d)=>a+d.meals.length,0);
  let run=0,best=0,prev=null; S.forEach(d=>{ run=prev&&dayDiff(prev,d.date)<=2?run+1:1; best=Math.max(best,run); prev=d.date; });
  const wk=Math.max(1,(dayDiff(S[0].date,S[S.length-1].date)+1)/7);
  return {y,from:S[0].date,S:new Set(S.map(d=>d.date)),last:S[S.length-1].date,sess:S.length,per:S.length/wk,sets,reps,vol,prs,ups,loyal:E.sort((a,b)=>b.n-a.n)[0],wd,food:F.length,meals,prot,avgP:F.length?prot/F.length:0,topP,run:best};
}
const YWD=["Montag","Dienstag","Mittwoch","Donnerstag","Freitag","Samstag","Sonntag"];
const nf=n=>Math.round(n).toLocaleString("de-DE");
function yearTeaser(always){ const t=TODAY().slice(5); if(!always&&!(cur===TODAY()&&(t>="12-20"||t<="01-10")&&LS.get("jv-yrseen")!==yearOf())) return ""; const Y=yearData(yearOf()); if(!Y) return "";
  return `<button class="card tease yr" data-act="yr-open"><span><b>Dein ${Y.y}</b><small>${Y.sess} Einheiten, ${Y.prs} Bestwerte. Rückblick ansehen.</small></span><i>›</i></button>`; }
function yearShow(){
  const Y=yearData(yearOf()); if(!Y) return; LS.set("jv-yrseen",Y.y);
  const start=monday(Y.from), n=dayDiff(start,monday(Y.last))/7+1, cells=[...Array(n*7)].map((_,i)=>{ const ds=shift(start,i); return `<i class="${Y.S.has(ds)?"on":""}" style="--k:${i}"></i>`; }).join("");
  const mw=Math.max(...Y.wd), favs=YWD.filter((_,i)=>Y.wd[i]===mw), fav=favs.length===1?favs[0]:favs.map(x=>x.slice(0,2)).join(" · "), cars=Y.vol/1300, g=goalNow();
  const P=[
    `<span class="lbl">Seit ${dLabel(Y.from)}</span><h2 class="yh">Dein ${Y.y}</h2><p>Was du gehoben, gegessen und verbessert hast. Nach links wischen.</p>`,
    `<span class="lbl">Trainiert</span><div class="ybig num">${Y.sess}</div><p>Einheiten, im Schnitt ${de(Y.per)} pro Woche. Längste Serie ohne mehr als einen Tag Pause: ${Y.run} Einheiten.</p><div class="ygrid" style="grid-template-columns:repeat(${n},1fr)">${cells}</div>`,
    `<span class="lbl">Bewegt</span><div class="ybig num">${de(Y.vol/1000,0)} t</div><p>${nf(Y.vol)} kg in ${nf(Y.sets)} Sätzen und ${nf(Y.reps)} Wiederholungen. Das entspricht etwa ${nf(cars)} Kleinwagen zu je 1,3 Tonnen.</p>`,
    ...(Y.ups.length?[`<span class="lbl">Stärker geworden</span><div class="yups">${Y.ups.map((e,i)=>`<div style="--k:${i}"><b>${esc(e.name.replace(/ \(.*\)/,""))}</b><span class="num">${fmtKg(e.first.kg)} → <em>${fmtKg(e.best.kg)} kg</em></span><small>+${r(e.pct)} % Gewicht</small></div>`).join("")}</div><p>Dazu ${Y.prs} Bestwerte insgesamt.</p>`]:[]),
    `<span class="lbl">${favs.length===1?"Dein Tag":"Deine Tage"}</span><div class="ybig txt">${fav}</div><div class="ybars">${Y.wd.map((v,i)=>`<div class="${v===mw?"on":""}"><i style="height:${mw?Math.max(4,v/mw*100):4}%;--k:${i}"></i><span>${YWD[i].slice(0,2)}</span></div>`).join("")}</div><p>${favs.length===1?"":"Je "}${mw} Einheiten. Treueste Übung: ${esc(Y.loyal.name)}, ${Y.loyal.n}-mal.</p>`,
    ...(Y.food>=5?[`<span class="lbl">Gegessen</span><div class="ybig num">${de(Y.prot/1000)} kg</div><p>reines Eiweiß aus ${nf(Y.meals)} Mahlzeiten an ${Y.food} erfassten Tagen, im Schnitt ${r(Y.avgP)} g. Spitzentag war der ${dLabel(Y.topP.ds)} mit ${r(Y.topP.protein)} g.</p>`]:[]),
    `<span class="lbl">Weiter geht’s</span><h2 class="yh">${Y.y+1}</h2><p>${g?`Nächstes Ziel: ${esc(g.label||dLabel(g.date))} am ${dLabel(g.date)}, in ${dayDiff(TODAY(),g.date)} Tagen.`:"Setz dir in den Einstellungen ein neues Ziel."}</p><button class="btn pri" id="yr-share">Als Bild teilen</button>`];
  const o=document.createElement("div"); o.className="yrv"; o.setAttribute("role","dialog"); o.setAttribute("aria-modal","true"); o.setAttribute("aria-label","Jahresrückblick "+Y.y);
  o.innerHTML=`<div class="ysegs">${P.map(()=>"<i></i>").join("")}</div><button class="yx" aria-label="Schließen">×</button><div class="ytrack" tabindex="0">${P.map(h=>`<section class="yp"><div class="yin">${h}</div></section>`).join("")}</div>`;
  document.body.appendChild(o); document.documentElement.style.overflow="hidden";
  const tr=o.querySelector(".ytrack"), segs=[...o.querySelectorAll(".ysegs i")], pg=[...o.querySelectorAll(".yp")]; let at=-1, blob=null;
  const paint=()=>{ const k=Math.max(0,Math.min(P.length-1,Math.round(tr.scrollLeft/tr.clientWidth))); if(k===at) return; at=k; segs.forEach((s,i)=>s.classList.toggle("on",i<=k)); pg[k].classList.add("seen"); o.classList.toggle("onyel",k===0||k===P.length-1); if(k>=P.length-2&&!blob) yearImage(Y).then(b=>blob=b); };
  const close=()=>{ o.remove(); document.documentElement.style.overflow=""; removeEventListener("keydown",key); render(); };
  const go=d=>tr.scrollTo({left:Math.max(0,Math.min(P.length-1,at+d))*tr.clientWidth,behavior:matchMedia("(prefers-reduced-motion: reduce)").matches?"auto":"smooth"});
  const key=e=>{ if(e.key==="Escape") close(); if(e.key==="ArrowRight"){e.preventDefault();go(1);} if(e.key==="ArrowLeft"){e.preventDefault();go(-1);} };
  addEventListener("keydown",key); tr.addEventListener("scroll",paint,{passive:true}); o.querySelector(".yx").onclick=close;
  tr.addEventListener("click",e=>{ if(e.target.closest("button")) return; go(e.clientX<innerWidth*.3?-1:1); });
  o.querySelector("#yr-share").onclick=async()=>{ if(!blob) blob=await yearImage(Y); if(!blob){ toast("Bild konnte nicht erstellt werden"); return; } const f=new File([blob],`Jarvis ${Y.y}.png`,{type:"image/png"});
    if(navigator.canShare?.({files:[f]})){ try{ await navigator.share({files:[f]}); }catch(e){} return; }
    const a=document.createElement("a"); a.href=URL.createObjectURL(blob); a.download=f.name; a.click(); setTimeout(()=>URL.revokeObjectURL(a.href),4000); };
  paint();
}
async function yearImage(Y){
  try{ await Promise.all(["900 200px 'Big Shoulders Display'","600 40px Barlow"].map(f=>document.fonts.load(f))); }catch(e){}
  const W=1080,H=1920,c=document.createElement("canvas"); c.width=W; c.height=H; const x=c.getContext("2d");
  const g=x.createLinearGradient(0,0,0,H); g.addColorStop(0,"#16181C"); g.addColorStop(1,"#040405"); x.fillStyle=g; x.fillRect(0,0,W,H);
  const T=(s,px,py,size,col,w=900,f="'Big Shoulders Display','Arial Narrow',sans-serif")=>{ x.font=`${w} ${size}px ${f}`; while(x.measureText(s).width>W-160-(px-80)&&size>24){ size-=4; x.font=`${w} ${size}px ${f}`; } x.fillStyle=col; x.fillText(s,px,py); };
  const B="Barlow,system-ui,sans-serif";
  T("JARVIS",80,170,52,"#F2C230"); T("MEIN "+Y.y,80,400,230,"#ECEEF0"); x.fillStyle="#F2C230"; x.fillRect(80,450,150,10);
  const L=[[nf(Y.sess),"Einheiten"],[de(Y.vol/1000,0)+" t","bewegtes Gewicht"],[nf(Y.prs),"Bestwerte"]]; L.forEach(([a,b],i)=>{ const y=680+i*270; T(a,80,y,210,"#F2C230"); T(b,80,y+60,48,"#AAB1B8",600,B); });
  if(Y.ups[0]){ T("Stärkste Steigerung",80,1540,40,"#8A929A",600,B); T(`${Y.ups[0].name.replace(/ \(.*\)/,"")}: ${fmtKg(Y.ups[0].first.kg)} → ${fmtKg(Y.ups[0].best.kg)} kg`,80,1620,76,"#ECEEF0"); }
  T(`Erfasst seit ${dLabel(Y.from)}${Y.y}`,80,1800,36,"#8A929A",500,B);
  return new Promise(res=>c.toBlob(res,"image/png"));
}

function streakCard(){ const st=streaks(); return `<section class="card"><div class="streaks">
    ${st.goal?`<div class="sk big"><b class="num">${st.left}</b><span>${st.left===1?"Tag":"Tage"} bis ${esc(st.goal.label||dLabel(st.goal.date))}</span></div>`:`<button class="sk big" data-act="goal-set" style="text-align:left"><b>+</b><span>Neues Ziel setzen</span></button>`}
    <div class="sk"><b class="num">${st.train}</b><span>Einheiten in Folge</span></div>${st.pt?`<div class="sk"><b class="num">${st.prot}</b><span>Tage Eiweißziel</span></div>`:""}</div></section>`; }

/* ---------------- Mitteilungen: fehlende Anmeldung erkennen ---------------- */
let pushNeed=false;
const canPush=()=>"serviceWorker" in navigator&&"PushManager" in window&&"Notification" in window;
async function checkPush(){
  if(!canPush()||Notification.permission==="denied") return;
  if(Notification.permission==="granted"){ try{ const reg=await navigator.serviceWorker.ready; let s=await reg.pushManager.getSubscription();
      if(!s) s=await reg.pushManager.subscribe({userVisibleOnly:true,applicationServerKey:b64ToU8(window.COACH_CONFIG.vapidPublic)});
      const j=s.toJSON(), {error}=await sb.from("push_subscriptions").upsert({endpoint:j.endpoint,sub:j}); if(!error){ pushNeed=false; return; } }catch(e){} }
  pushNeed=true; if(!$("sheethost").innerHTML) render();
}
function pushCard(){ const sk=LS.get("jv-pushskip"), R=settings.reminders||{}; if(!pushNeed||cur!==TODAY()||(sk&&sk>TODAY())||!(R.kreatin?.on||R.training?.on)) return "";
  return `<section class="card"><div class="row between"><h2>Erinnerungen sind stumm</h2><button class="linkbtn" data-act="push-skip" style="margin:0">Später</button></div><p class="hint" id="pushmsg">Auf diesem Gerät kommen keine Mitteilungen an. Einmal erlauben, dann meldet sich Jarvis zu Kreatin und Training.</p><button class="btn pri block" data-act="push-on">Mitteilungen erlauben</button></section>`; }
function onNotif(tag){
  if(tag==="kreatin"){ const k=settings.supplements.find(s=>/kreatin/i.test(s)); if(!k) return; const d=getDay(TODAY()); cur=TODAY(); tab="heute"; if(!d.supps[k]){ d.supps[k]=true; saveDay(d); toast("Kreatin abgehakt"); } else render(); }
  if(tag==="training"){ tab="training"; render(); window.scrollTo(0,0); }
}

/* ---------------- charts ---------------- */
function lineChart(pts,{W=360,H=190,label="",avg=null}={}){
  if(!pts.length) return "";
  const pad={l:36,r:20,t:label?26:12,b:22}, vs=pts.map(p=>p.v).concat(avg?avg.map(p=>p.v):[]);
  let lo=Math.min(...vs), hi=Math.max(...vs); const span=(hi-lo)||Math.max(1,hi*0.05); lo-=span*0.15; hi+=span*0.15;
  const x=i=>pad.l+(pts.length===1?0.5:i/(pts.length-1))*(W-pad.l-pad.r), y=v=>pad.t+(H-pad.t-pad.b)*(1-(v-lo)/(hi-lo));
  let s=`<svg viewBox="0 0 ${W} ${H}" width="100%" role="img" aria-label="${esc(label)}">`;
  if(label) s+=`<text x="${pad.l}" y="15" style="fill:var(--fg2);font-weight:500">${esc(label.length>44?label.slice(0,43)+"…":label)}</text>`;
  [lo+(hi-lo)*0.15,(lo+hi)/2,hi-(hi-lo)*0.15].forEach(v=>{ s+=`<line x1="${pad.l}" x2="${W-pad.r}" y1="${y(v)}" y2="${y(v)}" stroke="var(--line)"/><text x="${pad.l-6}" y="${y(v)+4}" text-anchor="end">${de(v)}</text>`; });
  const line=pts.map((p,i)=>`${x(i)},${y(p.v)}`).join(" ");
  s+=`<defs><linearGradient id="gfill" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stop-color="var(--accent)" stop-opacity=".28"/><stop offset="1" stop-color="var(--accent)" stop-opacity="0"/></linearGradient></defs>`;
  if(pts.length>1) s+=`<polygon points="${x(0)},${H-pad.b} ${line} ${x(pts.length-1)},${H-pad.b}" fill="url(#gfill)"/><polyline points="${line}" fill="none" stroke="var(--accent)" stroke-width="2.4" stroke-linejoin="round"/>`;
  if(avg && avg.length>1){ const al=avg.map((p,i)=>`${x(i)},${y(p.v)}`).join(" "); s+=`<polyline points="${al}" fill="none" stroke="var(--pr)" stroke-width="2" stroke-dasharray="5 4"/>`; }
  const every=Math.ceil(pts.length/7);
  pts.forEach((p,i)=>{ s+=`<circle cx="${x(i)}" cy="${y(p.v)}" r="${i===pts.length-1?5:2.8}" fill="var(--accent)"/>`; if((i%every===0&&pts.length-1-i>=every*0.8)||i===pts.length-1) s+=`<text x="${x(i)}" y="${H-6}" text-anchor="middle">${dLabel(p.date)}</text>`; });
  const lv=pts[pts.length-1].v; s+=`<text x="${x(pts.length-1)}" y="${y(lv)-10}" text-anchor="end" style="fill:var(--fg);font-weight:600">${de(lv)}</text>`;
  return s+"</svg>";
}
function barChart(list,{W=360,H=160}={}){
  const pad={l:30,r:4,t:16,b:22}, max=Math.max(1000,...list.map(x=>x.v))*1.15, bw=(W-pad.l-pad.r)/list.length;
  const y=v=>pad.t+(H-pad.t-pad.b)*(1-v/max);
  let s=`<svg viewBox="0 0 ${W} ${H}" width="100%" role="img" aria-label="Kalorien der letzten 7 Tage">`;
  (()=>{const stp=max>6000?2000:1000; return [...Array(Math.floor(max/stp))].map((_,i)=>(i+1)*stp).filter(v=>v<max);})().forEach(v=>{ s+=`<line x1="${pad.l}" x2="${W-pad.r}" y1="${y(v)}" y2="${y(v)}" stroke="var(--line)"/><text x="${pad.l-5}" y="${y(v)+4}" text-anchor="end">${v/1000}k</text>`; });
  list.forEach((d,i)=>{ const bx=pad.l+i*bw+bw*.2,w=bw*.6,h=Math.max(0,H-pad.b-y(d.v));
    s+=`<rect x="${bx}" y="${H-pad.b-h}" width="${w}" height="${h}" rx="5" fill="${d.hl?"var(--accent)":"var(--line2)"}"/><text x="${bx+w/2}" y="${H-7}" text-anchor="middle">${esc(d.l)}</text>`;
    if(d.v) s+=`<text x="${bx+w/2}" y="${H-pad.b-h-5}" text-anchor="middle">${r(d.v)}</text>`; });
  return s+"</svg>";
}

/* ---------------- skyline (eigene, generische Nachtstadt) ---------------- */
const SKYLINE=(()=>{ let seed=7; const rnd=()=>{ seed=(seed*9301+49297)%233280; return seed/233280; };
  const W=400,H=130; let x=0, shapes="", wins="";
  while(x<W){ const w=14+rnd()*26, h=35+rnd()*80, y=H-h;
    shapes+=`M${x},${H}V${y}H${x+w}V${H}Z`;
    if(rnd()>.55){ const cx=x+w/2, sh=10+rnd()*26; shapes+=`M${x+w*.25},${y}L${cx},${y-sh}L${x+w*.75},${y}Z`; }
    for(let wy=y+6; wy<H-6; wy+=9) for(let wx=x+4; wx<x+w-4; wx+=6) if(rnd()>.9) wins+=`<rect x="${wx.toFixed(1)}" y="${wy.toFixed(1)}" width="2" height="3" fill="#F2C230" opacity="${(0.35+rnd()*.5).toFixed(2)}"/>`;
    x+=w+1+rnd()*3; }
  return `<svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="xMidYMax slice" aria-hidden="true"><defs><linearGradient id="skyf" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stop-color="#323B47"/><stop offset="1" stop-color="#14181D"/></linearGradient></defs><path d="${shapes}" fill="url(#skyf)"/>${wins}</svg>`; })();

/* ---------------- render ---------------- */
/* ändert nur, was sich geändert hat – so läuft die Knopf-Bewegung zu Ende und Eingaben bleiben stehen */
function morph(a,b){
  if(a.nodeType===3||a.nodeType===8){ if(a.data!==b.data) a.data=b.data; return; }
  const inp=a.tagName==="INPUT"&&a.type!=="file", av=inp?a.getAttribute("value"):null;
  for(const t of [...a.attributes]) if(!b.hasAttribute(t.name)&&!(a.tagName==="DETAILS"&&t.name==="open")) a.removeAttribute(t.name);
  for(const t of b.attributes){ let v=t.value; if(t.name==="class"&&a.classList.contains("dn")) v+=" dn"; if(a.getAttribute(t.name)!==v) a.setAttribute(t.name,v); }
  if(inp){ const bv=b.getAttribute("value"); if(av!==bv||b.hasAttribute("readonly")) a.value=bv||""; return; }
  const A=[...a.childNodes], B=[...b.childNodes];
  B.forEach((n,i)=>{ const o=A[i]; if(!o) a.append(n); else if(o.nodeName!==n.nodeName||(o.id||"")!==(n.id||"")||(o.dataset?.ex||"")!==(n.dataset?.ex||"")) o.replaceWith(n); else morph(o,n); });
  A.slice(B.length).forEach(n=>n.remove());
}
/* Tagesverbrauch: Grundumsatz (Mifflin-St. Jeor) × 1,2 für Alltag und Verdauung + Schritte + Krafttraining */
function dayBurn(d){
  const b=settings.body||{}, w=sorted().filter(x=>x.weight&&x.date<=d.date).pop()?.weight||sorted().find(x=>x.weight)?.weight;
  if(!b.height||!b.birth||!w) return null;
  const age=Math.floor((new Date(d.date)-new Date(b.birth))/31557600000), base=(10*w+6.25*b.height-5*age+5)*1.2;
  const sets=(d.training?.sets||[]).reduce((a,s)=>a+(s.detail||[]).length,0), rec=+d.training?.minutes||0, min=sets?Math.min(rec||sets*5,sets*6):0; // vergessener Timer zählt nicht endlos
  const walk=d.steps?d.steps*b.height/100*.415/1000*w*.5:0, lift=min/60*2.5*w;
  return {base:r(base),walk:r(walk),lift:r(lift),min:r(min),sum:Math.round((base+walk+lift)/10)*10,w};
}
function burnRow(d){
  const b=dayBurn(d); if(!b) return ""; const eat=r(totals(d).kcal), df=eat-b.sum;
  return `<button class="burnrow" data-act="burn"><span><small>${d.date===TODAY()?"Verbrauch heute, voraussichtlich":"Verbrauch"}</small><b>ca. ${b.sum.toLocaleString("de-DE")} kcal</b><small>${d.steps?`${d.steps.toLocaleString("de-DE")} Schritte`:"Schritte fehlen noch"}${b.lift?", Training":""}</small></span><i>${d.date===TODAY()?(df<0?`${(-df).toLocaleString("de-DE")} offen`:`${df.toLocaleString("de-DE")} drüber`):`${df>0?"+":df<0?"−":""}${Math.abs(df).toLocaleString("de-DE")}`} ›</i></button>`;
}
function burnSheet(){
  const d=getDay(cur), b=dayBurn(d); if(!b) return;
  openSheet(`<div class="row between"><h2>Tagesverbrauch</h2><button class="x" data-close aria-label="Schließen">×</button></div>
    <div class="list">${[["Grundumsatz und Alltag",b.base],["Schritte",b.walk],[`Training${b.min?` (${b.min} min)`:""}`,b.lift]].map(x=>`<div class="it"><span>${x[0]}</span><b class="num">${x[1].toLocaleString("de-DE")}</b></div>`).join("")}<div class="it"><b>Zusammen</b><b class="num">ca. ${b.sum.toLocaleString("de-DE")} kcal</b></div></div>
    <label class="lbl" for="st-in">Schritte an diesem Tag</label><div class="row"><input class="field" id="st-in" type="number" inputmode="numeric" min="0" max="100000" value="${d.steps||""}" placeholder="z. B. 8000"><button class="btn pri" id="st-ok">Speichern</button></div>
    <p class="hint">Schätzung mit ${de(b.w)} kg. Ein Fehler von 10 bis 15 % ist normal.</p>`, sh=>{
    sh.addEventListener("click",e=>{ if(e.target.closest("[data-close]")) return closeSheet(); if(e.target.closest("#st-ok")){ const v=Math.round(+$("st-in").value); if(!(v>=0&&v<=100000)) return toast("Bitte eine Zahl bis 100.000"); d.steps=v||null; saveDay(d); closeSheet(); toast("Gespeichert"); } }); });
}
/* v42: Szenen aus Leons eigenen Bildern */
const UNAME={U1:"Upper 1",U2:"Upper 2",Pause:"Pause"};
const gname=n=>esc(n.replace("Inclune","Incline Curl"));
function sceneCard(due){
  const pl=settings.plan?.[due.unit]||[], ns=pl.reduce((a,p)=>a+p.sets,0), url=settings.playlistUrl||settings.soundcloudUrl;
  return `<section class="scene"><div><b>${UNAME[due.unit]||esc(due.unit)}</b><p>${due.unit==="Pause"?"Morgen geht es weiter":pl.length?`${pl.length} Übungen, ${ns} Sätze`:"Noch kein Plan angelegt"}</p></div>
    ${url?`<a class="btn" href="${esc(url)}" ${settings.playlistUrl&&settings.soundcloudUrl?'data-act="music"':""} target="_blank" rel="noopener" aria-label="Gym-Playlist öffnen">${ICON.music}</a>`:""}${due.unit!=="Pause"?`<button class="btn go" data-go="training">Starten</button>`:""}</section>`;
}
let lastTab=null;
function render(){
  const dt=new Date(cur+"T12:00:00");
  $("dtitle").textContent = {heute:cur===TODAY()?"Heute":dt.toLocaleDateString("de-DE",{day:"numeric",month:"numeric"}),training:"Training",fortschritt:"Fortschritt",koerper:"Körper",notizen:"Notizen"}[tab];
  $("wday").textContent = cur===TODAY()?dt.toLocaleDateString("de-DE",{weekday:"long"}):dt.toLocaleDateString("de-DE",{weekday:"long"});
  $("datenav").hidden = !(tab==="heute"||tab==="koerper");
  document.documentElement.dataset.tab=tab; document.documentElement.toggleAttribute("data-now",cur===TODAY());
  document.querySelectorAll("nav.tabs button").forEach(b=>b.setAttribute("aria-selected",b.dataset.tab===tab));
  const v=$("view"); const y=window.scrollY; const ae=document.activeElement?.id;
  const html=({heute:viewHeute,training:viewTraining,fortschritt:viewFortschritt,koerper:viewKoerper,notizen:viewNotizen})[tab]();
  if(lastTab===tab){ const t=v.cloneNode(false); t.innerHTML=html; morph(v,t); } else { v.innerHTML=html; lastTab=tab; }
  if(ae && $(ae) && $(ae).tagName==="INPUT" && document.activeElement!==$(ae)) $(ae).focus();
  window.scrollTo(0,y);
  if(tab==="koerper") loadPhotos();
}

let vitAll=(()=>{ try{ return localStorage.getItem("jv-vitall")==="1"; }catch(e){ return false; } })();
document.addEventListener("click",e=>{ if(e.target.closest('[data-act="vitall"]')){ vitAll=!vitAll; try{ localStorage.setItem("jv-vitall",vitAll?"1":"0"); }catch(_){} render(); } },true);
let vitOpen=(()=>{ try{ return localStorage.getItem("jv-vitopen")==="1"; }catch(e){ return false; } })();
document.addEventListener("toggle",e=>{ if(e.target.classList?.contains("vitbox")){ vitOpen=e.target.open; try{ localStorage.setItem("jv-vitopen",vitOpen?"1":"0"); }catch(_){} } },true);
function vitCard(d){
  const t=vitTotals(d), all=d.meals.length, known=d.meals.filter(m=>hasVit(mealVit(m))).length;
  const fmt=x=>x===0?"0":de(x,x<1?2:x<10?1:0);
  const focus=settings.vitFocus?.length?settings.vitFocus:VIT_FOCUS, list=vitAll?VITS:VITS.filter(([k])=>focus.includes(k));
  const row=([k,l,u])=>{ const tg=vitTarget(k), v=t[k]||0, has=t[k]!=null, p=tg?Math.min(1,v/tg):0, pc=tg?Math.round(v/tg*100):0;
    return `<div class="vit"><div class="row between"><span>${l.replace("Vitamin ","Vit. ")}</span><span class="num">${has?`<b>${fmt(v)}</b>`:"–"}${tg?` / ${de(tg)} ${u}`:` ${u}`}</span></div>
      ${tg?`<div class="prog vitbar${pc>=100?" full":""}"><i style="width:${p*100}%"></i></div>`:""}</div>`; };
  const gv=list.filter(x=>x[4]!=="min"), gm=list.filter(x=>x[4]==="min");
  const rows=(gv.length?`<div class="vitgh">Vitamine</div>${gv.map(row).join("")}`:"")+(gm.length?`<div class="vitgh">Mineralstoffe</div>${gm.map(row).join("")}`:"");
  const reached=list.filter(([k])=>vitTarget(k)&&(t[k]||0)>=vitTarget(k)).length, withT=list.filter(([k])=>vitTarget(k)).length;
  return `<section class="card"><details class="vitbox"${vitOpen?" open":""}><summary class="row between"><h2>Mikronährstoffe</h2><span class="hint">${known?`${reached} von ${withT} Zielen erreicht`:"noch keine Angaben"} <span class="chev">▾</span></span></summary>
    <div class="vitgrid">${rows}</div>
    <button class="btn ghost sm" data-act="vitall" style="margin:2px 0 6px">${vitAll?"Nur die wichtigsten zeigen":`Alle ${VITS.length} anzeigen`}</button>
    ${hasVit(suppVit(d))?`<p class="hint">Inklusive abgehakter Supplements: ${(settings.supplements||[]).filter(sn=>d.supps?.[sn]&&hasVit(settings.suppNut?.[sn])).map(esc).join(", ")}.</p>`:""}
    ${all&&known<all?`<p class="hint">Bei ${all-known} von ${all} Mahlzeiten fehlen Angaben – die Werte oben sind deshalb zu niedrig.</p>`:""}
    <p class="hint">Ziele: DGE/ÖGE-Referenzwerte für Männer, in den Einstellungen änderbar. Vitamin D bildet der Körper zusätzlich über Sonnenlicht.</p></details></section>`;
}
function viewHeute(){
  const d=getDay(cur), t=totals(d), due=nextDue(), pt=+settings.proteinTarget||0;
  const pct=pt?Math.min(1,t.protein/pt):0, C=2*Math.PI*50;
  const ek={c:t.carbs*4,p:t.protein*4,f:t.fat*9}, es=ek.c+ek.p+ek.f||1;
  const wk=[...Array(7)].map((_,i)=>{const ds=shift(TODAY(),i-6);return{ds,l:new Date(ds+"T12:00:00").toLocaleDateString("de-DE",{weekday:"short"}).slice(0,2),v:totals(days.get(ds)||emptyDay(ds)).kcal,hl:ds===cur};});
  return `
  ${cur===TODAY()?sceneCard(due):""}
  <section class="card">
    <div class="nutri">
      <div class="ring">${pt?`<svg viewBox="0 0 120 120"><circle cx="60" cy="60" r="50" fill="none" stroke="var(--line)" stroke-width="11"/><circle cx="60" cy="60" r="50" fill="none" stroke="var(--accent)" stroke-width="11" stroke-linecap="round" stroke-dasharray="${C}" stroke-dashoffset="${C*(1-pct)}" class="ringv"/></svg>`:""}
        <div class="in"><b class="num">${r(t.protein)}</b><span>${pt?`von ${pt} g`:"g"}</span></div></div>
      <div class="nside"><div><span class="lbl">Eiweiß</span><b>${pt?(r(t.protein)>=pt?"Geschafft":`Noch ${pt-r(t.protein)} g`):`${r(t.protein)} g`}</b></div>
        <div><span class="lbl">Kalorien</span><b>${r(t.kcal).toLocaleString("de-DE")}</b></div></div>
    </div>
    ${burnRow(d)}
    ${cur===TODAY()&&pt&&pt-t.protein>5&&proteinPicks(pt-t.protein).length?`<button class="btn block" data-act="lotse">Was schließt die Lücke?</button>`:""}
    <details class="vitbox more"><summary class="row between"><span>Details</span><span class="chev">▾</span></summary>
      <div class="macros3" style="margin:14px 0"><div><span class="lbl">Kohlenhydrate</span><b>${r(t.carbs)} g</b></div><div><span class="lbl">Fett</span><b>${r(t.fat)} g</b></div><div><span class="lbl">Ballaststoffe</span><b>${de(t.fiber,0)}${+settings.fiberTarget?` / ${+settings.fiberTarget}`:""} g</b></div></div>
      ${barChart(wk)}</details>
  </section>
  <section class="card">
    <div class="row between"><h2>Essen</h2><div class="row" style="gap:6px"><button class="btn sm" data-act="addfood">${ICON.plus}</button>${settings.aiPhoto?`<button class="btn pri sm" data-act="photofood">${ICON.camera}Foto</button>`:`<a class="btn pri sm" href="https://claude.ai/artifact/VZ8JNe1oJvXiYRyhixfAWD" target="_blank" rel="noopener">${ICON.camera}Foto</a>`}</div></div>
    <div>${d.meals.length?d.meals.map((m,i)=>`<div class="meal"><div class="nm" data-edit-meal="${i}" role="button" tabindex="0" aria-label="Mahlzeit bearbeiten"><div>${esc(m.name)}</div><div class="mm">${r(m.protein)} g Eiweiß</div></div>
      <span class="kc">${r(m.kcal)}</span><button class="x" data-fav="${i}" aria-label="Als Favorit speichern" title="Favorit" style="color:${(settings.favorites||[]).some(f=>f.name===m.name)?"var(--pr)":"var(--muted)"}">★</button><button class="x" data-del-meal="${i}" aria-label="Löschen">×</button></div>`).join("")
      :`<p class="empty">Noch nichts eingetragen. Schreib Claude, was du gegessen hast, oder scanne einen Barcode.</p>`}</div>
  </section>

  ${weighCard()||pushCard()||weekTeaser()||yearTeaser()}
  <section class="card" style="padding:12px 14px">
    <div class="row between wrapf"><h2>Supplements</h2><div class="pills">${settings.supplements.map(s=>`<button class="pill ${d.supps[s]?"on":""}" data-supp="${esc(s)}"><span class="ckd">${d.supps[s]?ICON.check:""}</span>${esc(s)}</button>`).join("")||'<span class="hint">Keine angelegt (Einstellungen)</span>'}</div></div>
  </section>
  ${vitCard(d)}`;
}

function viewTraining(){
  const due=nextDue();
  if(!unitManual) unit = due.unit==="Pause" ? (due.last?.training?.type==="U1"?"U2":"U1") : due.unit;
  const today=getDay(TODAY()), plan=settings.plan?.[unit]||[], names=new Set(plan.map(p=>p.name));
  const extra=today.training.sets.filter(s=>!names.has(s.name)).map(s=>({name:s.name,sets:Math.max(2,(s.detail||[]).length),reps:[6,10],free:true}));
  const items=[...plan,...extra];
  const doneSets=today.training.sets.reduce((a,s)=>a+(s.detail||[]).length,0), planSets=items.reduce((a,p)=>a+p.sets,0);
  return `
  ${(()=>{ const isDone=p=>(today.training.sets.find(s=>s.name===p.name)?.detail||[]).length>=p.sets, act=items.find(p=>p.name===openEx)||items.find(p=>!isDone(p))||items[items.length-1];
    const st=sessionState(), hasSets=today.training.sets.some(x=>(x.detail||[]).length);
    const ai=items.indexOf(act), pv=items[ai-1], nx=items[ai+1];
    return `<section class="emb ${st?(st.paused?"live paused":"live"):""}"><div class="emt"><b class="sess-time num">${st?fmtDur(elapsed(st)):"0:00"}</b>
      ${st?`<div class="row"><button class="btn" data-act="sess-pause">${st.paused?"Weiter":"Pause"}</button><button class="btn" data-act="sess-end" id="sess-end">Beenden</button></div>`:`<button class="btn pri" data-act="sess-start">Training starten</button>`}</div></section>
    <section class="ubar"><div class="row between"><div class="unitsw" role="group" aria-label="Einheit">${["U1","U2"].map(u=>`<button data-unit="${u}" aria-pressed="${u===unit}">${UNAME[u]}</button>`).join("")}</div><span>${doneSets} von ${planSets} Sätzen</span></div>
      <div class="exseg">${items.map((p,i)=>`<button data-exgo="${esc(p.name)}" class="${isDone(p)?"d":""}" aria-current="${i===ai}" aria-label="Übung ${i+1}: ${gname(p.name)}"></button>`).join("")}</div>${due.unit==="Pause"&&!due.today?`<p class="hint">Heute ist eigentlich Pause.</p>`:""}${hasSets&&!st?`<button class="linkbtn" data-act="reset-day" id="reset-day">Training zurücksetzen</button>`:""}</section>
    ${act?`${exCard(act,ai,today)}
    <div class="exnav"><button class="btn" ${pv?`data-exgo="${esc(pv.name)}"`:"disabled"}>‹ Zurück</button><span>${ai+1} von ${items.length}</span>${nx?`<button class="btn ${isDone(act)?"pri":""}" data-exgo="${esc(nx.name)}">Weiter ›</button>`:st?`<button class="btn ${isDone(act)?"pri":""}" data-act="sess-end">Beenden</button>`:`<button class="btn" disabled>Weiter ›</button>`}</div>`:""}`; })()}
  <section class="card">
    <h3>Übung hinzufügen</h3>
    <form class="row" data-form="free"><input class="field" id="free-name" placeholder="Name der Übung" required><button class="btn" type="submit">${ICON.plus}</button></form>
  </section>`;
}
let openEx=null;
function exCard(p,idx,today){
  const h=history(p.name).filter(x=>x.date<TODAY()), last=h[h.length-1], pl=p.free?null:plateau(p,h), sg=pl||suggestion(p,last);
  const logged=today.training.sets.find(s=>s.name===p.name)?.detail||[];
  const n=Math.max(p.sets+(extraRows[p.name]||0),logged.length);
  const allBest=bestEver(h);
  let rows="";
  for(let i=0;i<n;i++){
    const L=logged[i], prev=last?.detail?.[i];
    const kgVal = L ? (L.kg??"") : (logged[i-1]?.kg ?? sg.kg ?? prev?.kg ?? "");
    rows+=`<div class="i">${i+1}</div><div class="prev">${prev?`${fmtKg(prev.kg)}×${prev.reps}`:"–"}</div>
      <input id="kg-${idx}-${i}" type="number" step="0.1" inputmode="decimal" value="${kgVal}" placeholder="KG" ${L?"readonly":""} class="${L?"done-row":""}">
      <input id="rp-${idx}-${i}" type="number" inputmode="numeric" value="${L?L.reps:""}" placeholder="${i===0?sg.reps:(prev?.reps||sg.reps)}" ${L?"readonly":""}>
      <button class="ok ${L?"on":""}" data-set="${idx}-${i}" aria-label="${L?"Satz entfernen":"Satz speichern"}">${ICON.check}</button>`;
    if(L){
      let cls="eq", txt="gleich wie letztes Mal";
      const isPR = !!allBest && better(L,allBest);
      if(isPR){ cls="pr"; txt="★ Neuer Bestwert"; }
      else if(prev){ const dk=(L.kg||0)-(prev.kg||0), dr=L.reps-prev.reps;
        if(dk>0||(dk===0&&dr>0)){cls="up"; txt=dk>0?`+${de(dk)} kg`:`+${dr} Wdh`;} else if(dk<0||dr<0){cls="down"; txt=dk<0?`${de(dk)} kg`:`${dr} Wdh`;} }
      else { cls="eq"; txt=""; }
      if(txt) rows+=`<div></div><div class="delta ${cls}">${txt}${(cls==="up"||cls==="down")&&prev?" vs. letztes Mal":""}</div>`;
    }
  }
  return `<article class="card ex ${logged.length>=p.sets?"done":""}" data-ex="${esc(p.name)}" data-idx="${idx}">
    <div class="head"><div><div class="name">${gname(p.name)}</div><div class="target">${esc(sg.text)}</div></div>
      <div class="row" style="gap:4px;flex-direction:column;align-items:flex-end">${pl?`<span class="chip warn">Plateau · ${pl.n}</span>`:""}${sg.up?'<span class="chip good">steigern</span>':""}${p.isNew?'<span class="chip acc">neu</span>':""}<span class="chip">${p.sets} × ${p.reps[0]}–${p.reps[1]}</span></div></div>
    ${p.note?`<p class="hint">${esc(p.note)}</p>`:""}
    <div class="sets"><div class="h">#</div><div class="h">Zuletzt</div><div class="h" style="text-align:center">kg</div><div class="h" style="text-align:center">Wdh</div><div></div>${rows}</div>
    <button class="btn ghost sm" data-addset="${idx}">${ICON.plus}Satz</button>
  </article>`;
}

/* Ernährungs-Schnitt: nur abgeschlossene Tage ab Tracking-Start (heute zählt erst ab morgen) */
const trackStart=()=>settings.trackStart||"2026-10-19";
const countsForAvg=ds=>ds>=trackStart()&&ds<TODAY();
function viewFortschritt(){
  const PL=planAll(), list=progressData().sort((a,b)=>PL.has(b.name)-PL.has(a.name));
  if(!selEx||!list.find(e=>e.name===selEx)) selEx=list[0]?.name;
  const e=list.find(x=>x.name===selEx);
  // weekly comparison
  const wkStart=ds=>{const d=new Date(ds+"T12:00:00"); const wd=(d.getDay()+6)%7; d.setDate(d.getDate()-wd); return iso(d);};
  const thisW=wkStart(TODAY()), lastW=shift(thisW,-7);
  const wstat=start=>{ let sess=0,sets=0,kc=[],pr=[],kre=0; const kreN=settings.supplements.find(s=>/kreatin/i.test(s));
    for(let i=0;i<7;i++){ const ds=shift(start,i); const d=days.get(ds); if(!d) continue; const n=(d.training?.sets||[]).reduce((a,s)=>a+(s.detail||[]).length,0); if(n){sess++;sets+=n;} const t=totals(d); if(t.kcal&&countsForAvg(ds)){kc.push(t);} if(kreN&&d.supps?.[kreN]) kre++; }
    return {sess,sets,n:kc.length,kcal:kc.length?kc.reduce((a,t)=>a+t.kcal,0)/kc.length:null,prot:kc.length?kc.reduce((a,t)=>a+t.protein,0)/kc.length:null,kre}; };
  const A=wstat(thisW),B=wstat(lastW);
  const prs=list.filter(x=>{const P=x.pts,last=P[P.length-1]; return last.date>=thisW && P.length>1 && better(last,P.slice(0,-1).reduce((b,y)=>better(y,b)?y:b,null));}).map(x=>x.name);
  const dlt=(a,b,u="")=>b==null?'<span class="d muted">Vorwoche –</span>':`<span class="d" style="color:${a==null?"var(--muted)":a>=b?"var(--good)":"var(--warn)"}">Vorwoche ${r(b)}${u}</span>`;
  const ndlt=(a,b,k,u)=>b.n>=3?dlt(a[k],b[k],u):`<span class="d muted">${a.n?`aus ${a.n} ${a.n===1?"Tag":"Tagen"}`:"ab morgen"}</span>`;
  return `
  <section class="card">
    <div class="row between"><h2>Diese Woche</h2><span class="hint">ab ${dLabel(thisW)}</span></div>
    <div class="stats">
      <div class="stat"><span class="lbl">Einheiten</span><b class="num">${A.sess}</b>${dlt(A.sess,B.sess)}</div>
      <div class="stat"><span class="lbl">Ø Eiweiß</span><b class="num">${A.prot==null?"–":r(A.prot)}</b>${ndlt(A,B,"prot"," g")}</div>
      <div class="stat"><span class="lbl">Bestwerte</span><b class="num" style="color:var(--pr)">${prs.length}</b><span class="d muted">diese Woche</span></div>
    </div>
    ${prs.length?`<p class="hint">★ ${prs.map(esc).join(", ")}</p>`:""}
  </section>
  ${plateauCard()}
  <section class="card">
    <h2>Kraftentwicklung</h2>
    ${list.length?`<div class="exchips">${list.map(x=>`<button data-ex-sel="${esc(x.name)}" aria-pressed="${x.name===selEx}">${esc(x.name.replace(/ \(.*\)/,""))}</button>`).join("")}</div>
    <div style="overflow-x:auto">${lineChart(e.pts,{label:`${e.name} · ${e.bw?"Wiederholungen":"bestes Arbeitsgewicht (kg)"}`})}</div>`:'<p class="empty">Noch keine Trainingsdaten.</p>'}
  </section>
  ${streakCard()}
  ${weekCard()}
  <section class="card"><details class="vitbox more"><summary class="row between"><h2>Alle Übungen</h2><span class="chev">▾</span></summary>
    ${(()=>{ const item=x=>{ const c=classify(x),inP=PL.has(x.name),p=PL.get(x.name)||{sets:2,reps:[6,10]},h=history(x.name),pl=inP?plateau(p,h):null,sg=pl||suggestion(p,h[h.length-1]);
      return `<div class="it"><div class="t"><div>${esc(x.name)}</div><div class="hint num">Bester Satz: ${fmtSet(c.f)} → ${fmtSet(c.l)}${c.dropped?" · Gewicht gesunken":""}</div>${inP?`<div class="target" style="font-size:.84rem">${esc(sg.text)}</div>`:""}</div>
      <div style="text-align:right;flex:none"><div class="num" style="color:${c.up?"var(--good)":"var(--warn)"};font-weight:600">${c.delta}</div>${!inP?"":pl?`<span class="chip warn">Plateau · ${pl.n}</span>`:stChip(c.st==="stagniert"?"stabil":c.st)}</div></div>`; };
      const A=list.filter(x=>PL.has(x.name)), O=list.filter(x=>!PL.has(x.name));
      return list.length?`<div class="list">${A.map(item).join("")}</div>${O.length?`<details class="vitbox"><summary class="row between"><span class="lbl">Nicht mehr im Plan (${O.length})</span><span class="chev">▾</span></summary><div class="list">${O.map(item).join("")}</div></details>`:""}`:'<p class="empty">Noch keine Daten.</p>'; })()}
  </details></section>
  ${yearTeaser(true)}`;
}

function viewKoerper(){
  const d=getDay(cur);
  const pts=sorted().filter(x=>x.weight).map(x=>({date:x.date,v:x.weight}));
  const avg=pts.map((p,i)=>{ const from=shift(p.date,-6); const w=pts.filter(q=>q.date>=from&&q.date<=p.date); return {date:p.date,v:w.reduce((a,q)=>a+q.v,0)/w.length}; });
  const MEAS=[["waist","Taille"],["biceps","Bizeps"],["shoulders","Schultern"],["chest","Brust"],["forearms","Unterarme"]];
  const mval=(x,k)=>k==="waist"?x.waist:x.measures?.[k];
  if(!MEAS.some(m=>m[0]===selMeas)) selMeas="biceps";
  const mpts=sorted().filter(x=>mval(x,selMeas)).map(x=>({date:x.date,v:mval(x,selMeas)}));
  const mrows=MEAS.map(([k,l])=>{ const p=sorted().filter(x=>mval(x,k)); if(!p.length) return null; const f=mval(p[0],k), la=mval(p[p.length-1],k);
    return `<div class="it"><div class="t"><div>${l}</div><div class="hint num">seit ${dLabel(p[0].date)}</div></div><div class="num" style="text-align:right"><b>${de(la)} cm</b><div style="font-size:.8rem;color:${(k==="waist"?la<=f:la>=f)?"var(--good)":"var(--warn)"}">${la-f>=0?"+":""}${de(la-f)} cm</div></div></div>`; }).filter(Boolean);
  const last=pts[pts.length-1], lastAvg=avg[avg.length-1];
  const weekAgo=avg.filter(a=>a.date<=shift(TODAY(),-7)).pop();
  return `
  <section class="card">
    <div class="row between"><h2>Gewicht</h2>${lastAvg?`<span class="chip acc">Ø 7 Tage ${de(lastAvg.v)} kg</span>`:""}</div>
    <div class="grid2">
      <div><label class="lbl" for="w-kg">Gewicht (${cur===TODAY()?"heute":dLabel(cur)})</label><input class="field num" id="w-kg" type="number" step="0.1" inputmode="decimal" placeholder="kg" value="${d.weight??""}"></div>
    </div>
    ${pts.length?`<div style="overflow-x:auto">${lineChart(pts,{label:"Gewicht (kg) · gestrichelt: 7-Tage-Schnitt",avg})}</div>
      <p class="hint">${weekAgo&&lastAvg&&last.date>shift(TODAY(),-7)?`Trend: ${lastAvg.v-weekAgo.v>=0?"+":""}${de(lastAvg.v-weekAgo.v)} kg Durchschnitt gegenüber vor einer Woche. `:""}Wieg dich am besten morgens nach dem Aufstehen. Der Durchschnitt zählt mehr als einzelne Tage.</p>`
      :'<p class="empty">Noch keine Gewichtseinträge.</p>'}
  </section>
  ${burnCard()}
  <section class="card">
    <div class="row between"><h2>Umfänge</h2><span class="hint">${cur===TODAY()?"heute":dLabel(cur)} · cm</span></div>
    <div class="grid4">${MEAS.map(([k,l])=>`<div><label class="lbl" for="m-${k}">${l}</label><input class="field num" id="m-${k}" data-meas="${k}" type="number" step="0.5" inputmode="decimal" placeholder="–" value="${(k==="waist"?d.waist:d.measures?.[k])??""}"></div>`).join("")}</div>
    <p class="hint">Bizeps angespannt an der dicksten Stelle, Schultern über die breiteste Stelle, Taille auf Nabelhöhe, Unterarm entspannt an der dicksten Stelle (immer derselbe Arm). Alle 1–2 Wochen messen, morgens.</p>
    ${mrows.length?`<div class="list">${mrows.join("")}</div>
      <div class="exchips">${MEAS.map(([k,l])=>`<button data-meas-sel="${k}" aria-pressed="${k===selMeas}">${l}</button>`).join("")}</div>
      ${mpts.length>1?`<div style="overflow-x:auto">${lineChart(mpts,{label:`${MEAS.find(m=>m[0]===selMeas)[1]} (cm)`,H:170})}</div>`:`<p class="empty">Für einen Verlauf braucht es mindestens zwei Messungen.</p>`}`:'<p class="empty">Noch keine Maße eingetragen.</p>'}
  </section>
  <section class="card">
    <div class="row between"><h2>Fortschrittsfotos</h2>
      <label class="btn pri sm" for="photo-in">${ICON.camera}Foto</label><input id="photo-in" type="file" accept="image/*" hidden></div>
    <div class="photos" id="photos"><p class="empty">Lade Fotos …</p></div>
    <div id="compare"></div>
    <p class="hint">Gleiches Licht, gleiche Pose, gleiche Uhrzeit, etwa alle 2 Wochen. Die Fotos sind privat in deiner Datenbank gespeichert.</p>
  </section>`;
}

/* ---------------- notes ---------------- */
const NCOL={"":"transparent",amber:"#F2C230",steel:"#8FB8D8",green:"#5FC48E",red:"#E5635A",violet:"#A98BC9"};
const nid=()=>Date.now().toString(36)+Math.random().toString(36).slice(2,6);
const tagsOf=t=>[...new Set((t.match(/#[\wäöüÄÖÜß-]+/g)||[]).map(x=>x.toLowerCase()))];
function noteHTML(text,limit){
  const lines=String(text||"").split("\n"); const out=[]; let n=0;
  lines.forEach((ln,idx)=>{ if(limit && n>=limit) return; const t=esc(ln).replace(/(#[\wäöüÄÖÜß-]+)/g,'<span class="tag">$1</span>');
    let m;
    if((m=ln.match(/^\s*[-*] \[( |x|X)\] ?(.*)$/))){ const done=m[1]!==" "; out.push(`<div class="ck ${done?"done":""}" data-cki="${idx}"><i>${done?"✓":""}</i><span>${esc(m[2]).replace(/(#[\wäöüÄÖÜß-]+)/g,'<span class="tag">$1</span>')}</span></div>`); }
    else if(/^#\s/.test(ln)) out.push(`<b>${esc(ln.replace(/^#\s*/,""))}</b>`);
    else if(/^\s*[-*] /.test(ln)) out.push(`<div>• ${t.replace(/^\s*[-*] /,"")}</div>`);
    else if(ln.trim()) out.push(`<div>${t}</div>`);
    else return;
    n++; });
  if(limit && lines.filter(l=>l.trim()).length>limit) out.push('<div class="muted">…</div>');
  return out.join("");
}
function saveNote(n){ n.updated=Date.now(); notes.set(n.id,n); write("notes/"+n.id,n); }
const NICON={
  uni:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M2 9l10-5 10 5-10 5z"/><path d="M6 11v5c3 2 9 2 12 0v-5"/></svg>',
  karriere:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="7" width="18" height="13" rx="2"/><path d="M9 7V5h6v2M3 13h18"/></svg>',
  training:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M6 7v10M18 7v10M3 10v4M21 10v4M6 12h12"/></svg>',
  privat:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 18h6M10 21h4M12 3a6 6 0 0 0-4 10.5c.7.7 1 1.5 1 2.5h6c0-1 .3-1.8 1-2.5A6 6 0 0 0 12 3z"/></svg>',
  ordner:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"><path d="M3 6h6l2 2h10v11H3z"/></svg>',
  none:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M5 5h14v14H5zM9 9h6M9 13h6"/></svg>'};
const folders=()=>settings.noteFolders?.length?settings.noteFolders:DEFAULT_SETTINGS.noteFolders;
const TAGMAP={training:"training",gym:"training",essen:"training",ernaehrung:"training",ernährung:"training",einkauf:"privat",idee:"privat",privat:"privat",uni:"uni",oviedo:"uni",erasmus:"uni",praktikum:"karriere",bewerbung:"karriere",karriere:"karriere"};
function folderOf(n){ const ids=folders().map(f=>f.id); if(n.folder&&ids.includes(n.folder)) return n.folder;
  for(const t of tagsOf((n.title||"")+" "+(n.text||""))){ const g=TAGMAP[t.slice(1)]; if(g&&ids.includes(g)) return g; } return "_none"; }
const nAgo=ts=>{ if(!ts) return ""; const d=new Date(ts); return iso(d)===TODAY()?d.toLocaleTimeString("de-DE",{hour:"2-digit",minute:"2-digit"}):d.toLocaleDateString("de-DE",{day:"2-digit",month:"2-digit",year:"2-digit"}); };
const nPlain=t=>String(t||"").split("\n").map(l=>l.replace(/^\s*[-*] \[( |x|X)\] ?/,"☐ ").replace(/^#\s*/,"").replace(/^\s*[-*] /,"• ").trim()).filter(Boolean).join(" · ");
const nChecks=t=>{ const all=(t||"").match(/\[[ xX]\]/g); if(!all) return ""; return `${((t||"").match(/\[[xX]\]/g)||[]).length}/${all.length}`; };
function noteRow(n){
  const ck=nChecks(n.text), fname=noteQ?(folders().find(f=>f.id===folderOf(n))?.name||"Unsortiert"):"";
  return `<article class="nrow" data-note="${esc(n.id)}" style="--nc:${NCOL[n.color||""]}" tabindex="0" role="button">
    <div class="nr-main"><div class="nr-title">${n.pinned?'<span class="nr-pin">📌</span>':""}${esc(n.title||nPlain(n.text).slice(0,60)||"Ohne Titel")}</div>
      <div class="nr-prev">${esc(nPlain(n.title?n.text:String(n.text||"").split("\n").slice(1).join("\n")).slice(0,160))||'<span class="muted">Keine weiteren Inhalte</span>'}</div>
      <div class="nr-meta"><span>${nAgo(n.updated||n.created)}</span>${ck?`<span class="nr-ck">☑ ${ck}</span>`:""}${fname?`<span>${esc(fname)}</span>`:""}</div></div>
    <span class="nr-go" aria-hidden="true">›</span></article>`;
}
function viewNotizen(){
  const all=[...notes.values()].filter(n=>n.updated||n.title||(n.text||"").trim()).sort((a,b)=>(b.pinned?1:0)-(a.pinned?1:0)||(b.updated||0)-(a.updated||0));
  const search=`<div class="row" style="gap:8px"><input class="field" id="note-q" type="search" placeholder="Alle Notizen durchsuchen …" value="${esc(noteQ)}" style="flex:1"></div>`;
  if(noteQ){ const q=noteQ.toLowerCase(); const res=all.filter(n=>((n.title||"")+" "+(n.text||"")).toLowerCase().includes(q));
    return `${search}<section class="card nlist"><div class="row between"><h2>Suche</h2><span class="hint">${res.length} Treffer</span></div>
      ${res.length?res.map(noteRow).join(""):'<p class="empty">Nichts gefunden.</p>'}</section>`; }
  if(noteFolder===null){
    const by={}; all.forEach(n=>{ const f=folderOf(n); (by[f]=by[f]||[]).push(n); });
    const tile=(id,name,icon)=>{ const L=by[id]||[]; return `<button class="nfold" data-nfold="${esc(id)}"><span class="nf-ic">${NICON[icon]||NICON.ordner}</span>
      <span class="nf-name">${esc(name)}</span><span class="nf-meta">${L.length} ${L.length===1?"Notiz":"Notizen"}${L.length?` · ${nAgo(L[0].updated||L[0].created)}`:""}</span></button>`; };
    const pinned=all.filter(n=>n.pinned).slice(0,5);
    return `${search}
    <div class="nfgrid">${folders().map(f=>tile(f.id,f.name,f.icon)).join("")}${(by._none||[]).length?tile("_none","Unsortiert","none"):""}
      <button class="nfold nf-add" data-act="nf-addfolder"><span class="nf-ic">${ICON.plus}</span><span class="nf-name">Neuer Ordner</span><span class="nf-meta">eigene Kategorie</span></button></div>
    ${pinned.length?`<section class="card nlist"><h2>Angeheftet</h2>${pinned.map(noteRow).join("")}</section>`:""}
    ${all.length?`<section class="card nlist"><h2>Zuletzt bearbeitet</h2>${all.filter(n=>!n.pinned).slice(0,4).map(noteRow).join("")||'<p class="empty">Alles angeheftet.</p>'}</section>`
      :`<p class="empty" style="text-align:center;padding:12px 0">Noch keine Notizen. Öffne einen Ordner und leg los – oder sag Jarvis einfach, was er notieren soll.</p>`}`;
  }
  const f=folders().find(x=>x.id===noteFolder)||{id:"_none",name:"Unsortiert",icon:"none"};
  const L=all.filter(n=>folderOf(n)===f.id);
  return `<div class="nf-head"><button class="btn sm ghost" data-act="nf-back">‹ Ordner</button>${f.id!=="_none"?`<button class="btn sm ghost" data-act="nf-edit">Bearbeiten</button>`:""}</div>
    <section class="card nf-hero"><div class="row" style="gap:12px"><span class="nf-ic big">${NICON[f.icon]||NICON.ordner}</span><div style="min-width:0"><h2>${esc(f.name)}</h2><span class="hint">${L.length} ${L.length===1?"Notiz":"Notizen"}</span></div></div>
      <textarea class="field" id="nq-text" rows="2" placeholder="Schnell notieren … (erste Zeile = Titel, - [ ] für Checklisten)"></textarea>
      <div class="row between wrapf" style="gap:8px"><div class="pills">${f.id==="training"?'<button class="pill" data-tpl="training">Trainingsnotiz</button>':""}${f.id==="privat"?'<button class="pill" data-tpl="einkauf">Einkaufsliste</button>':""}<button class="pill" data-act="nf-newnote">Leere Notiz</button></div>
        <button class="btn pri sm" data-act="nq-save">${ICON.plus}Speichern</button></div></section>
    <section class="card nlist">${L.length?L.map(noteRow).join(""):'<p class="empty">Noch leer. Schreib oben los.</p>'}</section>`;
}
function folderSheet(id){
  const isNew=!id; const fs=structuredClone(folders()); const f=isNew?{id:"f"+nid(),name:"",icon:"ordner"}:fs.find(x=>x.id===id); if(!f) return;
  openSheet(`<div class="row between"><h2>${isNew?"Neuer Ordner":"Ordner bearbeiten"}</h2><button class="x" data-close>×</button></div>
    <input class="field" id="fo-name" placeholder="Name, z. B. Finanzen" value="${esc(f.name)}" maxlength="40">
    <div class="lbl">Symbol</div><div class="row wrapf" style="gap:8px">${["uni","karriere","training","privat","ordner"].map(k=>`<button class="nf-ic pick" data-ic="${k}" aria-pressed="${f.icon===k}">${NICON[k]}</button>`).join("")}</div>
    <button class="btn pri block" id="fo-save">Speichern</button>
    ${isNew?"":`<button class="btn ghost block" id="fo-del" style="color:var(--warn)">Ordner löschen (Notizen wandern nach „Unsortiert“)</button>`}`, sh=>{
      let icon=f.icon, armed=false;
      sh.addEventListener("click",e=>{ if(e.target.closest("[data-close]")) return closeSheet();
        const ic=e.target.closest("[data-ic]"); if(ic){ icon=ic.dataset.ic; sh.querySelectorAll("[data-ic]").forEach(b=>b.setAttribute("aria-pressed",b===ic)); } });
      sh.querySelector("#fo-save").onclick=()=>{ const name=sh.querySelector("#fo-name").value.trim(); if(!name){ toast("Bitte einen Namen eingeben"); return; }
        const s2=structuredClone(settings); s2.noteFolders=fs; if(isNew) fs.push({id:f.id,name,icon}); else Object.assign(f,{name,icon});
        saveSettings(s2); closeSheet(); if(isNew){ noteFolder=f.id; render(); } toast("Gespeichert"); };
      const del=sh.querySelector("#fo-del"); if(del) del.onclick=()=>{ if(!armed){ armed=true; del.textContent="Wirklich löschen?"; return; }
        notes.forEach(n=>{ if(n.folder===f.id){ const m=structuredClone(n); delete m.folder; saveNote(m); } });
        const s2=structuredClone(settings); s2.noteFolders=fs.filter(x=>x.id!==f.id); noteFolder=null; saveSettings(s2); closeSheet(); toast("Ordner gelöscht"); };
    });
}
const TPL={
  training:()=>({title:`Training ${dLabel(TODAY())}`,text:`Einheit: ${nextDue().unit}\nGefühl (1–5): \nSchlaf: \n\n# Notizen\n- \n\n#training`}),
  einkauf:()=>({title:"Einkaufsliste",text:"- [ ] Skyr / Quark\n- [ ] Hähnchenbrust\n- [ ] Reis\n- [ ] Eier\n- [ ] \n\n#einkauf",color:"steel"}),
  idee:()=>({title:"Idee",text:"",color:"violet"})
};
function noteEditor(id){
  const n=structuredClone(notes.get(id)); if(!n) return;
  let t=null, confirmDel=false;
  openSheet(`<div class="row between"><div class="ndots" role="group" aria-label="Farbe">${Object.keys(NCOL).map(c=>`<button data-col="${c}" aria-pressed="${(n.color||"")===c}" aria-label="Farbe ${c||"keine"}" style="background:${c?NCOL[c]:"var(--raise)"}"></button>`).join("")}</div>
      <div class="row" style="gap:4px"><button class="btn sm ${n.pinned?"pri":""}" id="ne-pin">📌</button><button class="x" data-close aria-label="Schließen">×</button></div></div>
    <div class="neditor" style="display:flex;flex-direction:column;gap:8px">
      <select class="field nf-sel" id="ne-folder" aria-label="Ordner">${folders().map(f=>`<option value="${esc(f.id)}" ${folderOf(n)===f.id?"selected":""}>${esc(f.name)}</option>`).join("")}<option value="" ${folderOf(n)==="_none"?"selected":""}>Unsortiert</option></select>
      <input class="ntitle" id="ne-title" placeholder="Titel" value="${esc(n.title||"")}">
      <div class="nview" id="ne-view" ${(n.text||"").trim()?"":"hidden"}></div><textarea class="field" id="ne-text" placeholder="Notiz …" ${(n.text||"").trim()?"hidden":""}>${esc(n.text||"")}</textarea>
      <button class="btn sm ne-editbtn" id="ne-edit" ${(n.text||"").trim()?"":"hidden"}>✎ Bearbeiten</button><div class="row wrapf" id="ne-tools" style="gap:6px" ${(n.text||"").trim()?"hidden":""}><button class="btn sm" data-ins="- [ ] ">☐ Checkliste</button><button class="btn sm" data-ins="- ">• Liste</button><button class="btn sm" data-ins="# ">Überschrift</button><button class="btn sm" data-ins="#">#Tag</button></div>
      <div class="row between"><span class="hint" id="ne-st">Wird automatisch gespeichert</span><button class="btn ghost sm" id="ne-del" style="color:var(--warn)">Löschen</button></div>
    </div>`, sh=>{
      const ta=sh.querySelector("#ne-text"), ti=sh.querySelector("#ne-title");
      const grow=()=>{ ta.style.height="auto"; ta.style.height=Math.max(window.innerHeight*0.5,ta.scrollHeight)+"px"; }; grow();
      const persist=()=>{ clearTimeout(t); t=setTimeout(()=>{ n.title=ti.value.trim(); n.text=ta.value; saveNote(n); sh.querySelector("#ne-st").textContent="Gespeichert"; },450); };
      const vw=sh.querySelector("#ne-view"); const paintView=()=>{ vw.innerHTML=noteHTML(ta.value)||'<p class="hint">Leer – tippe auf Bearbeiten.</p>'; }; paintView();
      const editMode=()=>{ vw.hidden=true; ta.hidden=false; sh.querySelector("#ne-tools").hidden=false; sh.querySelector("#ne-edit").hidden=true; grow(); ta.focus(); };
      sh.querySelector("#ne-edit").onclick=editMode;
      vw.addEventListener("click",ev=>{ const ck=ev.target.closest("[data-cki]"); if(!ck){ editMode(); return; } const L=ta.value.split("\n"), i=+ck.dataset.cki;
        L[i]=/\[( )\]/.test(L[i])?L[i].replace("[ ]","[x]"):L[i].replace(/\[[xX]\]/,"[ ]"); ta.value=L.join("\n"); paintView(); persist(); });
      ta.oninput=()=>{grow();persist();}; ti.oninput=persist; sh.querySelector("#ne-folder").onchange=e=>{ const v=e.target.value; if(v) n.folder=v; else delete n.folder; persist(); };
      sh.addEventListener("click",e=>{
        if(e.target.closest("[data-close]")){ n.title=ti.value.trim(); n.text=ta.value; if(n.title||n.text.trim()) saveNote(n); else if(!notes.get(n.id)?.updated) notes.delete(n.id); closeSheet(); render(); return; }
        const c=e.target.closest("[data-col]"); if(c){ n.color=c.dataset.col; sh.querySelectorAll("[data-col]").forEach(b=>b.setAttribute("aria-pressed",b===c)); persist(); }
        if(e.target.closest("#ne-pin")){ n.pinned=!n.pinned; e.target.closest("#ne-pin").classList.toggle("pri",n.pinned); persist(); }
        const ins=e.target.closest("[data-ins]"); if(ins){ const v=ins.dataset.ins, p=ta.selectionStart??ta.value.length; const before=ta.value.slice(0,p), nl=before&&!before.endsWith("\n")&&v!=="#"?"\n":"";
          ta.value=before+nl+v+ta.value.slice(p); const np=(before+nl+v).length; ta.focus(); ta.setSelectionRange(np,np); grow(); persist(); }
        if(e.target.closest("#ne-del")){ const b=sh.querySelector("#ne-del"); if(!confirmDel){ confirmDel=true; b.textContent="Wirklich löschen?"; return; }
          clearTimeout(t); notes.delete(n.id); write("notes/"+n.id,null); closeSheet(); render(); toast("Notiz gelöscht"); }
      });
    });
}

/* ---------------- photos ---------------- */
let photoCache=null;
async function loadPhotos(force){
  const el=$("photos"); if(!el) return;
  if(!sb||!session){ el.innerHTML='<p class="empty">Nur online verfügbar.</p>'; return; }
  if(photoCache && !force){ paintPhotos(photoCache); return; }
  const {data,error}=await sb.storage.from("photos").list("",{limit:200,sortBy:{column:"name",order:"desc"}});
  if(error){ el.innerHTML='<p class="empty">Fotos konnten nicht geladen werden.</p>'; return; }
  const files=(data||[]).filter(f=>f.name.endsWith(".jpg"));
  if(!files.length){ photoCache=[]; paintPhotos([]); return; }
  const {data:urls}=await sb.storage.from("photos").createSignedUrls(files.map(f=>f.name),3600);
  photoCache=(urls||[]).map((u,i)=>({url:u.signedUrl,name:files[i].name})); paintPhotos(photoCache);
}
let cmpA=null, cmpB=null;
function paintCompare(list){
  const el=$("compare"); if(!el) return; if(list.length<2){ el.innerHTML=""; return; }
  const asc=list.slice().sort((a,b)=>a.name<b.name?-1:1);
  if(!asc.find(p=>p.name===cmpA)) cmpA=asc[0].name; if(!asc.find(p=>p.name===cmpB)) cmpB=asc[asc.length-1].name;
  const A=asc.find(p=>p.name===cmpA), B=asc.find(p=>p.name===cmpB);
  const opt=sel=>asc.map(p=>`<option value="${esc(p.name)}" ${p.name===sel?"selected":""}>${dLabel(p.name.slice(0,10))}${p.name.slice(2,4)}</option>`).join("");
  el.innerHTML=`<div class="lbl" style="margin:6px 0">Vorher / Nachher</div>
    <div class="grid2"><select class="field" id="cmp-a" aria-label="Vorher-Foto">${opt(cmpA)}</select><select class="field" id="cmp-b" aria-label="Nachher-Foto">${opt(cmpB)}</select></div>
    <div class="cmp" id="cmpbox"><img src="${esc(B.url)}" alt="Nachher"><img class="top" id="cmptop" src="${esc(A.url)}" alt="Vorher"><div class="cmpline" id="cmpline"></div>
      <span class="cmptag l">Vorher</span><span class="cmptag r">Nachher</span></div>
    <input type="range" id="cmp-r" min="0" max="100" value="50" aria-label="Vergleich verschieben" style="width:100%">`;
  const upd=v=>{ $("cmptop").style.clipPath=`inset(0 ${100-v}% 0 0)`; $("cmpline").style.left=v+"%"; };
  upd(50); $("cmp-r").oninput=e=>upd(+e.target.value);
  $("cmp-a").onchange=e=>{cmpA=e.target.value;paintCompare(list);}; $("cmp-b").onchange=e=>{cmpB=e.target.value;paintCompare(list);};
}
function paintPhotos(list){ const el=$("photos"); if(!el) return; paintCompare(list);
  el.innerHTML=list.length?list.map(p=>`<figure><img src="${esc(p.url)}" alt="Fortschrittsfoto ${esc(p.name.slice(0,10))}" loading="lazy"><figcaption>${dLabel(p.name.slice(0,10))}${p.name.slice(2,4)}</figcaption></figure>`).join(""):'<p class="empty">Noch keine Fotos.</p>'; }
async function uploadPhoto(file){
  if(!sb||!session){ toast("Fotos gehen nur online."); return; }
  toast("Foto wird hochgeladen …");
  const img=await createImageBitmap(file); const s=Math.min(1,1400/Math.max(img.width,img.height));
  const c=document.createElement("canvas"); c.width=Math.round(img.width*s); c.height=Math.round(img.height*s);
  c.getContext("2d").drawImage(img,0,0,c.width,c.height);
  const blob=await new Promise(res=>c.toBlob(res,"image/jpeg",0.85));
  const name=`${TODAY()}-${Date.now()}.jpg`;
  const {error}=await sb.storage.from("photos").upload(name,blob,{contentType:"image/jpeg"});
  if(error){ toast("Upload fehlgeschlagen."); return; }
  toast("Foto gespeichert"); loadPhotos(true);
}

/* ---------------- food sheet: search, barcode, favorites, manual ---------------- */
let scanStream=null, scanReader=null;
function stopScan(){ try{scanReader&&scanReader.reset();}catch(e){} scanReader=null; if(scanStream){scanStream.getTracks().forEach(t=>t.stop()); scanStream=null;} }
const rd1=v=>Math.round((+v||0)*10)/10;
function addMeal(m){ const d=getDay(cur);
  const e={name:m.name,kcal:r(m.kcal),carbs:rd1(m.carbs),protein:rd1(m.protein),fat:rd1(m.fat),time:nowTime()}; if(m.fiber!=null&&!isNaN(+m.fiber)) e.fiber=rd1(m.fiber);
  if(m.per100) e.per100=m.per100; if(m.grams) e.grams=r(m.grams); if(m.base) e.base=m.base; if(hasVit(m.vit)) e.vit=vitRound(m.vit);
  if(m.items?.length){ e.items=m.items.map(i=>({name:i.name,grams:r(i.grams),kcal:r(i.kcal),carbs:rd1(i.carbs),protein:rd1(i.protein),fat:rd1(i.fat),...(i.fiber!=null?{fiber:rd1(i.fiber)}:{}),...(hasVit(i.vit)?{vit:vitRound(i.vit)}:{})})); if(!e.vit){ const v=e.items.reduce((a,i)=>vitAdd(a,i.vit),null); if(hasVit(v)) e.vit=vitRound(v); } }
  d.meals.push(e); saveDay(d); toast(`${m.name.slice(0,40)} eingetragen`); }
/* Grundnahrungsmittel: Durchschnittswerte pro 100 g (Richtwerte, v. a. nach USDA/üblichen Packungsangaben) */
const BASICS=[
 ["Hähnchenbrust, roh","pollo pechuga chicken huhn hähnchen hühnerbrust",120,0,22.5,2.6],
 ["Hähnchenbrust, gegart","pollo pechuga chicken huhn hähnchen gebraten",165,0,31,3.6],
 ["Reis, roh (weiß)","arroz rice basmati",360,79,7,0.6],
 ["Reis, gekocht (weiß)","arroz rice basmati",130,28,2.7,0.3],
 ["Nudeln, roh","pasta spaghetti macarrones penne",355,72,12.5,1.5],
 ["Nudeln, gekocht","pasta spaghetti macarrones penne",158,31,5.8,0.9],
 ["Haferflocken","avena oats copos",372,58.7,13.5,7],
 ["Ei (1 Stück ≈ 60 g)","huevo egg eier",143,0.7,12.6,9.5],
 ["Milch 3,5 %","leche entera milk vollmilch",64,4.8,3.3,3.5],
 ["Milch 1,5 %","leche semidesnatada milk fettarm",47,4.9,3.4,1.5],
 ["Magerquark","quark queso batido desnatado",67,4,12,0.3],
 ["Skyr natur","skyr yogur",63,4,11,0.2],
 ["Hüttenkäse","körniger frischkäse cottage queso fresco",98,3.4,11,4.3],
 ["Banane","plátano platano banana",89,22.8,1.1,0.3],
 ["Apfel","manzana apple",52,13.8,0.3,0.2],
 ["Heidelbeeren","arándanos blueberries blaubeeren",57,14.5,0.7,0.3],
 ["Kartoffeln, roh","patata papa potato",77,17,2,0.1],
 ["Süßkartoffel, roh","boniato batata sweet potato",86,20,1.6,0.1],
 ["Thunfisch im eigenen Saft, abgetropft","atún atun tuna",116,0,25.5,0.8],
 ["Lachs, roh","salmón salmon",208,0,20,13],
 ["Rinderhack 20 % Fett, roh","carne picada ternera hackfleisch beef",254,0,17,20],
 ["Toastbrot","pan de molde toast weißbrot",265,49,8,3.5],
 ["Erdnussbutter","crema de cacahuete peanut butter",588,20,25,50],
 ["Olivenöl","aceite de oliva oil öl",884,0,0,100],
 ["Butter","mantequilla",717,0.1,0.9,81],
 ["Brokkoli","brócoli broccoli",34,7,2.8,0.4],
 ["Tomate","tomate tomato",18,3.9,0.9,0.2],
 ["Avocado","aguacate",160,8.5,2,15],
 ["Kichererbsen, gekocht","garbanzos chickpeas",164,27,8.9,2.6],
 ["Linsen, gekocht","lentejas lentils",116,20,9,0.4],
 ["Gouda","queso gouda käse",356,2.2,25,27],
 ["Mandeln","almendras almonds",579,22,21,50],
 ["Walnüsse","nueces walnuts",654,14,15,65],
 ["Honig","miel honey",304,82,0.3,0],
 ["Orangensaft","zumo de naranja orange juice o-saft",45,10.4,0.7,0.2],
 ["Cola","coca cola refresco",42,10.6,0,0],
].map(([name,alias,kcal,carbs,protein,fat])=>({name,alias,basic:true,per100:{kcal,carbs,protein,fat}}));
const norm=s=>String(s||"").toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g,"").replace(/ß/g,"ss");
const matches=(q,txt)=>{ const t=norm(txt); return norm(q).split(/\s+/).filter(Boolean).every(w=>t.includes(w)); };
function eatenHistory(){ const seen=new Map();
  (settings.favorites||[]).forEach(f=>seen.set(f.name,{...f,fav:true}));
  sorted().reverse().forEach(day=>(day.meals||[]).forEach(m=>{ if(!seen.has(m.name)) seen.set(m.name,m); }));
  return [...seen.values()]; }
async function searchProducts(q){
  if(sb&&session){ try{ const {data,error}=await sb.functions.invoke("food-search",{body:{q}}); if(!error&&data?.items) return data.items; }catch(e){} }
  for(const host of ["es.openfoodfacts.org","de.openfoodfacts.org"]){
    try{ const ctl=new AbortController(); const tm=setTimeout(()=>ctl.abort(),8000);
      const j=await (await fetch(`https://${host}/cgi/search.pl?search_terms=${encodeURIComponent(q)}&search_simple=1&action=process&json=1&page_size=25&fields=code,product_name,product_name_de,product_name_es,brands,nutriments,serving_quantity,serving_size`,{signal:ctl.signal})).json(); clearTimeout(tm);
      return (j.products||[]).map(offToItem).filter(Boolean); }catch(e){} }
  throw new Error("offline");
}
function offToItem(p){ const n=p.nutriments||{}; if(n["energy-kcal_100g"]==null) return null;
  return {code:p.code,name:p.product_name_de||p.product_name||p.product_name_es||"Produkt",brand:String(p.brands||"").split(",")[0].trim(),
    kcal:+n["energy-kcal_100g"]||0,carbs:+n.carbohydrates_100g||0,protein:+n.proteins_100g||0,fat:+n.fat_100g||0,fiber:n.fiber_100g!=null?+n.fiber_100g:null,vit:offVit(n),serving_g:+p.serving_quantity||null,serving:p.serving_size||""}; }
const itemToFood=it=>({name:[it.name,it.brand?`(${it.brand})`:""].join(" ").trim(),per100:{kcal:it.kcal,carbs:it.carbs,protein:it.protein,fat:it.fat,...(it.fiber!=null?{fiber:it.fiber}:{}),...(hasVit(it.vit)?{vit:it.vit}:{})},serving_g:it.serving_g,serving:it.serving});
function searchMode(body){
  body.innerHTML=`<form class="row" id="sform"><input class="field" id="sq" type="search" enterkeyhint="search" placeholder="z. B. Skyr, Hähnchenbrust, avena" autocomplete="off"><button class="btn pri" type="submit">Suchen</button></form><div id="sres"></div>`;
  const res=body.querySelector("#sres"), inp=body.querySelector("#sq");
  let local=[], prods=null, status="", seq=0, tmr=null, hist=eatenHistory();
  const row=(attr,title,sub,right)=>`<button class="prod" ${attr}><div class="t" style="min-width:0"><div style="font-weight:600;overflow:hidden;text-overflow:ellipsis">${title}</div><div class="hint">${sub}</div></div><div class="num muted" style="flex:none;text-align:right">${right}</div></button>`;
  const paint=()=>{ const q=inp.value.trim();
    if(q.length<2){ res.innerHTML=`<p class="hint">Tippe los – Treffer erscheinen sofort. Zuerst deine eigenen Mahlzeiten und Grundnahrungsmittel, darunter Produkte aus Open Food Facts.</p>
      ${hist.length?`<div class="lbl" style="margin:10px 0 4px">Zuletzt gegessen</div>${hist.slice(0,8).map((m,i)=>row(`data-h="${i}"`,esc(m.name),`KH ${r(m.carbs)} · E ${r(m.protein)} · F ${r(m.fat)}`,`${r(m.kcal)} kcal`)).join("")}`:""}`; return; }
    const H=hist.map((m,i)=>({m,i})).filter(x=>matches(q,x.m.name)).slice(0,6);
    const B=BASICS.map((b,i)=>({b,i})).filter(x=>matches(q,x.b.name+" "+x.b.alias)).slice(0,6);
    let html="";
    if(H.length) html+=`<div class="lbl" style="margin:10px 0 4px">Schon gegessen</div>`+H.map(x=>row(`data-h="${x.i}"`,`${x.m.fav?'<b style="color:var(--accent)">★</b> ':""}${esc(x.m.name)}`,`KH ${r(x.m.carbs)} · E ${r(x.m.protein)} · F ${r(x.m.fat)}`,`${r(x.m.kcal)} kcal`)).join("");
    if(B.length) html+=`<div class="lbl" style="margin:10px 0 4px">Grundnahrungsmittel <span class="hint">· Ø-Werte</span></div>`+B.map(x=>row(`data-b="${x.i}"`,esc(x.b.name),`pro 100 g: E ${de(x.b.per100.protein)} · KH ${de(x.b.per100.carbs)} · F ${de(x.b.per100.fat)}`,`${r(x.b.per100.kcal)}<br><span style="font-size:.72rem">kcal/100 g</span>`)).join("");
    html+=`<div class="lbl" style="margin:10px 0 4px">Produkte</div>`;
    if(prods===null) html+=`<p class="hint">${status||"Suche …"}</p>`;
    else if(!prods.length) html+=`<p class="empty">${status||"Keine Produkte gefunden. Anderen Begriff, Marke dazuschreiben (z. B. „skyr lidl“) oder manuell eintragen."}</p>`;
    else html+=prods.map((p,i)=>row(`data-p="${i}"`,esc(p.name),`${esc(p.brand||"")}${p.brand?" · ":""}E ${de(p.protein)} g/100 g`,`${r(p.kcal)}<br><span style="font-size:.72rem">kcal/100 g</span>`)).join("");
    html+=`<p class="hint" style="margin-top:10px">Produktdaten von Open Food Facts – Werte können Fehler haben, im Zweifel Packung prüfen.</p>`;
    res.innerHTML=html; };
  const run=async()=>{ const q=inp.value.trim(); const my=++seq; prods=null; status=""; paint(); if(q.length<2) return;
    try{ const items=await searchProducts(q); if(my!==seq) return; prods=items; }
    catch(e){ if(my!==seq) return; prods=[]; status="Produktsuche gerade nicht erreichbar. Grundnahrungsmittel oben gehen trotzdem – oder Barcode scannen."; }
    paint(); };
  inp.oninput=()=>{ clearTimeout(tmr); prods=null; paint(); tmr=setTimeout(run,450); };
  body.querySelector("#sform").onsubmit=e=>{ e.preventDefault(); clearTimeout(tmr); inp.blur(); run(); };
  res.onclick=e=>{ const p=e.target.closest("[data-p]"); if(p) return portionSheet(itemToFood(prods[+p.dataset.p]));
    const b=e.target.closest("[data-b]"); if(b) return portionSheet(BASICS[+b.dataset.b]);
    const h=e.target.closest("[data-h]"); if(h){ const m=hist[+h.dataset.h];
      if(m.per100) return portionSheet({name:m.base||m.name.replace(/, \d+ g$/,""),per100:m.per100,grams:m.grams});
      const {fav,...clean}=m; addMeal(clean); closeSheet(); } };
  paint(); setTimeout(()=>inp.focus(),50);
}
function foodSheet(mode="foto"){
  const favs=settings.favorites||[];
  openSheet(`<div class="row between"><h2>Essen hinzufügen</h2><button class="x" data-close>×</button></div>
    <div class="seg" id="fseg">${[["foto","Foto"],["suche","Suche"],["scan","Code"],["fav","Favs"],["manuell","Manuell"]].map(([k,l])=>`<button data-fmode="${k}" aria-pressed="${k===mode}">${l}</button>`).join("")}</div>
    <div id="fbody"></div>`, sh=>{
      sh.addEventListener("click",e=>{ if(e.target.closest("[data-close]")) closeSheet(); const m=e.target.closest("[data-fmode]"); if(m) foodSheet(m.dataset.fmode); });
      const body=sh.querySelector("#fbody");
      if(mode==="foto") photoMode(body);
      if(mode==="suche") searchMode(body);
      if(mode==="scan"){
        body.innerHTML=`<div class="video"><video id="vid" playsinline muted></video></div><p class="hint" id="scanmsg">Halte den Barcode in den Rahmen.</p>
          <form class="row" id="codeform"><input class="field num" id="code" inputmode="numeric" placeholder="oder Barcode-Nummer eintippen"><button class="btn" type="submit">Los</button></form>`;
        const lookup=async code=>{ const msg=body.querySelector("#scanmsg"); msg.textContent=`Suche ${code} …`;
          try{ const j=await (await fetch(`https://world.openfoodfacts.org/api/v2/product/${encodeURIComponent(code)}.json?fields=code,product_name,product_name_de,product_name_es,brands,nutriments,serving_quantity,serving_size`)).json();
            if(j.status===1 && j.product?.nutriments?.["energy-kcal_100g"]!=null){ stopScan(); portionSheet(offToFood(j.product)); }
            else msg.textContent="Produkt nicht gefunden oder ohne Nährwerte. Trag es manuell ein.";
          }catch(e){ msg.textContent="Abfrage fehlgeschlagen. Bist du online?"; } };
        body.querySelector("#codeform").onsubmit=e=>{e.preventDefault(); const c=body.querySelector("#code").value.trim(); if(c) lookup(c);};
        startScan(body.querySelector("#vid"), lookup, body.querySelector("#scanmsg"));
      }
      if(mode==="fav"){
        body.innerHTML=favs.length?`<div class="list">${favs.map((f,i)=>`<div class="it"><div class="t"><div>${esc(f.name)}</div><div class="hint num">${r(f.kcal)} kcal · KH ${r(f.carbs)} · E ${r(f.protein)} · F ${r(f.fat)}</div></div><div class="row" style="flex:none"><button class="x" data-delfav="${i}" aria-label="Favorit entfernen">×</button><button class="btn pri sm" data-addfav="${i}">${ICON.plus}</button></div></div>`).join("")}</div>`
          :'<p class="empty">Noch keine Favoriten. Tipp bei einer Mahlzeit auf ★, um sie zu speichern.</p>';
        body.onclick=e=>{ const a=e.target.closest("[data-addfav]"); if(a){ addMeal(favs[+a.dataset.addfav]); closeSheet(); }
          const dl=e.target.closest("[data-delfav]"); if(dl){ const s=structuredClone(settings); s.favorites.splice(+dl.dataset.delfav,1); saveSettings(s); foodSheet("fav"); } };
      }
      if(mode==="manuell"){
        body.innerHTML=`<form id="mform" style="display:flex;flex-direction:column;gap:8px"><input class="field" id="m-name" placeholder="Name, z. B. Hähnchen mit Reis" required>
          <div class="grid4"><input class="field num" id="m-kcal" type="number" inputmode="decimal" placeholder="kcal" required><input class="field num" id="m-c" type="number" inputmode="decimal" placeholder="KH g"><input class="field num" id="m-p" type="number" inputmode="decimal" placeholder="Eiw. g"><input class="field num" id="m-f" type="number" inputmode="decimal" placeholder="Fett g"></div><input class="field num" id="m-fib" type="number" inputmode="decimal" placeholder="Ballaststoffe g (optional)">
          <label class="row"><input type="checkbox" id="m-fav"> <span>Als Favorit speichern</span></label>
          <button class="btn pri block" type="submit">Eintragen</button></form>`;
        body.querySelector("#mform").onsubmit=e=>{ e.preventDefault(); const m={name:$("m-name").value.trim(),kcal:+$("m-kcal").value||0,carbs:+$("m-c").value||0,protein:+$("m-p").value||0,fat:+$("m-f").value||0}; if($("m-fib").value!=="") m.fiber=+$("m-fib").value||0;
          if($("m-fav").checked){ const s=structuredClone(settings); s.favorites=[...(s.favorites||[]),m]; saveSettings(s); }
          addMeal(m); closeSheet(); };
      }
    });
}
/* ---------------- AI photo tracking ---------------- */
async function fileToJpegB64(file,max=1024){
  const img=await createImageBitmap(file); const s=Math.min(1,max/Math.max(img.width,img.height));
  const c=document.createElement("canvas"); c.width=Math.round(img.width*s); c.height=Math.round(img.height*s);
  c.getContext("2d").drawImage(img,0,0,c.width,c.height);
  const url=c.toDataURL("image/jpeg",0.82); return {url,b64:url.split(",")[1]};
}
function photoMode(body){
  if(!settings.aiPhoto){
    body.innerHTML=`<div class="photo-cta">${ICON.camera.replace('class="icon"','class="icon" style="width:34px;height:34px;color:var(--accent)"')}<b>Foto-Scanner öffnen</b>
      <span class="hint">Der Scanner läuft in der Claude-App über dein Abo: Foto rein, Werte prüfen, speichern – der Eintrag erscheint danach automatisch hier.</span>
      <a class="btn pri" href="https://claude.ai/artifact/VZ8JNe1oJvXiYRyhixfAWD" target="_blank" rel="noopener">Scanner öffnen</a></div>
      <p class="hint">Alternativ: Foto einfach Claude im Chat schicken.</p>
      <p class="hint">Für genaue Werte lieber Barcode scannen, suchen oder Gramm manuell eintragen.</p>`;
    return;
  }
  body.innerHTML=`<label class="photo-cta" for="ph-in">${ICON.camera.replace('class="icon"','class="icon" style="width:34px;height:34px;color:var(--accent)"')}<b>Foto aufnehmen oder auswählen</b><span class="hint">Die KI schätzt Gericht, Menge und Nährwerte. Du kannst alles vor dem Speichern korrigieren.</span></label>
    <input id="ph-in" type="file" accept="image/*" hidden><div id="ph-out"></div>`;
  body.querySelector("#ph-in").onchange=async e=>{ const f=e.target.files[0]; if(!f) return;
    const out=body.querySelector("#ph-out"); const {url,b64}=await fileToJpegB64(f);
    body.querySelector(".photo-cta").hidden=true;
    out.innerHTML=`<img class="photo-prev" src="${url}" alt="Dein Essen"><input class="field" id="ph-hint" placeholder="Hinweis (optional), z. B. „ca. 200 g Reis, in Öl gebraten“" style="margin-top:10px">
      <div class="row" style="margin-top:10px"><label class="btn" for="ph-in">Anderes Foto</label><button class="btn pri" id="ph-go" style="flex:1">Analysieren</button></div><div id="ph-res"></div>`;
    out.querySelector("#ph-go").onclick=()=>analyze(b64,out);
  };
}
async function analyze(b64,out){
  const res=out.querySelector("#ph-res"), go=out.querySelector("#ph-go");
  if(!sb||!session){ res.innerHTML='<p class="empty">Die Foto-Analyse geht nur online und angemeldet.</p>'; return; }
  go.disabled=true; go.textContent="Analysiere …"; res.innerHTML='<div style="margin-top:12px"><div class="scanline"></div><p class="hint" style="margin-top:8px">Jarvis sieht sich dein Essen an …</p></div>';
  try{
    const {data,error}=await sb.functions.invoke("food-photo",{body:{image:b64,mediaType:"image/jpeg",hint:out.querySelector("#ph-hint").value.trim()}});
    if(error){ let code=""; try{ code=(await error.context.json()).error; }catch(_){}
      res.innerHTML=`<p class="empty">${code==="not_configured"?"Die Foto-KI ist noch nicht freigeschaltet: Der API-Schlüssel fehlt noch. Frag Claude im Chat danach.":"Analyse fehlgeschlagen. Versuch es gleich noch einmal oder trag es manuell ein."}</p>`; return; }
    if(!data.items?.length){ res.innerHTML=`<p class="empty">${esc(data.note||"Kein Essen erkannt.")}</p>`; return; }
    aiResult(data,res);
  }catch(e){ res.innerHTML='<p class="empty">Analyse fehlgeschlagen. Bist du online?</p>'; }
  finally{ go.disabled=false; go.textContent="Neu analysieren"; }
}
function aiResult(data,res){
  const base=data.items.map(i=>({...i,base:{...i}}));
  const conf={hoch:"good",mittel:"acc",niedrig:"warn"}[data.confidence]||"acc";
  const paint=()=>{
    const tot=base.reduce((a,i)=>({kcal:a.kcal+i.kcal,carbs:a.carbs+i.carbs,protein:a.protein+i.protein,fat:a.fat+i.fat}),{kcal:0,carbs:0,protein:0,fat:0});
    res.innerHTML=`<div style="display:flex;flex-direction:column;gap:8px;margin-top:12px">
      <div class="row between"><b style="font-size:1.05rem">${esc(data.title||"Mahlzeit")}</b><span class="chip ${conf}">Sicherheit: ${esc(data.confidence||"–")}</span></div>
      ${data.note?`<p class="hint">${esc(data.note)}</p>`:""}
      <div>${base.map((i,k)=>`<div class="ai-item"><div style="min-width:0"><div style="font-weight:600">${esc(i.name)}</div><div class="mm">${r(i.kcal)} kcal · KH ${r(i.carbs)} · E ${r(i.protein)} · F ${r(i.fat)}</div></div>
        <div class="row" style="gap:4px"><input class="field num" data-g="${k}" type="number" inputmode="decimal" value="${r(i.grams)}"><span class="muted">g</span></div><button class="x" data-rm="${k}" aria-label="Entfernen">×</button></div>`).join("")}</div>
      <div class="stat"><span class="lbl">Gesamt</span><b class="num">${r(tot.kcal)} kcal</b><span class="d muted">KH ${r(tot.carbs)} g · E ${r(tot.protein)} g · F ${r(tot.fat)} g</span></div>
      <label class="row"><input type="checkbox" id="ai-fav"> <span>Als Favorit speichern</span></label>
      <button class="btn pri block" id="ai-add">Eintragen</button>
      <p class="hint">Schätzung per KI. Bei Öl, Soßen und Portionsgröße lieber nachkorrigieren.</p></div>`;
    res.querySelectorAll("[data-g]").forEach(inp=>inp.onchange=()=>{ const i=base[+inp.dataset.g], g=+inp.value||0, f=i.base.grams?g/i.base.grams:0;
      Object.assign(i,{grams:g,kcal:i.base.kcal*f,carbs:i.base.carbs*f,protein:i.base.protein*f,fat:i.base.fat*f}); paint(); });
    res.querySelectorAll("[data-rm]").forEach(b=>b.onclick=()=>{ base.splice(+b.dataset.rm,1); if(!base.length){ res.innerHTML='<p class="empty">Alles entfernt.</p>'; return;} paint(); });
    res.querySelector("#ai-add").onclick=()=>{ const m={name:`${data.title||"Mahlzeit"} (Foto)`,...tot,items:base.map(({base:_b,...i})=>i)};
      if(res.querySelector("#ai-fav").checked){ const s=structuredClone(settings); s.favorites=[...(s.favorites||[]),{name:data.title||"Mahlzeit",kcal:r(tot.kcal),carbs:r(tot.carbs),protein:r(tot.protein),fat:r(tot.fat)}]; saveSettings(s); }
      addMeal(m); closeSheet(); };
  };
  paint();
}

function offToFood(p){ const it=offToItem(p); return it?itemToFood(it):{name:"Produkt",per100:{kcal:0,carbs:0,protein:0,fat:0}}; }
function portionSheet(food){
  const g0=food.grams||food.serving_g||100;
  const presets=[...(food.serving_g?[[food.serving_g,`1 Portion (${r(food.serving_g)} g)`]]:[]),...[30,50,100,150,200,250].map(g=>[g,`${g} g`])];
  openSheet(`<div class="row between"><h2>Menge</h2><button class="x" data-close>×</button></div>
    <div style="font-weight:600">${esc(food.name)}</div>
    <p class="hint num">pro 100 g: ${r(food.per100.kcal)} kcal · KH ${de(food.per100.carbs)} · E ${de(food.per100.protein)} · F ${de(food.per100.fat)}${food.per100.fiber!=null?` · Ballastst. ${de(food.per100.fiber)}`:""}${food.basic?" · Durchschnittswert":""}</p>
    <div class="row"><input class="field num" id="grams" type="number" inputmode="decimal" value="${r(g0)}" style="font-size:1.3rem"><span class="muted">g</span></div>
    <div class="row wrapf">${presets.map(([g,l])=>`<button class="btn sm" data-g="${g}">${esc(l)}</button>`).join("")}</div>
    <div class="stat" id="psum"></div>
    <label class="row"><input type="checkbox" id="p-fav"> <span>Diese Portion als Favorit speichern</span></label>
    <button class="btn pri block" id="padd">Eintragen</button>`, sh=>{
      const calc=()=>{ const g=+sh.querySelector("#grams").value||0, f=g/100; return {name:`${food.name}, ${r(g)} g`,base:food.name,grams:g,per100:food.per100,kcal:food.per100.kcal*f,carbs:food.per100.carbs*f,protein:food.per100.protein*f,fat:food.per100.fat*f,...(food.per100.fiber!=null?{fiber:food.per100.fiber*f}:{}),...(hasVit(food.per100.vit)?{vit:vitScale(food.per100.vit,f)}:{})}; };
      const paint=()=>{ const m=calc(); sh.querySelector("#psum").innerHTML=`<span class="lbl">Ergibt</span><b class="num">${r(m.kcal)} kcal</b><span class="d muted">KH ${de(m.carbs)} g · E ${de(m.protein)} g · F ${de(m.fat)} g${m.fiber!=null?` · Ballastst. ${de(m.fiber)} g`:""}${hasVit(m.vit)&&m.vit.c!=null?` · Vit. C ${de(m.vit.c,0)} mg`:""}</span>`; };
      sh.querySelector("#grams").oninput=paint; paint();
      sh.addEventListener("click",e=>{ if(e.target.closest("[data-close]")) closeSheet(); const g=e.target.closest("[data-g]"); if(g){ sh.querySelector("#grams").value=g.dataset.g; paint(); } });
      sh.querySelector("#padd").onclick=()=>{ const m=calc(); if(sh.querySelector("#p-fav").checked){ const s=structuredClone(settings); s.favorites=[...(s.favorites||[]),{...m,kcal:r(m.kcal)}]; saveSettings(s);} addMeal(m); closeSheet(); };
    });
}
/* ---------------- Mahlzeit bearbeiten ---------------- */
function mealSheet(idx){
  const d=getDay(cur); const orig=d.meals[idx]; if(!orig) return;
  const m=structuredClone(orig); let vmul=1;
  const items=(m.items||[]).map(i=>({...i,b:{...i}}));
  const hasItems=items.length>0, hasPer100=!hasItems&&m.per100&&m.grams;
  const sumItems=()=>{ const t=items.reduce((a,i)=>({kcal:a.kcal+i.kcal,carbs:a.carbs+i.carbs,protein:a.protein+i.protein,fat:a.fat+i.fat,fiber:a.fiber+(+i.fiber||0)}),{kcal:0,carbs:0,protein:0,fat:0,fiber:0}); if(!items.some(i=>i.fiber!=null)) t.fiber=null; return t; };
  openSheet(`<div class="row between"><h2>Mahlzeit bearbeiten</h2><button class="x" data-close>×</button></div>
    <div class="row"><input class="field" id="e-name" value="${esc(m.name)}" style="flex:1"><input class="field num" id="e-time" type="time" value="${esc(m.time||"")}" style="width:110px;flex:none"></div>
    ${hasItems?`<div class="lbl" style="margin-top:4px">Bestandteile – Gramm ändern rechnet automatisch um</div><div id="e-items"></div>`:""}
    ${hasPer100?`<div class="lbl" style="margin-top:4px">Menge</div><div class="row"><input class="field num" id="e-grams" type="number" inputmode="decimal" value="${r(m.grams)}" style="font-size:1.2rem"><span class="muted">g</span><span class="hint" style="margin-left:auto">${r(m.per100.kcal)} kcal/100 g</span></div>`:""}
    <div class="lbl" style="margin-top:4px">Portion anpassen</div>
    <div class="row wrapf">${[[0.5,"½"],[0.75,"¾"],[1.25,"1¼"],[1.5,"1½"],[2,"2×"]].map(([f,l])=>`<button class="btn sm" data-mul="${f}">${l}</button>`).join("")}</div>
    <div class="lbl" style="margin-top:4px">Nährwerte</div>
    <div class="grid4"><label class="nf"><span>kcal</span><input class="field num" id="e-kcal" type="number" inputmode="decimal"></label><label class="nf"><span>KH g</span><input class="field num" id="e-c" type="number" inputmode="decimal"></label><label class="nf"><span>Eiw. g</span><input class="field num" id="e-p" type="number" inputmode="decimal"></label><label class="nf"><span>Fett g</span><input class="field num" id="e-f" type="number" inputmode="decimal"></label></div><label class="nf"><span>Ballaststoffe g</span><input class="field num" id="e-fib" type="number" inputmode="decimal" placeholder="–"></label>
    <p class="hint" id="e-check"></p>
    <button class="btn pri block" id="e-save">Speichern</button>
    <div class="row"><button class="btn" id="e-dup" style="flex:1">Nochmal eintragen</button><button class="btn" id="e-del" style="flex:1;color:var(--warn)">Löschen</button></div>`, sh=>{
      const $e=id=>sh.querySelector("#"+id);
      const setVals=v=>{ $e("e-kcal").value=r(v.kcal); $e("e-c").value=rd1(v.carbs); $e("e-p").value=rd1(v.protein); $e("e-f").value=rd1(v.fat); $e("e-fib").value=v.fiber!=null&&!isNaN(v.fiber)?rd1(v.fiber):""; check(); };
      const vals=()=>({kcal:+$e("e-kcal").value||0,carbs:+$e("e-c").value||0,protein:+$e("e-p").value||0,fat:+$e("e-f").value||0,fiber:$e("e-fib").value===""?null:(+$e("e-fib").value||0)});
      const check=()=>{ const v=vals(), calc=v.carbs*4+v.protein*4+v.fat*9; const off=v.kcal&&Math.abs(calc-v.kcal)/v.kcal>0.2;
        $e("e-check").textContent=off?`Hinweis: Aus den Makros ergeben sich ca. ${r(calc)} kcal – passt das?`:""; };
      const paintItems=()=>{ if(!hasItems) return;
        $e("e-items").innerHTML=items.map((i,k)=>`<div class="ai-item"><div style="min-width:0"><div style="font-weight:600">${esc(i.name)}</div><div class="mm">${r(i.kcal)} kcal · KH ${r(i.carbs)} · E ${r(i.protein)} · F ${r(i.fat)}</div></div>
          <div class="row" style="gap:4px"><input class="field num" data-ig="${k}" type="number" inputmode="decimal" value="${r(i.grams)}"><span class="muted">g</span></div><button class="x" data-irm="${k}" aria-label="Bestandteil entfernen">×</button></div>`).join("")||'<p class="hint">Keine Bestandteile mehr.</p>'; };
      const scaleItem=(i,g)=>{ const f=i.b.grams?g/i.b.grams:0; Object.assign(i,{grams:g,kcal:i.b.kcal*f,carbs:i.b.carbs*f,protein:i.b.protein*f,fat:i.b.fat*f,...(i.b.fiber!=null?{fiber:i.b.fiber*f}:{}),...(hasVit(i.b.vit)?{vit:vitScale(i.b.vit,f)}:{})}); };
      paintItems(); setVals(m);
      ["e-kcal","e-c","e-p","e-f"].forEach(id=>$e(id).oninput=check);
      if(hasPer100) $e("e-grams").oninput=()=>{ const f=(+$e("e-grams").value||0)/100; setVals({kcal:m.per100.kcal*f,carbs:m.per100.carbs*f,protein:m.per100.protein*f,fat:m.per100.fat*f,fiber:m.per100.fiber!=null?m.per100.fiber*f:vals().fiber}); };
      sh.addEventListener("input",e=>{ const ig=e.target.closest("[data-ig]"); if(ig){ scaleItem(items[+ig.dataset.ig],+ig.value||0); const ae=document.activeElement; paintItems(); setVals(sumItems()); const n=sh.querySelector(`[data-ig="${ig.dataset.ig}"]`); if(ae===ig&&n){ n.focus(); try{n.setSelectionRange(n.value.length,n.value.length);}catch(_){} } } });
      sh.addEventListener("click",e=>{
        if(e.target.closest("[data-close]")) return closeSheet();
        const rm=e.target.closest("[data-irm]"); if(rm){ items.splice(+rm.dataset.irm,1); paintItems(); setVals(sumItems()); return; }
        const mu=e.target.closest("[data-mul]"); if(mu){ const f=+mu.dataset.mul;
          if(hasItems){ items.forEach(i=>scaleItem(i,i.grams*f)); paintItems(); setVals(sumItems()); }
          else if(hasPer100){ $e("e-grams").value=r((+$e("e-grams").value||0)*f); $e("e-grams").oninput(); }
          else { vmul*=f; const v=vals(); setVals({kcal:v.kcal*f,carbs:v.carbs*f,protein:v.protein*f,fat:v.fat*f,fiber:v.fiber!=null?v.fiber*f:null}); }
          toast(`Portion ${mu.textContent}`); } });
      const build=()=>{ const v=vals(); let name=$e("e-name").value.trim()||"Mahlzeit";
        const out={...orig,name,time:$e("e-time").value||orig.time||"",kcal:r(v.kcal),carbs:rd1(v.carbs),protein:rd1(v.protein),fat:rd1(v.fat)}; if(v.fiber!=null) out.fiber=rd1(v.fiber); else delete out.fiber;
        if(hasPer100){ const g=+$e("e-grams").value||0; out.grams=r(g); if(name===orig.name&&orig.base) out.name=`${orig.base}, ${r(g)} g`;
          if(hasVit(m.per100.vit)) out.vit=vitRound(vitScale(m.per100.vit,g/100)); else if(hasVit(orig.vit)&&orig.grams) out.vit=vitRound(vitScale(orig.vit,g/orig.grams)); }
        else if(!hasItems&&hasVit(orig.vit)&&vmul!==1) out.vit=vitRound(vitScale(orig.vit,vmul));
        if(hasItems){ out.items=items.map(({b,...i})=>({...i,grams:r(i.grams),kcal:r(i.kcal),carbs:rd1(i.carbs),protein:rd1(i.protein),fat:rd1(i.fat),...(i.fiber!=null?{fiber:rd1(i.fiber)}:{}),...(hasVit(i.vit)?{vit:vitRound(i.vit)}:{})}));
          if(items.some(i=>hasVit(i.vit))) out.vit=vitRound(out.items.reduce((a,i)=>vitAdd(a,i.vit),null)); else if(hasVit(orig.vit)&&vmul!==1) out.vit=vitRound(vitScale(orig.vit,vmul)); }
        return out; };
      $e("e-save").onclick=()=>{ const dd=getDay(cur); dd.meals[idx]=build(); saveDay(dd); closeSheet(); toast("Gespeichert"); };
      $e("e-dup").onclick=()=>{ const n=build(); delete n.time; addMeal(n); closeSheet(); };
      $e("e-del").onclick=()=>{ const dd=getDay(cur); dd.meals.splice(idx,1); saveDay(dd); closeSheet(); toast("Gelöscht"); };
    });
}
async function startScan(video,onCode,msg){
  try{
    scanStream=await navigator.mediaDevices.getUserMedia({video:{facingMode:"environment",width:{ideal:1280},height:{ideal:720}},audio:false});
    video.srcObject=scanStream; await video.play();
    if("BarcodeDetector" in window){
      const det=new BarcodeDetector({formats:["ean_13","ean_8","upc_a","upc_e"]});
      const loop=async()=>{ if(!scanStream) return; try{ const c=await det.detect(video); if(c[0]){ onCode(c[0].rawValue); return; } }catch(e){} requestAnimationFrame(loop); }; loop();
    } else if(window.ZXing){ startZX(video,onCode); }
    else { await loadScript("zxing.min.js"); startZX(video,onCode); }
  }catch(e){ msg.textContent="Kamera nicht verfügbar. Erlaube den Kamerazugriff oder tipp die Nummer unten ein."; }
}
function startZX(video,onCode){
  const hints=new Map(); hints.set(ZXing.DecodeHintType.POSSIBLE_FORMATS,[ZXing.BarcodeFormat.EAN_13,ZXing.BarcodeFormat.EAN_8,ZXing.BarcodeFormat.UPC_A,ZXing.BarcodeFormat.UPC_E]);
  const reader=new ZXing.MultiFormatReader(); reader.setHints(hints);
  const c=document.createElement("canvas"), ctx=c.getContext("2d",{willReadFrequently:true});
  const tick=()=>{ if(!scanStream) return;
    if(video.videoWidth){ c.width=video.videoWidth; c.height=video.videoHeight; ctx.drawImage(video,0,0);
      try{ const lum=new ZXing.HTMLCanvasElementLuminanceSource(c); const bmp=new ZXing.BinaryBitmap(new ZXing.HybridBinarizer(lum)); const res=reader.decode(bmp); if(res){ onCode(res.getText()); return; } }catch(e){} }
    setTimeout(tick,180); };
  tick();
}
const loadScript=src=>new Promise((res,rej)=>{const s=document.createElement("script");s.src=src;s.onload=res;s.onerror=rej;document.head.appendChild(s);});

/* ---------------- settings sheet: protein, supplements, reminders, plan ---------------- */
function suppRow(name="",nut){ const [k,v]=Object.entries(nut||{})[0]||["",""];
  return `<div class="supprow"><input class="field" data-sk="name" value="${esc(name)}" placeholder="Name, z. B. D3"><select class="field" data-sk="nut"><option value="">kein Nährstoff</option>${VITS.map(([vk,l,u])=>`<option value="${vk}" ${vk===k?"selected":""}>${l} (${u})</option>`).join("")}</select><input class="field num" data-sk="amt" type="number" inputmode="decimal" step="any" value="${v===""?"":v}" placeholder="Menge"><button class="x" data-delsupp="1" aria-label="Supplement entfernen">×</button></div>`; }
function settingsSheet(){
  const s=settings, rem=s.reminders||DEFAULT_SETTINGS.reminders;
  const planRows=u=>(s.plan?.[u]||[]).map((p,i)=>`<div class="planrow" data-u="${u}" data-i="${i}">
      <input class="field n" data-k="name" value="${esc(p.name)}" aria-label="Übung"><input class="field num" data-k="sets" type="number" inputmode="numeric" value="${p.sets}" aria-label="Sätze">
      <input class="field num" data-k="lo" type="number" inputmode="numeric" value="${p.reps[0]}" aria-label="Wdh von"><input class="field num" data-k="hi" type="number" inputmode="numeric" value="${p.reps[1]}" aria-label="Wdh bis">
      <button class="x" data-delex="${u}-${i}" aria-label="Übung entfernen">×</button></div>`).join("");
  openSheet(`<div class="row between"><h2>Einstellungen</h2><button class="x" data-close>×</button></div>
    <div class="card"><h3>Eiweißziel</h3><div class="row"><input class="field num" id="st-prot" type="number" inputmode="numeric" value="${s.proteinTarget||""}" placeholder="aus"><span class="muted">g pro Tag</span></div><p class="hint">Leer lassen, um den Ring auszublenden.</p></div>
    <div class="card"><h3>Ballaststoffziel</h3><div class="row"><input class="field num" id="st-fib" type="number" inputmode="numeric" value="${s.fiberTarget??30}" placeholder="aus"><span class="muted">g pro Tag</span></div><p class="hint">Die DGE empfiehlt Erwachsenen mindestens 30 g pro Tag. Leer lassen, um den Balken auszublenden.</p></div>
    <div class="card"><h3>Mikronährstoff-Tagesziele</h3><div class="vitset">${VITS.map(([k,l,u])=>`<label class="nf"><span>${l} (${u})</span><input class="field num" data-vt="${k}" type="number" inputmode="decimal" step="any" value="${s.vitTargets?.[k]??VIT_DEFAULT[k]}" placeholder="aus"></label>`).join("")}</div><p class="hint">Voreingestellt: DGE/ÖGE-Referenzwerte für erwachsene Männer (Zink bei mittlerer Phytatzufuhr). Feld leeren blendet den Balken aus.</p></div>
    <div class="card"><h3>Ernährungs-Schnitt</h3><label class="lbl" for="st-ts">Zählt ab</label><input class="field num" id="st-ts" type="date" value="${s.trackStart||"2026-10-19"}"><p class="hint">Durchschnitte nutzen nur abgeschlossene Tage ab diesem Datum. Der laufende Tag zählt erst ab morgen mit.</p></div>
    <div class="card"><h3>Ziel-Countdown</h3><div class="grid2"><div><label class="lbl" for="st-gd">Datum</label><input class="field num" id="st-gd" type="date" value="${s.goalDate||"2027-01-31"}"></div><div><label class="lbl" for="st-gl">Bezeichnung</label><input class="field" id="st-gl" value="${esc(s.goalLabel||"")}" placeholder="z. B. Ende Auslandssemester"></div></div>
      <div class="grid2"><div><label class="lbl" for="st-gd2">Danach</label><input class="field num" id="st-gd2" type="date" value="${s.goalNext?.date||""}"></div><div><label class="lbl" for="st-gl2">Bezeichnung</label><input class="field" id="st-gl2" value="${esc(s.goalNext?.label||"")}" placeholder="z. B. Praktikumsstart"></div></div><p class="hint">Ist das erste Ziel vorbei, zählt die Startseite automatisch zum zweiten.</p></div>
    <div class="card"><h3>Musik</h3>
      <label class="lbl" for="st-sp">Spotify-Playlist (Link)</label><input class="field" id="st-sp" value="${esc(s.playlistUrl||"")}" placeholder="https://open.spotify.com/playlist/…">
      <label class="lbl" for="st-sc">SoundCloud (Link zu Playlist oder Profil)</label><input class="field" id="st-sc" value="${esc(s.soundcloudUrl||"")}" placeholder="https://soundcloud.com/…">
      <p class="hint">In SoundCloud: Playlist öffnen → Teilen → Link kopieren → hier einfügen.</p>
      <label class="lbl" for="st-am">Beim Tipp auf „Starten“ automatisch öffnen</label>
      <select class="field" id="st-am">${[["soundcloud","SoundCloud"],["spotify","Spotify-Playlist"],["off","Nichts öffnen"]].map(([v,l])=>`<option value="${v}" ${(s.autoMusic||"soundcloud")===v?"selected":""}>${l}</option>`).join("")}</select></div>
    <div class="card"><h3>Erinnerungen</h3>
      <div class="row between"><div><div style="font-weight:600">Kreatin</div><div class="hint">nur wenn noch nicht abgehakt</div></div><div class="row"><input class="field num" id="st-kt" type="time" value="${rem.kreatin.time}" style="width:110px"><label class="switch"><input type="checkbox" id="st-ko" ${rem.kreatin.on?"checked":""}><span></span></label></div></div>
      <div class="row between"><div><div style="font-weight:600">Trainingstag</div><div class="hint">„Heute ist U1/U2 dran“</div></div><div class="row"><input class="field num" id="st-tt" type="time" value="${rem.training.time}" style="width:110px"><label class="switch"><input type="checkbox" id="st-to" ${rem.training.on?"checked":""}><span></span></label></div></div>
      <button class="btn block" id="st-push">Mitteilungen auf diesem iPhone erlauben</button>
      <p class="hint" id="st-pushmsg">Funktioniert nur, wenn Jarvis über „Zum Home-Bildschirm“ installiert ist.</p></div>
    <div class="card"><h3>Supplements</h3><p class="hint">Mit Nährstoff und Menge: Wenn du es unter „Heute“ abhakst, zählt die Menge bei den Mikronährstoffen mit. Vitamin D in µg (40 IE = 1 µg, 4000 IE = 100 µg).</p>
      <div id="supprows" style="display:flex;flex-direction:column;gap:8px">${s.supplements.map(n=>suppRow(n,s.suppNut?.[n])).join("")}</div>
      <button class="btn ghost sm" data-addsupp="1">${ICON.plus}Supplement</button></div>
    <div class="card"><h3>Trainingsplan</h3><p class="hint">Übung · Sätze · Wdh von · bis</p>
      ${["U1","U2"].map(u=>`<div class="lbl" style="margin-top:4px">${u}</div><div style="display:flex;flex-direction:column;gap:6px" id="plan-${u}">${planRows(u)}</div><button class="btn ghost sm" data-addex="${u}">${ICON.plus}Übung zu ${u}</button>`).join("")}
      <div class="row"><span class="lbl">Pause zwischen Sätzen</span><input class="field num" id="st-rest" type="number" inputmode="numeric" value="${s.restSeconds||150}" style="width:90px"><span class="muted">s</span></div></div>
    <button class="btn pri block" id="st-save">Speichern</button>
    <button class="btn ghost block" id="st-logout">Abmelden</button>`, sh=>{
      sh.addEventListener("click",e=>{
        if(e.target.closest("[data-close]")) closeSheet();
        const add=e.target.closest("[data-addex]"); if(add){ const u=add.dataset.addex; const box=sh.querySelector("#plan-"+u); const i=box.children.length;
          box.insertAdjacentHTML("beforeend",`<div class="planrow" data-u="${u}" data-i="${i}"><input class="field n" data-k="name" placeholder="Neue Übung"><input class="field num" data-k="sets" type="number" value="2"><input class="field num" data-k="lo" type="number" value="6"><input class="field num" data-k="hi" type="number" value="10"><button class="x" data-delex="${u}-${i}">×</button></div>`); }
        const del=e.target.closest("[data-delex]"); if(del) del.closest(".planrow").remove();
        if(e.target.closest("[data-addsupp]")) sh.querySelector("#supprows").insertAdjacentHTML("beforeend",suppRow());
        const ds=e.target.closest("[data-delsupp]"); if(ds) ds.closest(".supprow").remove();
      });
      sh.querySelector("#st-push").onclick=()=>enablePush(sh.querySelector("#st-pushmsg"));
      sh.querySelector("#st-logout").onclick=async()=>{ await sb?.auth.signOut(); session=null; closeSheet(); $("login").hidden=false; };
      sh.querySelector("#st-save").onclick=()=>{
        const n=structuredClone(settings);
        n.proteinTarget = +sh.querySelector("#st-prot").value || 0; n.fiberTarget = +sh.querySelector("#st-fib").value || 0;
        n.vitTargets=Object.fromEntries([...sh.querySelectorAll("[data-vt]")].map(i=>[i.dataset.vt,i.value===""?0:(+i.value.replace(",",".")||0)]));
        n.reminders={kreatin:{on:sh.querySelector("#st-ko").checked,time:sh.querySelector("#st-kt").value||"21:00"},training:{on:sh.querySelector("#st-to").checked,time:sh.querySelector("#st-tt").value||"17:00"}};
        n.supplements=[]; n.suppNut={};
        sh.querySelectorAll(".supprow").forEach(row=>{ const g=k=>row.querySelector(`[data-sk="${k}"]`).value; const name=g("name").trim(); if(!name||n.supplements.includes(name)) return;
          n.supplements.push(name); const k=g("nut"), a=+String(g("amt")).replace(",","."); if(k&&a>0) n.suppNut[name]={[k]:a}; });
        n.restSeconds=+sh.querySelector("#st-rest").value||150;
        const okUrl=(v,host)=>{ v=v.trim(); try{ const u=new URL(v); return u.protocol==="https:"&&u.hostname.endsWith(host)?v:""; }catch(_){ return ""; } };
        n.playlistUrl=okUrl(sh.querySelector("#st-sp").value,"spotify.com"); n.soundcloudUrl=okUrl(sh.querySelector("#st-sc").value,"soundcloud.com");
        n.autoMusic=sh.querySelector("#st-am").value; 
        n.trackStart=sh.querySelector("#st-ts").value||"2026-10-19"; n.goalDate=sh.querySelector("#st-gd").value||"2027-01-31"; n.goalLabel=sh.querySelector("#st-gl").value.trim();
        const g2=sh.querySelector("#st-gd2").value; if(g2) n.goalNext={date:g2,label:sh.querySelector("#st-gl2").value.trim()}; else delete n.goalNext;
        ["U1","U2"].forEach(u=>{ const old=settings.plan?.[u]||[];
          n.plan[u]=[...sh.querySelectorAll(`#plan-${u} .planrow`)].map(row=>{ const g=k=>row.querySelector(`[data-k="${k}"]`).value; const name=g("name").trim(); if(!name) return null;
            const prev=old.find(o=>o.name===name)||{}; const lo=Math.max(1,+g("lo")||6), hi=Math.max(lo,+g("hi")||lo);
            return {...prev,name,sets:Math.max(1,+g("sets")||2),reps:[lo,hi]}; }).filter(Boolean); });
        saveSettings(n); closeSheet(); toast("Gespeichert");
      };
    });
}

/* ---------------- push ---------------- */
const b64ToU8=s=>{ const p="=".repeat((4-s.length%4)%4), b=atob((s+p).replace(/-/g,"+").replace(/_/g,"/")); return Uint8Array.from([...b].map(c=>c.charCodeAt(0))); };
async function enablePush(msg){
  try{
    if(!("serviceWorker" in navigator)||!("PushManager" in window)){ msg.textContent="Mitteilungen gehen nur, wenn Jarvis über „Teilen → Zum Home-Bildschirm“ installiert ist und von dort geöffnet wird."; return; }
    const perm=await Notification.requestPermission(); if(perm!=="granted"){ msg.textContent="Mitteilungen wurden nicht erlaubt. Du kannst das in den iPhone-Einstellungen unter Mitteilungen → Jarvis ändern."; return; }
    const reg=await navigator.serviceWorker.ready;
    const sub=await reg.pushManager.subscribe({userVisibleOnly:true,applicationServerKey:b64ToU8(window.COACH_CONFIG.vapidPublic)});
    const j=sub.toJSON(); const {error}=await sb.from("push_subscriptions").upsert({endpoint:j.endpoint,sub:j});
    if(error) throw error;
    msg.textContent="Erledigt. Du bekommst die Erinnerungen zu den eingestellten Zeiten."; toast("Mitteilungen aktiviert"); pushNeed=false; return true;
  }catch(e){ msg.textContent="Aktivieren fehlgeschlagen. Öffne Jarvis vom Home-Bildschirm und versuch es noch einmal."; }
}

/* ---------------- start sequence (eigene Animation) ---------------- */
const BAT_PATH="M50 30 C47 30 46 27 45.5 22 L44 26 C40 24 36 23 32 23 C22 23 12 27 2 34 C8 36 12 40 14 46 C18 42 23 40 28 41 C31 42 34 46 36 52 C39 47 43 45 47 46 C48.5 50 49.3 54 50 58 C50.7 54 51.5 50 53 46 C57 45 61 47 64 52 C66 46 69 42 72 41 C77 40 82 42 86 46 C88 40 92 36 98 34 C88 27 78 23 68 23 C64 23 60 24 56 26 L54.5 22 C54 27 53 30 50 30 Z";
/* eigener Synth-Sound: Woosh + Einschlag + metallischer Nachklang.
   Wird einmal per OfflineAudioContext zu WAV gerendert und über <audio> abgespielt (zuverlässiger auf iOS). */
function synthStart(c,t0,dest){
  const out=c.createGain(); out.gain.value=0.9; const comp=c.createDynamicsCompressor(); comp.threshold.value=-14; comp.ratio.value=4; out.connect(comp); comp.connect(dest);
  const noiseBuf=sec=>{ const bf=c.createBuffer(1,Math.floor(c.sampleRate*sec),c.sampleRate), d=bf.getChannelData(0); for(let i=0;i<d.length;i++) d[i]=Math.random()*2-1; return bf; };
  const wn=c.createBufferSource(); wn.buffer=noiseBuf(0.8);
  const bp=c.createBiquadFilter(); bp.type="bandpass"; bp.Q.value=1.4;
  bp.frequency.setValueAtTime(300,t0); bp.frequency.exponentialRampToValueAtTime(2600,t0+0.42); bp.frequency.exponentialRampToValueAtTime(500,t0+0.72);
  const wg=c.createGain(); wg.gain.setValueAtTime(0.0001,t0); wg.gain.exponentialRampToValueAtTime(0.6,t0+0.38); wg.gain.exponentialRampToValueAtTime(0.0001,t0+0.75);
  const pan=c.createStereoPanner?c.createStereoPanner():null; wn.connect(bp); bp.connect(wg);
  if(pan){ pan.pan.setValueAtTime(-0.8,t0); pan.pan.linearRampToValueAtTime(0.8,t0+0.7); wg.connect(pan); pan.connect(out); } else wg.connect(out);
  wn.start(t0); wn.stop(t0+0.8);
  const hit=t0+0.62;
  const o=c.createOscillator(); o.type="sine"; o.frequency.setValueAtTime(95,hit); o.frequency.exponentialRampToValueAtTime(32,hit+0.9);
  const og=c.createGain(); og.gain.setValueAtTime(0.0001,hit); og.gain.exponentialRampToValueAtTime(1.0,hit+0.012); og.gain.exponentialRampToValueAtTime(0.0001,hit+1.3);
  o.connect(og); og.connect(out); o.start(hit); o.stop(hit+1.35);
  // Oberton, damit der Einschlag auch auf iPhone-Lautsprechern hörbar ist
  const o2=c.createOscillator(); o2.type="triangle"; o2.frequency.setValueAtTime(190,hit); o2.frequency.exponentialRampToValueAtTime(70,hit+0.5);
  const og2=c.createGain(); og2.gain.setValueAtTime(0.0001,hit); og2.gain.exponentialRampToValueAtTime(0.45,hit+0.01); og2.gain.exponentialRampToValueAtTime(0.0001,hit+0.6);
  o2.connect(og2); og2.connect(out); o2.start(hit); o2.stop(hit+0.65);
  const hn=c.createBufferSource(); hn.buffer=noiseBuf(0.5); const lp=c.createBiquadFilter(); lp.type="lowpass"; lp.frequency.setValueAtTime(1400,hit); lp.frequency.exponentialRampToValueAtTime(150,hit+0.4);
  const hg=c.createGain(); hg.gain.setValueAtTime(0.6,hit); hg.gain.exponentialRampToValueAtTime(0.0001,hit+0.45);
  hn.connect(lp); lp.connect(hg); hg.connect(out); hn.start(hit); hn.stop(hit+0.5);
  [1840,2770,3910].forEach((f,i)=>{ const m=c.createOscillator(); m.type="triangle"; m.frequency.setValueAtTime(f,hit+0.02); m.detune.value=(i-1)*12;
    const mg=c.createGain(); mg.gain.setValueAtTime(0.0001,hit+0.02); mg.gain.exponentialRampToValueAtTime(0.1/(i+1),hit+0.03); mg.gain.exponentialRampToValueAtTime(0.0001,hit+0.9+i*0.15);
    m.connect(mg); mg.connect(out); m.start(hit+0.02); m.stop(hit+1.3); });
}
function synthCeleb(c,t0,dest,big){
  const out=c.createGain(); out.gain.value=0.6; out.connect(dest);
  (big?[392,523.25,659.25,783.99]:[523.25,783.99]).forEach((f,i)=>{ const o=c.createOscillator(); o.type="triangle"; o.frequency.value=f;
    const g=c.createGain(), st=t0+i*0.08; g.gain.setValueAtTime(0.0001,st); g.gain.exponentialRampToValueAtTime(0.4,st+0.015); g.gain.exponentialRampToValueAtTime(0.0001,st+(big?0.9:0.5));
    o.connect(g); g.connect(out); o.start(st); o.stop(st+1); });
  if(big){ const o=c.createOscillator(); o.type="sine"; o.frequency.setValueAtTime(110,t0); o.frequency.exponentialRampToValueAtTime(45,t0+0.5);
    const g=c.createGain(); g.gain.setValueAtTime(0.8,t0); g.gain.exponentialRampToValueAtTime(0.0001,t0+0.6); o.connect(g); g.connect(out); o.start(t0); o.stop(t0+0.65); }
}
function toWav(buf){
  const ch=buf.numberOfChannels, len=buf.length, sr=buf.sampleRate, bytes=len*ch*2, ab=new ArrayBuffer(44+bytes), v=new DataView(ab);
  const ws=(o,str)=>{ for(let i=0;i<str.length;i++) v.setUint8(o+i,str.charCodeAt(i)); };
  ws(0,"RIFF"); v.setUint32(4,36+bytes,true); ws(8,"WAVE"); ws(12,"fmt "); v.setUint32(16,16,true); v.setUint16(20,1,true); v.setUint16(22,ch,true);
  v.setUint32(24,sr,true); v.setUint32(28,sr*ch*2,true); v.setUint16(32,ch*2,true); v.setUint16(34,16,true); ws(36,"data"); v.setUint32(40,bytes,true);
  const data=[...Array(ch)].map((_,k)=>buf.getChannelData(k)); let off=44;
  for(let i=0;i<len;i++) for(let k=0;k<ch;k++){ const x=Math.max(-1,Math.min(1,data[k][i])); v.setInt16(off,x<0?x*0x8000:x*0x7FFF,true); off+=2; }
  return URL.createObjectURL(new Blob([ab],{type:"audio/wav"}));
}
const SFX={};
/* iOS: "ambient" mischt sich mit Spotify/SoundCloud statt sie zu stoppen */
function audioAmbient(){ try{ if(navigator.audioSession) navigator.audioSession.type="ambient"; }catch(e){} }
let sfxReady=null;
function renderSfxOnce(){ if(!sfxReady){ audioAmbient(); sfxReady=renderSfx(); } return sfxReady; }
async function renderSfx(){
  try{
    const OAC=window.OfflineAudioContext||window.webkitOfflineAudioContext; if(!OAC) return;
    const mk=async(sec,fn)=>{ const c=new OAC(2,Math.floor(44100*sec),44100); fn(c,0,c.destination); return toWav(await c.startRendering()); };
    SFX.start=await mk(2.1,(c,t,d)=>synthStart(c,t,d));
    SFX.up=await mk(0.8,(c,t,d)=>synthCeleb(c,t,d,false));
    SFX.pr=await mk(1.3,(c,t,d)=>synthCeleb(c,t,d,true));
    Object.keys(SFX).forEach(k=>{ const a=new Audio(SFX[k]); a.preload="auto"; SFX[k+"El"]=a; });
  }catch(e){}
}
function playSfx(){} /* v41: App ist stumm */
let actx=null;
function playStartSound(){ playSfx("start"); }
function startSession(){
  const d=getDay(TODAY()); if(d.training.startedAt) return;
  d.training.startedAt=Date.now(); d.training.pausedMs=0; d.training.pausedAt=null; if(!d.training.type) d.training.type=unit||nextDue().unit; if(!d.training.start) d.training.start=nowTime();
  saveDay(d);
}
function startSequence(){
  playStartSound(); startSession();
  const reduce=window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const due=nextDue(); const u=due.unit==="Pause"?(due.last?.training?.type==="U1"?"U2":"U1"):due.unit;
  const ov=document.createElement("div"); ov.className="ignite"+(reduce?" reduce":"");
  ov.innerHTML=`<div class="ig-flash"></div><img class="ig-logo" src="icon-512.png?v=8" alt="" aria-hidden="true">
    <div class="ig-text"><span>Mission</span><b>${esc(u)}</b><i></i></div>`;
  document.body.appendChild(ov);
  try{ navigator.vibrate&&navigator.vibrate([30,40,60]); }catch(e){}
  setTimeout(()=>{ tab="training"; render(); window.scrollTo(0,0); try{localStorage.setItem("jv-tab",tab);}catch(e){} }, reduce?100:900);
  setTimeout(()=>autoOpenMusic(), reduce?150:950);
  setTimeout(()=>ov.classList.add("out"), reduce?200:1250);
  setTimeout(()=>ov.remove(), reduce?500:1800);
}

/* ---------------- Jarvis, das Fledermaus-Maskottchen ---------------- */
const CHAT_URL="https://claude.ai/artifact/E6ZAsUptXQd5cy6c6EzcQT";
let batN=0;
function batSVG(mood="neutral",size=110){
  batN++;
  const h=Math.round(size*796/896);
  const fx=mood==="excited"?`<svg class="spark" viewBox="0 0 100 100" aria-hidden="true"><path d="M10 8 l2.6 6.5 l6.5 2.6 l-6.5 2.6 l-2.6 6.5 l-2.6 -6.5 l-6.5 -2.6 l6.5 -2.6z" fill="#FFD84A"/><path d="M90 20 l1.8 4.5 l4.5 1.8 l-4.5 1.8 l-1.8 4.5 l-1.8 -4.5 l-4.5 -1.8 l4.5 -1.8z" fill="#FFD84A"/></svg>`
          :mood==="sleepy"?`<span class="zz">z</span><span class="zz z2">z</span>`:"";
  return `<div class="bat3 ${mood}" style="width:${size}px;height:${h}px" aria-hidden="true">
  <i class="shadow"></i><i class="perch"></i>
  <div class="hang"><div class="all">
    <img class="wl" src="jv-wl.webp" alt="" draggable="false" style="left:0;top:44.85%;width:35.94%">
    <img class="wr" src="jv-wr.webp" alt="" draggable="false" style="left:59.82%;top:56.41%;width:40.18%">
    <img class="bd" src="jv-body.webp" alt="" draggable="false" style="left:23.1%;top:5.9%;width:63.28%">
  </div></div>${fx}
</div>`;
}
function jarvisState(){
  const t=TODAY(), d=getDay(t), due=nextDue(), st=sessionState(), h=new Date().getHours();
  const trained=(d.training.sets||[]).some(x=>(x.detail||[]).length), tot=totals(d), pt=+settings.proteinTarget||0;
  const kre=settings.supplements.find(x=>/kreatin/i.test(x)), kreDone=kre&&d.supps?.[kre];
  const pick=a=>a[(new Date().getDate()+h)%a.length];
  if(st&&!st.end) return {mood:"excited",line:pick(["Wir sind drin. Jeder Satz zählt!","Ich schau zu. Mach mich stolz!","Fokus. Saubere Wiederholungen, keine Ausreden."])};
  if(trained) return {mood:"happy",line:pick([`Stark, ${d.training.type||"Training"} ist erledigt! Jetzt Eiweiß und Schlaf.`, "Du warst trainieren. Ich bin richtig stolz.", "Erledigt! Deine Schultern danken dir."])+(pt&&tot.protein<pt?` Noch ${r(pt-tot.protein)} g Eiweiß.`:"")};
  if(due.unit==="Pause") return {mood:"sleepy",line:h>=21?"Pausentag. Früh ins Bett, morgen wird’s ernst.":"Heute ist Pause. Erholung gehört zum Plan."+(kre&&!kreDone?" Kreatin trotzdem nehmen!":"")};
  if(h>=17) return {mood:"sad",line:pick([`Du warst heute noch nicht trainieren… ${due.unit} wartet auf dich.`,`Es wird dunkel und ${due.unit} ist noch offen. Ich bin ein bisschen traurig.`,"Kein Training heute? Komm schon, ich glaub an dich."])};
  if(kre&&!kreDone&&h>=20) return {mood:"neutral",line:"Kreatin nicht vergessen!"};
  return {mood:"neutral",line:pick([`Heute ist ${due.unit} dran. Sag Bescheid, wenn’s losgeht.`,`Guten Tag! ${due.unit} steht an.`,`Bereit für ${due.unit}? Ich bin es.`])};
}
function jarvisCard(){
  const j=jarvisState();
  return `<section class="card jcard" data-act="jarvis">
    <div class="jav"><img class="cb-logo" src="icon-512.png?v=8" alt=""></div>
    <div class="jbub"><div class="lbl">Jarvis</div><p>${esc(j.line)}</p>
      <a class="btn sm" href="${CHAT_URL}" target="_blank" rel="noopener" data-noprop="1">💬 Mit Jarvis reden</a></div>
  </section>`;
}
function jarvisSay(){
  const j=jarvisState(), el=document.querySelector(".hjar .jav"); if(!el) return;
  el.innerHTML=batSVG(j.mood==="sad"?"sad":"excited",118); el.classList.remove("poke"); void el.offsetWidth; el.classList.add("poke");
  const lines={sad:["Hey! Nicht pieksen, lieber trainieren!","Ich werd erst glücklich, wenn du gehst."],happy:["Hehe. Gut gemacht heute!","Noch ein Shake und ich bin komplett zufrieden."],excited:["Weiter! Nächster Satz!","Pause vorbei? Dann los!"],sleepy:["Zzz… Pausentag… lass mich schlafen."],neutral:["Ich bin Jarvis, dein Trainingsbegleiter.","Tipp auf Starten und ich flieg mit."]}[j.mood]||["Hi!"];
  const p=$("jline"); if(p) p.textContent=lines[Math.floor(Math.random()*lines.length)];
  setTimeout(()=>{ const e2=document.querySelector(".hjar .jav"); if(e2) e2.innerHTML=batSVG(jarvisState().mood,118); },1600);
}

/* ---------------- Jarvis fliegt herum ---------------- */
let flying=false, lastFly=0;
function flyby(force){
  if(flying || settings.jarvisFly===false) return; if(window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  if(!force && Date.now()-lastFly<45000) return; if($("sheethost").innerHTML) return; if(tab==="training"||(sessionState()&&!sessionState().end)) return;
  flying=true; lastFly=Date.now();
  const W=innerWidth, H=innerHeight, fromLeft=Math.random()<.5, y0=H*(.2+Math.random()*.45), y1=H*(.15+Math.random()*.5);
  const el=document.createElement("div"); el.className="flyer"; el.innerHTML=batSVG(jarvisState().mood==="sad"?"neutral":"excited",64);
  document.body.appendChild(el);
  const x0=fromLeft?-80:W+10, x1=fromLeft?W+10:-80, dur=3200+Math.random()*1200, t0=performance.now();
  el.style.setProperty("--flip",fromLeft?"1":"-1");
  el.onclick=()=>{ toast(["Huiii!","Ich pass auf dich auf.","Nicht fangen, trainieren!","Jarvis, auf Patrouille."][Math.floor(Math.random()*4)]); };
  const step=now=>{ const k=Math.min(1,(now-t0)/dur), e=k<.5?2*k*k:1-Math.pow(-2*k+2,2)/2;
    const x=x0+(x1-x0)*e, y=y0+(y1-y0)*k+Math.sin(k*Math.PI*3)*28;
    el.style.transform=`translate(${x}px,${y}px) scaleX(var(--flip)) rotate(${Math.cos(k*Math.PI*3)*8}deg)`;
    if(k<1) requestAnimationFrame(step); else { el.remove(); flying=false; } };
  requestAnimationFrame(step);
}
/* Klickgefühl: Knopf gibt schon beim Berühren nach, bleibt mind. 90 ms unten, federt dann zurück */
{ const SEL="button,a.btn,label.btn,summary,.nrow,[data-edit-meal],.pill"; let el=null,t0=0;
  const up=()=>{ if(!el) return; const x=el; el=null; setTimeout(()=>x.classList.remove("dn"),Math.max(0,90-(performance.now()-t0))); };
  document.addEventListener("pointerdown",e=>{ const b=e.target.closest?.(SEL); if(!b||b.disabled) return; up(); el=b; t0=performance.now(); b.classList.add("dn"); },{passive:true});
  ["pointerup","pointercancel"].forEach(n=>document.addEventListener(n,up,{passive:true}));
  document.addEventListener("pointermove",e=>{ if(!el) return; const q=el.getBoundingClientRect(),m=24; if(e.clientX<q.left-m||e.clientX>q.right+m||e.clientY<q.top-m||e.clientY>q.bottom+m) up(); },{passive:true});
  const N=40,z=.6,w=11,P=[]; for(let i=0;i<=N;i++){ const t=i/N,d=w*Math.sqrt(1-z*z); P.push((1-Math.exp(-z*w*t)*(Math.cos(d*t)+z*w/d*Math.sin(d*t))).toFixed(3)); }
  const c=`linear(${P.join(",")})`; if(window.CSS?.supports("transition-timing-function",c)) document.documentElement.style.setProperty("--spring",c); }
document.addEventListener("touchstart",()=>{},{passive:true}); /* iOS: :active-Zustände aktivieren */
/* Maskottchen-Flüge entfernt (v28) */

/* ---------------- Steigerungs-Animation ---------------- */
function celebrateSound(big){ playSfx(big?"pr":"up"); }
function celebrate(type,big,sub){
  const reduce=window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  document.querySelectorAll(".celeb").forEach(x=>x.remove());
  const el=document.createElement("div"); el.className=`celeb ${type}${reduce?" reduce":""}`; el.setAttribute("role","status");
  const sparks=reduce?"":[...Array(type==="pr"?18:10)].map((_,k)=>{ const a=(k/(type==="pr"?18:10))*Math.PI*2, dist=90+Math.random()*70; return `<i style="--x:${Math.cos(a)*dist}px;--y:${Math.sin(a)*dist}px;--d:${(Math.random()*0.15).toFixed(2)}s"></i>`; }).join("");
  el.innerHTML=`<div class="cb-ring"></div><div class="cb-sparks">${sparks}</div><div class="cb-box"><div class="cb-jarvis"><img class="cb-logo" src="icon-512.png?v=8" alt=""><div class="cb-say">${type==="pr"?"Unglaublich!":"Steigerung!"}</div></div><b>${esc(big)}</b><span>${esc(sub)}</span></div>`;
  document.body.appendChild(el);
  celebrateSound(type==="pr");
  try{ navigator.vibrate&&navigator.vibrate(type==="pr"?[40,60,40,60,120]:[50,40,50]); }catch(e){}
  setTimeout(()=>el.classList.add("out"), type==="pr"?1700:1100);
  setTimeout(()=>el.remove(), type==="pr"?2200:1500);
}

/* ---------------- Workout-Timer ---------------- */
const fmtDur=ms=>{ const s=Math.max(0,Math.floor(ms/1000)), h=Math.floor(s/3600), m=Math.floor(s%3600/60), x=s%60; return (h?h+":"+String(m).padStart(2,"0"):m)+":"+String(x).padStart(2,"0"); };
function sessionState(){ const tr=days.get(TODAY())?.training; return tr?.startedAt ? {start:tr.startedAt,end:null,paused:tr.pausedAt||null,pausedMs:tr.pausedMs||0} : null; }
function elapsed(st){ if(!st) return 0; const now=st.end||Date.now(); return now-st.start-(st.pausedMs||0)-(st.paused&&!st.end?now-st.paused:0); }
setInterval(()=>{
  const st=sessionState(), pill=$("sesspill");
  const running=st&&!st.end;
  document.querySelectorAll(".sess-time").forEach(e=>e.textContent=fmtDur(elapsed(st)));
  if(pill){ pill.hidden=!(running && tab!=="training"); if(running){ $("sesspilltime").textContent=fmtDur(elapsed(st)); pill.classList.toggle("paused",!!st.paused); } }
},1000);
function workoutStats(d){
  const sets=d.training.sets||[]; let n=0, vol=0, ups=0, prs=0;
  sets.forEach(s=>{ const h=history(s.name).filter(x=>x.date<d.date), last=h[h.length-1], best=bestEver(h);
    (s.detail||[]).forEach((x,i)=>{ n++; vol+=(x.kg||0)*x.reps; const pv=last?.detail?.[i]; if(best&&better(x,best)) prs++; else if(pv&&better(x,pv)) ups++; }); });
  return {n,vol,ups,prs,ex:sets.filter(s=>(s.detail||[]).length).length};
}
function endSession(){
  const d=getDay(TODAY()); const tr=d.training; if(!tr.startedAt) return;
  const now=Date.now(); const pm=(tr.pausedMs||0)+(tr.pausedAt?now-tr.pausedAt:0);
  const mins=Math.max(1,Math.round((now-tr.startedAt-pm)/60000));
  tr.sessions=[...(tr.sessions||[]),{startedAt:tr.startedAt,endedAt:now,pausedMs:pm,minutes:mins}];
  tr.minutes=tr.sessions.reduce((a,x)=>a+(x.minutes||0),0);
  delete tr.startedAt; delete tr.endedAt; delete tr.pausedAt; delete tr.pausedMs;   // Timer zurück auf 0:00
  saveDay(d); stopTimer();
  const w=workoutStats(d);
  openSheet(`<div class="summary"><div class="lbl">Mission abgeschlossen</div><h2 style="font-size:2rem">${esc(d.training.type||"Training")}</h2>
    <div class="stats" style="margin-top:6px">
      <div class="stat"><span class="lbl">Dauer</span><b class="num">${mins}</b><span class="d muted">min</span></div>
      <div class="stat"><span class="lbl">Sätze</span><b class="num">${w.n}</b><span class="d muted">${w.ex} Übungen</span></div>
      <div class="stat"><span class="lbl">Volumen</span><b class="num">${w.vol>=1000?de(w.vol/1000)+"k":r(w.vol)}</b><span class="d muted">kg × Wdh</span></div>
      <div class="stat"><span class="lbl">Steigerungen</span><b class="num" style="color:var(--good)">${w.ups}</b><span class="d muted">vs. letztes Mal</span></div>
      <div class="stat"><span class="lbl">Bestwerte</span><b class="num" style="color:var(--pr)">${w.prs}</b><span class="d muted">neu</span></div>
      <div class="stat"><span class="lbl">Start</span><b class="num" style="font-size:1.3rem">${esc(d.training.start||"–")}</b><span class="d muted">Uhr</span></div>
    </div>
    <button class="btn pri block" data-close style="margin-top:12px">Fertig</button></div>`, sh=>sh.addEventListener("click",e=>{ if(e.target.closest("[data-close]")) closeSheet(); }));
  if(w.prs) setTimeout(()=>celebrate("pr",`${w.prs} Bestwert${w.prs>1?"e":""}`,"heute geknackt"),350);
}

/* ---------------- auto music on start ---------------- */
function autoOpenMusic(){
  const m=settings.autoMusic||"soundcloud"; if(m==="off") return;
  const url = m==="spotify" ? settings.playlistUrl : (settings.soundcloudUrl || "https://soundcloud.com/");
  if(!url) return;
  // muss synchron im Tipp passieren, sonst blockiert iOS das Öffnen
  const a=document.createElement("a"); a.href=url; a.target="_blank"; a.rel="noopener"; document.body.appendChild(a); a.click(); a.remove();
}

/* ---------------- rest timer ---------------- */
/* zählt gegen eine feste Endzeit: läuft auch richtig weiter, wenn iOS die App zwischendurch einfriert oder neu lädt */
let tInt=null, tEnd=0, tHide=null, wake=null;
async function keepAwake(on){ try{ if(on){ if(!wake&&navigator.wakeLock&&document.visibilityState==="visible"){ const w=await navigator.wakeLock.request("screen"); if(!tInt){ w.release(); return; } wake=w; w.addEventListener("release",()=>{ if(wake===w) wake=null; }); } } else if(wake){ const w=wake; wake=null; await w.release(); } }catch(e){} }
function stopTimer(){ clearInterval(tInt); clearTimeout(tHide); tInt=null; tEnd=0; $("timer").hidden=true; try{localStorage.removeItem("jv-rest");}catch(e){} keepAwake(false); }
function runTimer(end){ clearInterval(tInt); clearTimeout(tHide); tEnd=end; LS.set("jv-rest",end); $("timer").hidden=false; tInt=setInterval(tick,250); keepAwake(true); tick(); }
function startTimer(){ runTimer(Date.now()+(+settings.restSeconds||150)*1000); }
function tick(){ if(!tEnd) return; const left=Math.ceil((tEnd-Date.now())/1000), txt=$("timertxt");
  if(left>0){ txt.textContent=`Pause ${mmss(left)}`; return; }
  const late=-left; txt.textContent=late>=5?`Pause vorbei seit ${mmss(late)}`:"Nächster Satz!";
  if(tInt){ clearInterval(tInt); tInt=null; try{localStorage.removeItem("jv-rest");}catch(e){} keepAwake(false); if(late<5){ playSfx("up"); try{navigator.vibrate&&navigator.vibrate([200,100,200]);}catch(e){} } tHide=setTimeout(()=>{ if(!tInt) stopTimer(); },6000); } }
document.addEventListener("visibilitychange",()=>{ if(document.visibilityState==="visible"&&tInt){ tick(); if(tInt) keepAwake(true); } });
$("sesspill").onclick=()=>{ tab="training"; render(); window.scrollTo(0,0); };
$("timerstop").onclick=stopTimer;
$("timerplus").onclick=()=>runTimer(Math.max(tEnd,Date.now())+30000);
{ const e=+LS.get("jv-rest"); if(e&&e>Date.now()&&e<Date.now()+36e5) runTimer(e); }

/* ---------------- events ---------------- */
document.querySelector("nav.tabs").onclick=e=>{ const b=e.target.closest("[data-tab]"); if(b){ tab=b.dataset.tab; if(tab!=="heute"&&tab!=="koerper") cur=TODAY(); if(tab!=="notizen") noteQ=""; render(); window.scrollTo(0,0); try{localStorage.setItem("jv-tab",tab);}catch(e){} } };
$("prev").onclick=()=>{cur=shift(cur,-1);render();};
$("next").onclick=()=>{cur=shift(cur,1);render();};
$("today").onclick=()=>{cur=TODAY();render();};
$("opensettings").onclick=settingsSheet;

$("view").addEventListener("click",e=>{
  const t=e.target;
  const go=t.closest("[data-go]"); if(go){ if(go.dataset.go==="training") return startSequence(); tab=go.dataset.go; render(); window.scrollTo(0,0); return; }
  if(t.closest("[data-act=music]")){ e.preventDefault(); return openSheet(`<div class="row between"><h2>Musik</h2><button class="x" data-close>×</button></div>
    <a class="btn pri block" href="${esc(settings.playlistUrl)}" target="_blank" rel="noopener">${ICON.music}Spotify-Playlist</a>
    <a class="btn block" href="${esc(settings.soundcloudUrl)}" target="_blank" rel="noopener">${ICON.music}SoundCloud</a>`, sh=>sh.addEventListener("click",ev=>{ if(ev.target.closest("[data-close]")||ev.target.closest("a")) closeSheet(); })); }
  if(t.closest("[data-act=yr-open]")) return yearShow();
  if(t.closest("[data-act=burn]")) return burnSheet();
  if(t.closest("[data-act=wk-open]")){ LS.set("jv-wkseen",monday(TODAY())); weekOff=0; tab="fortschritt"; render(); $("weekcard")?.scrollIntoView({block:"start"}); return; }
  const wn=t.closest("[data-week]"); if(wn){ weekOff+=+wn.dataset.week; render(); return; }
  if(t.closest("[data-act=goal-set]")) return settingsSheet();
  if(t.closest("[data-act=wq-skip]")){ LS.set("jv-wskip",TODAY()); render(); return; }
  if(t.closest("[data-act=wq-save]")){ const i=$("wq-kg"); if(!saveWeight(i.value)) i.focus(); return; }
  if(t.closest("[data-act=push-skip]")){ LS.set("jv-pushskip",shift(TODAY(),14)); render(); return; }
  if(t.closest("[data-act=push-on]")){ enablePush($("pushmsg")).then(ok=>{ if(ok) render(); }); return; }
  if(t.closest("[data-act=lotse]")) return lotseSheet();
  const xl=t.closest("[data-exgo]"); if(xl){ openEx=xl.dataset.exgo; render(); const c=document.querySelector("#view .ubar"); if(c&&c.getBoundingClientRect().top<0) c.scrollIntoView({block:"start"}); return; }
  if(t.closest("[data-act=addfood]")) return foodSheet("suche");
  if(t.closest("[data-act=photofood]")) return foodSheet("foto");
  const q=t.closest("[data-quick]"); if(q){
    const favs=settings.favorites||[]; const recent=[]; const seen=new Set();
    sorted().reverse().forEach(day=>(day.meals||[]).forEach(m=>{ if(!seen.has(m.name)&&recent.length<8){seen.add(m.name);recent.push(m);} }));
    const quick=[...favs,...recent.filter(m=>!favs.some(f=>f.name===m.name))].slice(0,10); addMeal(quick[+q.dataset.quick]); return; }
  const em=t.closest("[data-edit-meal]"); if(em){ mealSheet(+em.dataset.editMeal); return; }
  const dm=t.closest("[data-del-meal]"); if(dm){ const d=getDay(cur); d.meals.splice(+dm.dataset.delMeal,1); saveDay(d); return; }
  const fv=t.closest("[data-fav]"); if(fv){ const d=getDay(cur); const m=d.meals[+fv.dataset.fav]; const s=structuredClone(settings); s.favorites=s.favorites||[];
    const i=s.favorites.findIndex(f=>f.name===m.name); if(i>=0){ s.favorites.splice(i,1); toast("Aus Favoriten entfernt"); } else { s.favorites.push({name:m.name,kcal:m.kcal,carbs:m.carbs,protein:m.protein,fat:m.fat,...(m.fiber!=null?{fiber:m.fiber}:{}),...(hasVit(mealVit(m))?{vit:mealVit(m)}:{})}); toast("Als Favorit gespeichert"); } saveSettings(s); return; }
  const sp=t.closest("[data-supp]"); if(sp){ const d=getDay(cur); const k=sp.dataset.supp; d.supps[k]=!d.supps[k]; saveDay(d); return; }
  const un=t.closest("[data-unit]"); if(un){ unit=un.dataset.unit; unitManual=true; openEx=null; render(); return; }
  const ok=t.closest("[data-set]"); if(ok){ logSet(ok.dataset.set); return; }
  const as=t.closest("[data-addset]"); if(as){ const name=as.closest("[data-ex]").dataset.ex; extraRows[name]=(extraRows[name]||0)+1; render(); return; }
  const ex=t.closest("[data-ex-sel]"); if(ex){ selEx=ex.dataset.exSel; render(); return; }
  if(t.closest("[data-noprop]")) return;
  if(t.closest("[data-act=jarvis]")){ jarvisSay(); return; }
  if(t.closest("[data-act=sess-start]")){ playStartSound(); startSession(); return; }
  if(t.closest("[data-act=sess-pause]")){ const d=getDay(TODAY()); const tr=d.training; if(!tr.startedAt) return;
    if(tr.pausedAt){ tr.pausedMs=(tr.pausedMs||0)+(Date.now()-tr.pausedAt); tr.pausedAt=null; } else tr.pausedAt=Date.now(); saveDay(d); return; }
  const rd=t.closest("[data-act=reset-day]"); if(rd){ if(!rd.dataset.armed){ rd.dataset.armed="1"; rd.textContent="Alle heutigen Sätze löschen? Nochmal tippen"; rd.classList.add("warn"); setTimeout(()=>{ if(document.body.contains(rd)){ delete rd.dataset.armed; rd.textContent="Training zurücksetzen"; rd.classList.remove("warn"); } },3500); return; }
    const d=getDay(TODAY()); d.training={type:"",sets:[]}; Object.keys(extraRows).forEach(k=>delete extraRows[k]); unitManual=false; saveDay(d); toast("Training zurückgesetzt"); return; }
  const se=t.closest("[data-act=sess-end]"); if(se){ if(!se.dataset.armed){ se.dataset.armed="1"; se.textContent="Sicher?"; se.classList.add("pri"); setTimeout(()=>{ if(document.body.contains(se)){ delete se.dataset.armed; se.textContent="Beenden"; se.classList.remove("pri"); } },3000); return; } endSession(); return; }
  const ms=t.closest("[data-meas-sel]"); if(ms){ selMeas=ms.dataset.measSel; render(); return; }
  if(t.closest("[data-act=nq-save]")){ const v=$("nq-text").value; if(!v.trim()) return; const lines=v.trim().split("\n"); const n={id:nid(),title:lines.length>1?lines[0].slice(0,80):"",text:lines.length>1?lines.slice(1).join("\n"):v.trim(),color:"",pinned:false,created:Date.now()}; if(noteFolder&&noteFolder!=="_none") n.folder=noteFolder; saveNote(n); render(); toast("Notiz gespeichert"); return; }
  const nfo=t.closest("[data-nfold]"); if(nfo){ noteFolder=nfo.dataset.nfold; noteQ=""; render(); window.scrollTo(0,0); return; }
  if(t.closest("[data-act=nf-back]")){ noteFolder=null; render(); window.scrollTo(0,0); return; }
  if(t.closest("[data-act=nf-addfolder]")){ folderSheet(null); return; }
  if(t.closest("[data-act=nf-edit]")){ folderSheet(noteFolder); return; }
  if(t.closest("[data-act=nf-newnote]")){ const n={id:nid(),title:"",text:"",color:"",pinned:false,created:Date.now()}; if(noteFolder&&noteFolder!=="_none") n.folder=noteFolder; notes.set(n.id,n); noteEditor(n.id); return; }
  const tp=t.closest("[data-tpl]"); if(tp){ const base=TPL[tp.dataset.tpl](); const n={id:nid(),color:"",pinned:false,created:Date.now(),...base}; if(noteFolder&&noteFolder!=="_none") n.folder=noteFolder; saveNote(n); render(); noteEditor(n.id); return; }
  const nt=t.closest("[data-ntag]"); if(nt){ noteTag=nt.dataset.ntag; render(); return; }
  const ck=t.closest(".note [data-cki]"); if(ck){ e.stopPropagation(); const card=ck.closest("[data-note]"); const n=structuredClone(notes.get(card.dataset.note)); const L=n.text.split("\n"); const i=+ck.dataset.cki;
    L[i]=/\[( )\]/.test(L[i])?L[i].replace("[ ]","[x]"):L[i].replace(/\[[xX]\]/,"[ ]"); n.text=L.join("\n"); saveNote(n); render(); return; }
  const no=t.closest("[data-note]"); if(no){ noteEditor(no.dataset.note); return; }
});
$("view").addEventListener("submit",e=>{
  if(e.target.dataset.form==="free"){ e.preventDefault(); const n=$("free-name").value.trim(); if(!n) return; const d=getDay(TODAY()); if(!d.training.type) d.training.type=unit;
    if(!d.training.sets.find(x=>x.name===n)) d.training.sets.push({name:n,sets:"",kg:null,detail:[]}); openEx=n; $("free-name").value=""; $("free-name").blur(); saveDay(d); }
});
$("view").addEventListener("input",e=>{ if(e.target.tagName==="INPUT") e.target.dataset.dirty="1";
  if(e.target.id==="note-q"){ noteQ=e.target.value; const pos=e.target.selectionStart; render(); const q=$("note-q"); if(q){ q.focus(); q.setSelectionRange(pos,pos);} } });
$("view").addEventListener("change",e=>{
  if(e.target.id==="w-kg"){ const d=getDay(cur); d.weight=e.target.value===""?null:+e.target.value; saveDay(d); toast("Gespeichert"); }
  const mk=e.target.dataset?.meas; if(mk){ const d=getDay(cur); const v=e.target.value===""?null:+e.target.value; if(mk==="waist") d.waist=v; else { d.measures=d.measures||{}; d.measures[mk]=v; } saveDay(d); toast("Gespeichert"); }
  if(e.target.id==="photo-in" && e.target.files[0]) uploadPhoto(e.target.files[0]);
});
function logSet(key){
  const [idx,i]=key.split("-").map(Number); const card=document.querySelector(`[data-idx="${idx}"]`); const name=card.dataset.ex;
  const d=getDay(TODAY()); if(!d.training.type) d.training.type=unit; if(!d.training.start) d.training.start=nowTime(); if(!d.training.startedAt) d.training.startedAt=Date.now(); if(d.training.pausedAt){ d.training.pausedMs=(d.training.pausedMs||0)+(Date.now()-d.training.pausedAt); d.training.pausedAt=null; }
  let s=d.training.sets.find(x=>x.name===name); if(!s){ s={name,sets:"",kg:null,detail:[]}; d.training.sets.push(s); } s.detail=s.detail||[];
  if(s.detail[i]){ s.detail.splice(i,1); }
  else {
    const kgRaw=$(`kg-${idx}-${i}`).value, rpEl=$(`rp-${idx}-${i}`); const reps=+rpEl.value || +rpEl.placeholder;
    if(!reps){ toast("Trag die Wiederholungen ein"); return; }
    const kg=kgRaw===""?null:+kgRaw;
    const h=history(name).filter(x=>x.date<TODAY()); const allBest=bestEver(h); const prev=h[h.length-1]?.detail?.[i];
    s.detail.push({kg,reps});
    const short=name.replace(/ \(.*\)/,"");
    if(allBest && better({kg,reps},allBest)) celebrate("pr","Neuer Bestwert",`${short} · ${fmtSet({kg,reps})}`);
    else if(prev && better({kg,reps},prev)){ const dk=(kg||0)-(prev.kg||0); celebrate("up", dk>0?`+${de(dk)} kg`:`+${reps-prev.reps} Wdh`, `${short} · vs. letztes Mal`); }
    startTimer();
  }
  openEx=name;
  if(!s.detail.length) d.training.sets=d.training.sets.filter(x=>x!==s); else { s.sets=s.detail.map(x=>x.reps).join(" · "); s.kg=Math.max(0,...s.detail.map(x=>x.kg||0))||null; }
  saveDay(d);
}

/* ---------------- boot ---------------- */
try{ const t=localStorage.getItem("jv-tab"); if(["heute","training","fortschritt","koerper","notizen"].includes(t)) tab=t; }catch(e){}
const cached=LS.get("jv-cache");
if(cached){ settings={...DEFAULT_SETTINGS,...(cached.settings||{})}; (cached.days||[]).forEach(d=>days.set(d.date,d)); reports=cached.reports||[]; (cached.notes||[]).forEach(n=>notes.set(n.id,n)); }
render();
audioAmbient();

if("serviceWorker" in navigator){ navigator.serviceWorker.register("sw.js",{updateViaCache:"none"}).then(r=>r.update()).catch(()=>{});
  let reloaded=false; navigator.serviceWorker.addEventListener("controllerchange",()=>{ if(!reloaded){ reloaded=true; location.reload(); } }); }

const cfg=window.COACH_CONFIG||{};
if(!window.supabase||!cfg.url){ setStatus("Offline-Modus"); return; }
sb=window.supabase.createClient(cfg.url,cfg.anonKey,{auth:{persistSession:true,autoRefreshToken:true}});
async function loadAll(){
  const [s,d,rp,nt]=await Promise.all([ sb.from("settings").select("data").eq("id","main").maybeSingle(), sb.from("days").select("id,data").order("id",{ascending:false}).limit(500), sb.from("reports").select("id,data").order("id",{ascending:false}).limit(8), sb.from("notes").select("id,data").limit(1000) ]);
  if(s.error||d.error){ setStatus("Laden fehlgeschlagen – zeige gespeicherte Daten"); return; }
  if(s.data) settings={...DEFAULT_SETTINGS,...s.data.data};
  days.clear(); d.data.forEach(row=>days.set(row.id,row.data)); reports=rp.data||[];
  if(!nt.error){ notes.clear(); (nt.data||[]).forEach(row=>notes.set(row.id,row.data)); }
  Object.entries(pending).forEach(([p,v])=>{ if(p.startsWith("days/")) days.set(v.date,v); else if(p==="settings/main") settings=v; else if(p.startsWith("notes/")){ const id=p.slice(6); if(v===null) notes.delete(id); else notes.set(id,v); } });
  cacheAll(); render(); setStatus("Synchronisiert");
}
function subscribe(){
  sb.channel("jarvis").on("postgres_changes",{event:"*",schema:"public",table:"days"},p=>{ const row=p.new; if(row?.id&&!pending["days/"+row.id]){ days.set(row.id,row.data); cacheAll(); render(); } })
    .on("postgres_changes",{event:"*",schema:"public",table:"settings"},p=>{ if(p.new?.id==="main"&&!pending["settings/main"]){ settings={...DEFAULT_SETTINGS,...p.new.data}; cacheAll(); render(); } })
    .on("postgres_changes",{event:"*",schema:"public",table:"reports"},()=>loadAll())
    .on("postgres_changes",{event:"*",schema:"public",table:"notes"},p=>{ if(p.eventType==="DELETE"){ if(p.old?.id&&!pending["notes/"+p.old.id]){ notes.delete(p.old.id); cacheAll(); if(tab==="notizen"&&!$("sheethost").innerHTML) render(); } return; }
      const row=p.new; if(row?.id&&!pending["notes/"+row.id]){ notes.set(row.id,row.data); cacheAll(); if(tab==="notizen"&&!$("sheethost").innerHTML) render(); } }).subscribe();
}
async function start(){ await flush(); await loadAll(); subscribe(); checkPush();
  const q=new URLSearchParams(location.search).get("n"); if(q){ history_clean(); onNotif(q); } }
function history_clean(){ try{ window.history.replaceState(null,"",location.pathname); }catch(e){} }
navigator.serviceWorker?.addEventListener("message",e=>{ if(e.data?.notif&&session) loadAll().then(()=>onNotif(e.data.notif)); });
({data:{session}}=await sb.auth.getSession());
if(session) start(); else { $("login").hidden=false; setStatus("Bitte anmelden"); }
$("loginform").onsubmit=async e=>{ e.preventDefault(); $("loginerr").textContent="";
  const {data,error}=await sb.auth.signInWithPassword({email:$("li-mail").value.trim(),password:$("li-pw").value});
  if(error){ $("loginerr").textContent="Anmeldung fehlgeschlagen. Prüfe E-Mail und Passwort."; return; }
  session=data.session; $("login").hidden=true; start(); };
window.addEventListener("online",()=>{flush();loadAll();});
document.addEventListener("visibilitychange",()=>{ if(document.visibilityState==="visible"&&session){ flush(); loadAll(); } });
})();
