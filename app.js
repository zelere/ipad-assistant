// Otthoni emlékeztetők: fali kijelző (tablet) és családi oldal (telefon), Supabase adattárral.
{
const C=window.OTTHON_CONFIG||{};
const LOC='hu-HU';
const $=s=>document.querySelector(s);
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const pad=n=>String(n).padStart(2,'0');
const ymd=d=>`${d.getFullYear()}-${pad(d.getMonth()+1)}-${pad(d.getDate())}`;
const addDays=(d,n)=>{const x=new Date(d);x.setDate(x.getDate()+n);return x};
const parseYmd=s=>{const [y,m,d]=String(s).split('-').map(Number);return new Date(y,(m||1)-1,d||1)};
const toMin=t=>{const [h,m]=String(t||'').split(':').map(Number);return (h||0)*60+(m||0)};
const fmtT=t=>{if(!t)return '';const [h,m]=String(t).split(':').map(Number);return `${h||0}:${pad(m||0)}`};
const fmtIso=iso=>{if(!iso)return '';const d=new Date(iso);return `${d.getHours()}:${pad(d.getMinutes())}`};
const fmtDay=s=>parseYmd(s).toLocaleDateString(LOC,{month:'long',day:'numeric',weekday:'long'});
const cap=s=>s.charAt(0).toUpperCase()+s.slice(1);
const PRI={high:3,normal:2,low:1};
const PRINAME={high:'Magas',normal:'Normál',low:'Alacsony'};
const DAYS=['V','H','K','Sze','Cs','P','Szo'];
const TICK_W='<svg class="tw" viewBox="0 0 24 24" aria-hidden="true"><path d="M4 12.5l5 5L20 6.5" fill="none" stroke="currentColor" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round"/></svg>';
const TICK='<svg class="tick" viewBox="0 0 24 24" aria-label="kész"><path d="M4 12.5l5 5L20 6.5" fill="none" stroke="currentColor" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round"/></svg>';
const store={get(k){try{return localStorage.getItem(k)}catch{return null}},set(k,v){try{localStorage.setItem(k,v)}catch{}}};
const standalone=matchMedia('(display-mode: standalone)').matches||navigator.standalone===true;
const isIOS=/iPhone|iPad|iPod/.test(navigator.userAgent)||(navigator.platform==='MacIntel'&&navigator.maxTouchPoints>1);

const S={auth:'loading',me:'',tasks:new Map(),tasksReady:false,logs:new Map(),logsReady:false,day:null,programs:[],alerts:[],members:[],motion:null,meas:[],dev:null,conn:'connecting'};
const hidden=new Map();
const linger=new Map(); // feladat-azonosító -> eddig (ms) marad a képernyőn a kipipált, kész emlékeztető // feladat-azonosító -> eddig (ms) rejti el a „Később” ezen a kijelzőn
let sb=null;
const DEMO=location.hash==='#demo';
const view=()=>{
  if(S.auth!=='in')return S.auth;
  if(DEMO)return 'display';
  const v=location.hash.slice(1);return ['display','family'].includes(v)?v:'home';
};
const isDisplay=()=>view()==='display';

function toast(msg){const t=$('#toast');t.textContent=msg;t.hidden=false;clearTimeout(toast.h);toast.h=setTimeout(()=>t.hidden=true,5000)}

/* ---------- emlékeztető segédek ---------- */
const repMs=t=>Math.min(240,Math.max(1,Math.round(+t.repeat_min||10)))*60000;
const lim=t=>Math.min(10,Math.max(1,Math.round(+t.lim||3)));
const onDay=(t,d)=>t.active!==false&&t.title&&t.time&&Array.isArray(t.days)&&t.days.includes(d.getDay());
const trig=t=>['motion','nomotion'].includes(t.trigger)?t.trigger:'time';
const dayAt=m=>{const d=new Date();d.setHours(Math.floor(m/60),m%60,0,0);return d.getTime()};
const fmtWin=t=>trig(t)==='time'?fmtT(t.time):t.until?`${fmtT(t.time)}–${fmtT(t.until)}`:`${fmtT(t.time)} után`;
const F=t=>{const f=t.flow||{};const arr=a=>Array.isArray(a)?a.filter(x=>typeof x==='string'&&x.trim()):[];
  return {meds:arr(f.meds),items:arr(f.items),measures:arr(f.measures),answers:['meal','yesno'].includes(f.answers)?f.answers:'done',
    later_min:Math.max(1,+f.later_min||30),followup:f.followup||'',followup_min:Math.max(1,+f.followup_min||10),alert_min:Math.max(0,+f.alert_min||0),no_text:f.no_text||''}};
const allItems=t=>{const f=F(t);return [...f.meds.map((x,i)=>({id:'g'+i,text:x,med:true})),...f.items.map((x,i)=>({id:'e'+i,text:x}))]};
const medsLeft=(t,lg)=>F(t).meds.map((_,i)=>'g'+i).filter(i=>!(lg?.ticked||[]).includes(i));
const MEAS={glucose:'vércukor',bp:'vérnyomás'};
// Magas vérnyomás: ennél a felső vagy az alsó értéknél a család értesítést kap.
const pad2=n=>String(n).padStart(2,'0');
const BP_HIGH={sys:160,dia:100};
const bpHigh=m=>m.kind==='bp'&&(m.v1>=BP_HIGH.sys||m.v2>=BP_HIGH.dia);
const fmtMeas=m=>m.kind==='glucose'?`${String(m.v1).replace('.',',')} mmol/l`:`${m.v1}/${m.v2}`+(m.v3?`, pulzus ${m.v3}`:'');
const todaysTasks=()=>{const d=new Date();return [...S.tasks].filter(([,t])=>onDay(t,d)).sort((a,b)=>toMin(a[1].time)-toMin(b[1].time))};
function status(id,t){
  const lg=S.logs.get(id),k=trig(t);
  if(lg?.outcome==='motion_ok')return {k:'done',txt:lg.done_by||'Volt mozgás'};
  if(lg?.done)return {k:'done',txt:'Kész'+(lg.done_at?` (${fmtIso(lg.done_at)})`:''),by:lg.done_by};
  if(lg?.outcome==='no_motion')return {k:'missed',txt:'Nem volt mozgás, riasztás ment a családnak'};
  if(lg?.outcome==='skipped')return {k:'up',txt:'Kimaradt: nem volt mozgás'};
  if(lg?.done) return {k:'done',txt:'Kész'+(lg.done_at?` (${fmtIso(lg.done_at)})`:''),by:lg.done_by};
  if(lg?.alerted) return {k:'missed',txt:`${lg.count}× megjelent, nem jött válasz`};
  if(lg&&lg.phase==='followup')return {k:'showing',txt:lg.next_at&&new Date(lg.next_at)>new Date()?`Elment enni, ${fmtIso(lg.next_at)}-kor visszakérdez`:`Visszakérdez: ${F(t).followup||'Ettél már?'}`};
  if(lg&&lg.next_at&&new Date(lg.next_at)>new Date())return {k:'showing',txt:`Később, ${fmtIso(lg.next_at)}-kor újra megjelenik`};
  if(lg&&lg.phase==='answered')return {k:'showing',txt:'Még nincs minden kipipálva'};
  if(lg) return {k:'showing',txt:`Most a képernyőn (${lg.count}/${lim(t)}. alkalom)`};
  const nowMin=new Date().getHours()*60+new Date().getMinutes(),open=nowMin>=toMin(t.time);
  if(k==='motion')return {k:'up',txt:open?'Az első mozgásra vár'+(t.until?` (${fmtT(t.until)}-ig)`:''):'Még nem esedékes'};
  if(k==='nomotion')return {k:'up',txt:open?`Figyeli, van-e mozgás (${fmtT(t.until)}-ig)`:'Még nem esedékes'};
  return {k:'up',txt:'Még nem esedékes'};
}

/* ---------- hang ---------- */
let ac=null;
function audio(){try{ac=ac||new (window.AudioContext||window.webkitAudioContext)();if(ac.state!=='running')ac.resume().catch(()=>{})}catch{ac=null}return ac}
const soundOn=()=>!!ac&&ac.state==='running';
function chime(n=2,vol=.35){
  const a=audio();
  if(!a||a.state!=='running'){$('#soundhint').hidden=!isDisplay();return false}
  const t0=a.currentTime+.05;
  for(let i=0;i<n;i++)for(const [f,dt] of [[880,0],[660,.22]]){
    const o=a.createOscillator(),g=a.createGain();
    o.type='sine';o.frequency.value=f;
    const s=t0+i*.7+dt;
    g.gain.setValueAtTime(0,s);g.gain.linearRampToValueAtTime(vol,s+.02);g.gain.exponentialRampToValueAtTime(.001,s+.6);
    o.connect(g).connect(a.destination);o.start(s);o.stop(s+.65);
  }
  return true;
}
const ring=t=>chime(t.priority==='high'?4:t.priority==='low'?1:2,t.priority==='high'?.6:t.priority==='low'?.2:.4);
/* ---------- felolvasás (az iPad beépített magyar hangjával, ingyenes) ---------- */
const TTS={ok:'speechSynthesis' in window,voice:null,unlocked:false,timer:null};
const ttsOn=()=>TTS.ok&&isDisplay()&&store.get('tts')!=='0';
// iPaden a bővített/prémium hang neve ugyanaz (pl. „Mariska”), a minőséget a voiceURI mutatja.
const vq=v=>{const x=`${v.voiceURI} ${v.name}`;return /premium|prémium/i.test(x)?3:/enhanced|bővített|neural|natural|online/i.test(x)?2:1};
const vLabel=v=>`${v.name.replace(/\s*\(.*\)\s*$/,'')}${['',' (alap)',' (bővített)',' (prémium)'][vq(v)]}`;
// Tünde az elsődleges: a nevében „Tünde”, a voiceURI-ban gyakran ékezet nélkül „Tunde” áll (iOS-verziótól függően).
const deacc=x=>String(x||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase();
const isTunde=v=>/tunde/.test(deacc(`${v.name} ${v.voiceURI}`));
const huVoices=()=>{
  if(!TTS.ok)return [];
  const seen=new Set();
  return speechSynthesis.getVoices().filter(v=>/^hu/i.test(String(v.lang).replace('_','-'))&&!seen.has(v.voiceURI)&&seen.add(v.voiceURI))
    .sort((a,b)=>vq(b)-vq(a)||isTunde(b)-isTunde(a));
};
function pickVoice(){
  if(!TTS.ok)return;
  const vs=huVoices(),want=store.get('ttsVoice');
  TTS.voice=vs.find(v=>v.voiceURI===want)||vs[0]||null;
  if(typeof ttsRender==='function')ttsRender();
}
if(TTS.ok){pickVoice();speechSynthesis.onvoiceschanged=pickVoice;speechSynthesis.addEventListener?.('voiceschanged',pickVoice);setTimeout(pickVoice,1000);setTimeout(pickVoice,4000)}
// iPaden a felolvasás csak egy koppintás után indulhat el először; ezért az első érintésnél egy néma mondattal „feloldjuk”.
function ttsUnlock(){
  if(!TTS.ok||TTS.unlocked)return;TTS.unlocked=true;
  try{const u=new SpeechSynthesisUtterance(' ');u.volume=0;u.lang=LOC;speechSynthesis.speak(u)}catch{}
}
function speak(text,delay=0,force){
  if(!(force?TTS.ok&&isDisplay():ttsOn())||!text)return;
  clearTimeout(TTS.timer);
  // Koppintásból közvetlenül (késleltetés nélkül) indul, mert a WebKit csak így engedi biztosan.
  const go=()=>{
    try{
      speechSynthesis.cancel();if(!TTS.voice)pickVoice();
      const u=new SpeechSynthesisUtterance(text);
      u.lang=LOC;if(TTS.voice)u.voice=TTS.voice;u.rate=.95;u.pitch=1;u.volume=1;
      u.onstart=()=>$('#oSpeak').classList.add('on');
      u.onend=u.onerror=()=>$('#oSpeak').classList.remove('on');
      speechSynthesis.speak(u);
    }catch(e){console.warn(e)}
  };
  if(delay>0)TTS.timer=setTimeout(go,delay);else go();
}
const hush=()=>{clearTimeout(TTS.timer);if(TTS.ok)try{speechSynthesis.cancel()}catch{}$('#oSpeak').classList.remove('on')};
const ringMs=t=>((t?.priority==='high'?4:t?.priority==='low'?1:2)*700)+400;
// Amit az emlékeztetőnél felolvas: cím, megjegyzés, mit kell kipipálni, és mit lehet válaszolni.
function overText(id){
  const t=S.tasks.get(id),lg=S.logs.get(id);if(!t)return '';
  const f=F(t),fu=lg?.phase==='followup',dot=x=>/[.!?]$/.test(x)?x:x+'.';
  if(lg?.done)return 'Minden kész, ügyes vagy!';
  if(fu)return dot(f.followup||'Ettél már?');
  const parts=[dot(t.title)];
  if(t.note)parts.push(dot(t.note));
  const tk=new Set(lg?.ticked||[]),left=allItems(t).filter(i=>!tk.has(i.id)).map(i=>i.text);
  if(f.meds.length&&left.length)parts.push(`Ne felejtsd el: ${left.join(', ')}.`);
  else if(left.length)parts.push(`${left.join(', ')}.`);
  for(const k of f.measures)if(MEAS[k]&&!S.meas.find(x=>x.kind===k&&new Date(x.at).getTime()>=new Date(lg?.first_at||0).getTime()-3600000))parts.push(`Mérd meg a ${k==="bp"?"vérnyomásod":"vércukrod"}.`);
  return parts.join(' ');
}
function ttsRender(){
  const b=$('#ttsBtn'),on=store.get('tts')!=='0';b.hidden=!TTS.ok;b.setAttribute('aria-pressed',on);b.textContent=`Felolvasás: ${on?'be':'ki'}`;
  const vb=$('#voiceBtn'),n=huVoices().length;vb.hidden=!TTS.ok||!on;
  vb.textContent=`Hang: ${TTS.voice?vLabel(TTS.voice):'alapértelmezett'}${n>1?` · ${n} közül`:''}`;
}
// A „Hang” gomb kilistázza, milyen hangokat ad az iPad az oldalnak; egy magyar hangra koppintva azt választja.
function renderVoices(){
  const all=TTS.ok?speechSynthesis.getVoices():[],hu=huVoices();
  $('#vList').innerHTML=hu.length?hu.map((v,i)=>`<li><button type="button" data-v="${i}" class="${v===TTS.voice||v.voiceURI===TTS.voice?.voiceURI?'on':''}">${esc(vLabel(v))}<small>${esc(v.lang)} · ${esc(v.voiceURI)}${v.localService?'':' · online'}</small></button></li>`).join(''):'<li>Az iPad nem ad magyar hangot ennek az oldalnak.</li>';
  const other=all.filter(v=>!/^hu/i.test(v.lang)).sort((a,b)=>a.lang.localeCompare(b.lang)||a.name.localeCompare(b.name));
  $('#vOtherSum').textContent=`Más nyelvek (${other.length} hang, ebből ${other.filter(v=>vq(v)>1).length} bővített/prémium)`;
  $('#vOther').innerHTML=other.map(v=>`<li>${esc(v.lang)} – ${esc(vLabel(v))}</li>`).join('');
}
$('#voiceBtn').addEventListener('click',()=>{ttsUnlock();pickVoice();renderVoices();$('#voices').hidden=false});
$('#vList').addEventListener('click',e=>{
  const b=e.target.closest('[data-v]');if(!b)return;
  const v=huVoices()[+b.dataset.v];if(!v)return;
  TTS.voice=v;store.set('ttsVoice',v.voiceURI);ttsRender();renderVoices();
  speak('Szia! Ez a '+vLabel(v).replace(/ \(.*$/,'')+' hang. Ideje bevenni a reggeli gyógyszereket.',0,true);
});
$('#vClose').addEventListener('click',()=>{$('#voices').hidden=true});
$('#ttsBtn').addEventListener('click',()=>{
  const on=store.get('tts')==='0';store.set('tts',on?'1':'0');ttsRender();ttsUnlock();
  if(on)speak('A felolvasás bekapcsolva.',0);else hush();
});
$('#oSpeak').addEventListener('click',e=>{e.stopPropagation();ttsUnlock();if(curOver)speak(overText(curOver),0,true)});
ttsRender();
addEventListener('pointerdown',()=>{ttsUnlock();audio();setTimeout(()=>{if(soundOn())$('#soundhint').hidden=true},150)},true);
$('#soundhint').addEventListener('click',()=>{audio();setTimeout(()=>{if(soundOn()){$('#soundhint').hidden=true;chime(1,.2)}},150)});

/* ---------- adatok ---------- */
const ok=async p=>{const {data,error}=await p;if(error)throw error;return data};
async function write(fn){
  try{await fn();return true}
  catch(e){
    console.warn(e);
    if(e?.code==='42501'||/row-level security/i.test(e?.message||''))toast('Nincs jogosultságod módosítani. Lehet, hogy kikerültél a családtagok közül.');
    else toast('Nem sikerült menteni. Ellenőrizd az internetkapcsolatot.');
    return false;
  }
}
function setConn(c){
  S.conn=c;
  const txt={connecting:'Kapcsolódás…',ok:'Naprakész',slow:'Nincs kapcsolat a szerverrel. Ellenőrizd az internetet.'}[c];
  $('#dconn').textContent=txt;
  $('#fconn').textContent=c==='ok'?'Az itt végzett módosítások azonnal megjelennek a fali kijelzőn.':txt;
}
const sortP=p=>p.sort((a,b)=>String(a.date).localeCompare(String(b.date))||toMin(a.time)-toMin(b.time));
const loaders={
  async tasks(){S.tasks=new Map((await ok(sb.from('tasks').select('*'))).map(r=>[r.id,r]));S.tasksReady=true},
  async day(){
    const d=ymd(new Date());
    const [l,p]=await Promise.all([ok(sb.from('logs').select('*').eq('date',d)),ok(sb.from('programs').select('*').gte('date',d).order('date').limit(300))]);
    S.day=d;S.logs=new Map(l.map(r=>[r.task_id,r]));S.logsReady=true;S.programs=sortP(p);
  },
  async alerts(){S.alerts=await ok(sb.from('alerts').select('*').order('at',{ascending:false}).limit(30))},
  async motion(){const r=await ok(sb.from('motion_days').select('*').eq('date',ymd(new Date())).maybeSingle());S.motion=r||null},
  async meas(){S.meas=await ok(sb.from('measurements').select('*').gte('date',ymd(addDays(new Date(),-14))).order('at',{ascending:false}).limit(100))},
  async dev(){S.dev=await ok(sb.from('display_status').select('*').eq('id','display').maybeSingle())},
  async members(){S.members=(await ok(sb.from('members').select('email').order('added_at'))).map(r=>r.email)},
};
const tableLoader={tasks:'tasks',logs:'day',programs:'day',alerts:'alerts',members:'members',motion_days:'motion',measurements:'meas',display_status:'dev'};
const pending=new Set();let flushT=null;
function reload(...names){for(const n of names)pending.add(n);clearTimeout(flushT);flushT=setTimeout(flush,200)}
async function flush(){
  const names=[...pending];pending.clear();
  try{await Promise.all(names.map(n=>loaders[n]()));setConn('ok')}
  catch(e){console.warn(e);setConn('slow')}
  render();
  if(names.includes('alerts'))onAlerts();
  tick();
}
const reloadAll=()=>reload('tasks','day','alerts','members','motion','meas','dev');
function listen(){
  sb.channel('otthon')
    .on('postgres_changes',{event:'*',schema:'public'},p=>{const n=tableLoader[p.table];if(n)reload(n)})
    .subscribe(st=>{if(st==='SUBSCRIBED')reloadAll();else if(st==='CHANNEL_ERROR'||st==='TIMED_OUT')setConn('slow')});
  setInterval(reloadAll,60000);
  document.addEventListener('visibilitychange',()=>{if(!document.hidden)reloadAll()});
}

/* ---------- a kijelző emlékeztető-motorja ---------- */
let busy=false,pruned=false;
async function tick(){
  if(!isDisplay()||!sb||busy)return;
  const now=new Date();
  if(ymd(now)!==S.day){S.logsReady=false;reload('day');return}
  if(!S.tasksReady||!S.logsReady)return;
  busy=true;
  try{
    const nowMin=now.getHours()*60+now.getMinutes(),iso=now.toISOString();
    const moved=lastMotion();
    for(const [id,t] of todaysTasks()){
      const from=toMin(t.time),until=t.until?toMin(t.until):null,k=trig(t);
      if(from>nowMin)continue;
      const lg=S.logs.get(id),logId=`${S.day}_${id}`;
      if(!lg){
        const sawMotion=moved>=dayAt(from),ended=until!==null&&nowMin>=until;
        if(k==='time'){await startTask(id,t,iso,null);continue}
        if(k==='motion'){
          if(sawMotion&&(until===null||moved<dayAt(until)+60000))await startTask(id,t,iso,'motion');
          else if(ended){
            if(t.fallback==='show')await startTask(id,t,iso,'fallback');
            else await closeTask(id,t,iso,t.fallback==='alert'?'motion_missed':null);
          }
          continue;
        }
        if(sawMotion)await closeTask(id,t,iso,null,`Volt mozgás (${fmtIso(new Date(moved).toISOString())})`);
        else if(ended||until===null)await closeTask(id,t,iso,'nomotion');
        continue;
      }
      if(k==='nomotion'||!lg.count)continue;
      const f=F(t);
      if(f.alert_min&&!lg.done&&!lg.meds_alerted&&medsLeft(t,lg).length&&now-new Date(lg.first_at)>=f.alert_min*60000){
        S.logs.set(id,{...lg,meds_alerted:true});
        await write(()=>ok(sb.from('logs').update({meds_alerted:true}).eq('id',logId)));
        await raiseAlert(id,t,lg.count,iso,'meds');
      }
      if(lg.done||lg.alerted)continue;
      if(lg.next_at?now<new Date(lg.next_at):now-new Date(lg.last_at)<repMs(t))continue;
      if(lg.count<lim(t)){
        const upd={count:lg.count+1,last_at:iso,next_at:null};
        S.logs.set(id,{...lg,...upd});hidden.delete(id);ring(t);
        await write(()=>ok(sb.from('logs').update(upd).eq('id',logId)));
      }else{
        S.logs.set(id,{...lg,alerted:true});
        await write(()=>ok(sb.from('logs').update({alerted:true}).eq('id',logId)));
        if(t.alert_family!==false)await raiseAlert(id,t,lg.count,iso,'reminder');
      }
    }
    if(!pruned){pruned=true;prune()}
  }finally{busy=false;renderOverlay();motionSync()}
}
async function startTask(id,t,iso,outcome){
  const row={id:`${S.day}_${id}`,date:S.day,task_id:id,title:t.title,time:t.time,count:1,first_at:iso,last_at:iso,done:false,alerted:false,outcome};
  S.logs.set(id,row);hidden.delete(id);ring(t);
  await write(()=>ok(sb.from('logs').upsert(row,{onConflict:'id',ignoreDuplicates:true})));
}
// A mozgáshoz kötött feladat lezárása emlékeztető nélkül: volt mozgás, nem volt (riasztás), vagy kimaradt.
async function closeTask(id,t,iso,alertKind,okText){
  const row={id:`${S.day}_${id}`,date:S.day,task_id:id,title:t.title,time:t.time,count:0,first_at:iso,last_at:iso,
    done:!!okText,done_at:okText?iso:null,done_by:okText||null,alerted:!!alertKind,outcome:okText?'motion_ok':alertKind?'no_motion':'skipped'};
  S.logs.set(id,row);
  const saved=await write(()=>ok(sb.from('logs').upsert(row,{onConflict:'id',ignoreDuplicates:true})));
  if(saved&&alertKind)await raiseAlert(id,t,0,iso,alertKind);
}
async function bpAlert(m){
  const d=new Date(m.at),id=`${m.date}_bp_${pad2(d.getHours())}${pad2(d.getMinutes())}${pad2(d.getSeconds())}`;
  const saved=await write(()=>ok(sb.from('alerts').upsert({id,date:m.date,task_id:'bp',title:fmtMeas(m),time:`${pad2(d.getHours())}:${pad2(d.getMinutes())}`,priority:'high',count:0,at:m.at,kind:'bp_high'},{onConflict:'id',ignoreDuplicates:true})));
  if(saved)sb.functions.invoke('notify',{body:{action:'alert',id}}).then(r=>{if(r.error)console.warn(r.error)});
}
async function raiseAlert(id,t,count,iso,kind){
  const logId=`${S.day}_${id}`+(kind==='meds'?'_m':'');
  const title=(kind==='nomotion'||kind==='motion_missed')&&!detectorAlive()?`${t.title} (a mozgásérzékelés nem futott)`:t.title;
  const saved=await write(()=>ok(sb.from('alerts').upsert({id:logId,date:S.day,task_id:id,title,time:t.time,priority:t.priority||'normal',count,at:iso,kind},{onConflict:'id',ignoreDuplicates:true})));
  if(saved)sb.functions.invoke('notify',{body:{action:'alert',id:logId}}).then(r=>{if(r.error)console.warn(r.error)});
}

/* ---------- mozgásérzékelés a kijelző kamerájával (a kép nem hagyja el a készüléket) ---------- */
const M={on:false,stream:null,cv:null,ctx:null,prev:null,timer:null,last:0,lastWrite:0,lastBeat:0,hits:0,since:0};
const today=()=>ymd(new Date());
function lastMotion(){
  const db=S.motion&&S.motion.date===today()&&S.motion.last_at?new Date(S.motion.last_at).getTime():0;
  const loc=M.last&&ymd(new Date(M.last))===today()?M.last:0;
  return Math.max(db,loc);
}
const detectorAlive=()=>M.on||!!(S.motion?.seen_at&&Date.now()-new Date(S.motion.seen_at).getTime()<10*60000);
async function motionStart(auto){
  if(M.on)return;
  if(!navigator.mediaDevices?.getUserMedia){toast('Ezen az eszközön nem érhető el a kamera.');return}
  try{
    M.stream=await navigator.mediaDevices.getUserMedia({video:{facingMode:'user',width:{ideal:320},height:{ideal:240},frameRate:{ideal:10}},audio:false});
  }catch(e){
    console.warn(e);M.stream=null;
    M.failAt=Date.now();
    if(!auto){store.set('motion','0');toast('Nem kaptam engedélyt a kamerához. Az iPad Beállításaiban engedélyezheted.')}
    renderMotion();return;
  }
  const v=$('#mvid');v.srcObject=M.stream;await v.play().catch(()=>{});
  for(const tr of M.stream.getVideoTracks())tr.addEventListener('ended',()=>{if(M.on){motionStop(true)}});
  M.cv=M.cv||document.createElement('canvas');M.cv.width=64;M.cv.height=48;
  M.ctx=M.cv.getContext('2d',{willReadFrequently:true});
  M.prev=null;M.hits=0;M.on=true;M.since=Date.now();store.set('motion','1');
  M.timer=setInterval(sample,400);beat();
  renderMotion();
}
function motionStop(keepPref){
  clearInterval(M.timer);M.timer=null;
  M.stream?.getTracks().forEach(t=>t.stop());M.stream=null;M.on=false;M.prev=null;
  $('#mvid').srcObject=null;
  if(!keepPref)store.set('motion','0');
  renderMotion();
}
function sample(){
  const v=$('#mvid');if(!M.on||v.readyState<2)return;
  M.ctx.drawImage(v,0,0,64,48);
  const d=M.ctx.getImageData(0,0,64,48).data,n=64*48,g=new Uint8Array(n);
  for(let i=0,j=0;j<n;i+=4,j++)g[j]=(d[i]*77+d[i+1]*150+d[i+2]*29)>>8;
  if(M.prev){
    let c=0;for(let j=0;j<n;j++)if(Math.abs(g[j]-M.prev[j])>28)c++;
    // A kép legalább 3%-a változzon két egymás utáni mintán, hogy a zaj ne számítson mozgásnak.
    if(c/n>0.03){if(++M.hits>=2){M.hits=0;onMotion()}}else M.hits=0;
  }
  M.prev=g;
  if(Date.now()-M.lastBeat>5*60000)beat();
}
function beat(){
  M.lastBeat=Date.now();if(!sb)return;
  const iso=new Date().toISOString(),d=today();
  if(S.motion?.date===d)S.motion={...S.motion,seen_at:iso};
  sb.from('motion_days').upsert({date:d,seen_at:iso},{onConflict:'date'}).then(r=>{if(r.error)console.warn(r.error)});
}
function onMotion(){
  const now=Date.now(),iso=new Date(now).toISOString(),d=today();
  const had=S.motion?.date===d&&!!S.motion.first_at;
  M.last=now;
  S.motion={...(S.motion?.date===d?S.motion:{date:d}),first_at:had?S.motion.first_at:iso,last_at:iso,seen_at:iso};
  if(!had||now-M.lastWrite>60000){
    M.lastWrite=now;M.lastBeat=now;
    const row={date:d,last_at:iso,seen_at:iso};if(!had)row.first_at=iso;
    sb.from('motion_days').upsert(row,{onConflict:'date'}).then(r=>{if(r.error)console.warn(r.error)});
  }
  // Ha korábban „nem volt mozgás” riasztás ment, most lezárjuk.
  for(const a of S.alerts)if((a.kind==='nomotion'||a.kind==='motion_missed')&&a.date===d&&!a.resolved){
    a.resolved=true;a.resolved_at=iso;a.resolved_by=`Mozgás észlelve ${fmtIso(iso)}`;
    sb.from('alerts').update({resolved:true,resolved_at:iso,resolved_by:a.resolved_by}).eq('id',a.id).then(r=>{if(r.error)console.warn(r.error)});
  }
  renderMotion();tick();
}
// A kamera csak akkor fut, amikor egy mai emlékeztető éppen mozgásra vár; az észlelés után kikapcsol.
const motionAllowed=()=>!DEMO&&store.get('motion')==='1';
function waiting(){
  if(!S.tasksReady||!S.logsReady||S.day!==today())return {now:false,next:null};
  const n=new Date(),nm=n.getHours()*60+n.getMinutes();let now=false,next=null;
  for(const [id,t] of todaysTasks()){
    if(trig(t)==='time'||S.logs.get(id))continue;
    const from=toMin(t.time),until=t.until?toMin(t.until):1440;
    if(nm>=from&&nm<until)now=true;else if(from>nm&&(next===null||from<next))next=from;
  }
  return {now,next};
}
let mSyncing=false;
async function motionSync(){
  if(mSyncing)return;mSyncing=true;
  try{
    const want=isDisplay()&&motionAllowed()&&!document.hidden&&waiting().now;
    if(want&&!M.on&&Date.now()-(M.failAt||0)>5*60000)await motionStart(true);
    else if(!want&&M.on)motionStop(true);
  }finally{mSyncing=false;renderMotion()}
}
function renderMotion(){
  const b=$('#motionBtn'),allowed=motionAllowed();
  b.textContent=allowed?'Mozgásérzékelés: automatikus':'Mozgásérzékelés: ki';
  b.setAttribute('aria-pressed',allowed?'true':'false');
  const lm=lastMotion(),w=waiting();
  const cam=!allowed?'':M.on?'Kamera bekapcsolva: mozgásra vár.':`Kamera kikapcsolva${w.next!==null?`, legközelebb ${Math.floor(w.next/60)}:${pad(w.next%60)}-kor kapcsol be`:''}.`;
  $('#dmotion').textContent=allowed?`${cam}${lm?` Utolsó mozgás: ${fmtIso(new Date(lm).toISOString())}.`:''}`:'';
}
$('#motionBtn').addEventListener('click',async()=>{
  audio();
  if(motionAllowed()){motionStop();toast('A mozgásérzékelés kikapcsolva.');return}
  // Koppintásra egyszer elindítjuk, hogy a böngésző engedélyt kérjen a kamerához; utána csak szükség esetén fut.
  await motionStart(false);
  if(motionAllowed()){toast('Bekapcsolva. A kamera csak akkor fut, amikor egy emlékeztető mozgásra vár.');setTimeout(motionSync,3000)}
});
document.addEventListener('visibilitychange',()=>{if(isDisplay())motionSync()});

/* ---------- a kijelző életjele: 5 percenként; ha 20 percig nincs, a szerver riaszt ---------- */
let lastHb=0;
async function heartbeat(force){
  // Csak a főképernyőről indított kijelző (az iPad) jelentkezik, hogy egy telefonon megnyitott kijelző-nézet ne okozzon téves riasztást.
  if(DEMO||!isDisplay()||!sb||document.hidden||!standalone)return;
  if(!force&&Date.now()-lastHb<5*60000)return;
  lastHb=Date.now();const iso=new Date().toISOString();
  try{
    await ok(sb.from('display_status').upsert({id:'display',seen_at:iso},{onConflict:'id'}));
    await ok(sb.from('alerts').update({resolved:true,resolved_at:iso,resolved_by:'Az iPad újra jelentkezik'}).eq('kind','offline').eq('resolved',false));
  }catch(e){console.warn(e);lastHb=0}
}
setInterval(()=>heartbeat(false),60000);
document.addEventListener('visibilitychange',()=>heartbeat(true));

async function prune(){
  const cut=ymd(addDays(new Date(),-14));
  for(const t of ['logs','alerts','programs','motion_days']){try{await ok(sb.from(t).delete().lt('date',cut))}catch(e){console.warn(e)}}
}
async function markDone(id,by){
  const t=S.tasks.get(id);if(!t||!sb)return;
  const lg=S.logs.get(id),iso=new Date().toISOString(),logId=`${S.day}_${id}`;
  const row={...(lg||{id:logId,date:S.day,task_id:id,title:t.title,time:t.time,count:0,alerted:false}),done:true,done_at:iso,done_by:by,
    ticked:allItems(t).map(i=>i.id),phase:'answered',next_at:null};
  S.logs.set(id,row);render();renderOverlay();
  await write(()=>ok(sb.from('logs').upsert(row)));
  if(lg?.alerted||lg?.meds_alerted)try{await ok(sb.from('alerts').update({resolved:true,resolved_at:iso,resolved_by:by}).in('id',[logId,logId+'_m']).eq('resolved',false))}catch(e){console.warn(e)}
}
async function updLog(id,upd){
  const lg=S.logs.get(id);if(!lg)return;
  S.logs.set(id,{...lg,...upd});render();renderOverlay();
  await write(()=>ok(sb.from('logs').update(upd).eq('id',lg.id)));
}
// Egy tétel kipipálása; ha minden kész (és a kérdésre is válaszolt), a feladat kész.
async function tickItem(id,item){
  const t=S.tasks.get(id),lg=S.logs.get(id);if(!t||!lg)return;
  const tk=new Set(lg.ticked||[]);tk.has(item)?tk.delete(item):tk.add(item);
  const ticked=[...tk],all=allItems(t).every(i=>tk.has(i.id));
  if(lg.done){
    // A 30 másodperc alatt visszavett pipa újra nyitottá teszi az emlékeztetőt.
    if((linger.get(id)||0)>Date.now()&&!all){linger.delete(id);await updLog(id,{done:false,done_at:null,done_by:null,ticked});}
    return;
  }
  if(all&&(F(t).answers==='done'||lg.phase==='answered')){
    linger.set(id,Date.now()+30000);setTimeout(()=>{renderOverlay()},30200);
    return markDone(id,'A kijelzőn');
  }
  await updLog(id,{ticked});
  if(!medsLeft(t,{ticked}).length&&lg.meds_alerted){
    const iso=new Date().toISOString();
    try{await ok(sb.from('alerts').update({resolved:true,resolved_at:iso,resolved_by:'Kipipálta a kijelzőn'}).eq('id',lg.id+'_m'))}catch(e){console.warn(e)}
  }
}
function say(msg){const t=$('#toast');t.classList.add('big');toast(msg);speak(msg);setTimeout(()=>t.classList.remove('big'),5200)}
async function answer(id,act){
  const t=S.tasks.get(id),lg=S.logs.get(id);if(!t||!lg)return;
  const f=F(t),now=Date.now(),inMin=m=>new Date(now+m*60000).toISOString();
  const finish=async()=>{
    if(allItems(t).every(i=>(lg.ticked||[]).includes(i.id)))return markDone(id,'A kijelzőn');
    await updLog(id,{phase:'answered',next_at:null});
  };
  if(act==='close'){linger.delete(id);renderOverlay();return}
  if(act==='done')return markDone(id,'A kijelzőn');
  if(act==='later'){const base=lg.alerted?now:new Date(lg.last_at||now).getTime();hidden.set(id,Math.max(now+60000,base+repMs(t)));renderOverlay();return}
  if(act==='notyet'){say(`Rendben, ${f.later_min} perc múlva újra szólok.`);return updLog(id,{next_at:inMin(f.later_min)})}
  if(act==='eat'){say('Jó étvágyat!');return updLog(id,{phase:'followup',next_at:inMin(f.followup_min)})}
  if(act==='yes')return finish();
  if(act==='no'){
    if(lg.phase==='followup'){say(`Rendben, ${f.followup_min} perc múlva újra megkérdezem.`);return updLog(id,{next_at:inMin(f.followup_min)})}
    say(f.no_text||`Rendben, ${repMs(t)/60000} perc múlva újra megkérdezem.`);return updLog(id,{next_at:inMin(repMs(t)/60000)});
  }
}

/* ---------- a kijelző rajzolása ---------- */
let curOver=null;
function dueList(){
  const now=Date.now();
  return todaysTasks().filter(([id])=>{const lg=S.logs.get(id);return lg&&lg.count>0&&(!lg.done||(linger.get(id)||0)>now)&&!((hidden.get(id)||0)>now)&&!(lg.next_at&&new Date(lg.next_at).getTime()>now)})
    .sort((a,b)=>(PRI[b[1].priority]||2)-(PRI[a[1].priority]||2)||toMin(a[1].time)-toMin(b[1].time));
}
function renderOverlay(){
  const o=$('#over');
  if(!isDisplay()){o.hidden=true;return}
  const due=dueList();
  if(!due.length){if(!o.hidden)hush();o.hidden=true;curOver=null;o._said='';return}
  const [id,t]=due[0];curOver=id;
  o.className=t.priority==='high'?'high':t.priority==='low'?'low':'';
  const olg=S.logs.get(id);
  $('#oTime').textContent=trig(t)!=='time'&&olg?.first_at?fmtIso(olg.first_at):fmtT(t.time);
  const f=F(t),phase=olg?.phase||'main',fu=phase==='followup',tk=new Set(olg?.ticked||[]);
  const title=fu?(f.followup||'Ettél már?'):t.title;
  $('#oTitle').textContent=title;
  $('#oTitle').classList.toggle('long',title.length>28);
  $('#oNote').textContent=fu?'':t.note||'';
  const since=olg?.first_at?new Date(olg.first_at).getTime():0;
  const measHtml=fu?'':f.measures.filter(k=>MEAS[k]).map(k=>{
    const m=S.meas.find(x=>x.kind===k&&new Date(x.at).getTime()>=since-3600000);
    return `<button type="button" class="mbtn${m?' got':''}" data-meas="${k}">${m?`${TICK_W} ${cap(MEAS[k])}: ${esc(fmtMeas(m))}`:(k==='bp'?'Megmértem a vérnyomásom':'Megmértem a vércukrom')}</button>`;
  }).join('');
  const items=fu?[]:allItems(t);
  const listHtml=items.map(i=>`<li><button type="button" class="ochk${tk.has(i.id)?' on':''}" data-tick="${i.id}" aria-pressed="${tk.has(i.id)}"><span class="box">${tk.has(i.id)?TICK_W:''}</span>${esc(i.text)}</button></li>`).join('');
  const B=(act,txt,cls)=>`<button type="button" class="${cls}" data-act="${act}">${txt}</button>`;
  let btns;
  if(olg?.done)btns=`<p class="oall">${TICK_W} Minden kész, ügyes vagy!</p>`+B('close','Bezárás','sec');
  else if(fu||(phase==='main'&&f.answers==='yesno'))btns=B('yes',`${TICK_W} Igen`,'big')+B('no','Nem','big alt');
  else if(phase==='main'&&f.answers==='meal')btns=B('eat','Megyek, eszem valamit','big')+B('notyet','Még nem vagyok éhes, később eszem','sec');
  else btns=B('done',`${TICK_W} Kész`,'big')+B('later','Később','sec');
  const html=`<div class="omeas">${measHtml}</div><ul class="olist">${listHtml}</ul><div class="obtns">${btns}</div>`;
  if(html!==o._last){o._last=html;$('#oBody').innerHTML=html}
  $('#oMore').textContent=due.length>1?`Utána még ${due.length-1} emlékeztető következik`:'';
  const wasHidden=o.hidden;o.hidden=false;
  fitOverlay();
  // Felolvassa, amikor új emlékeztető jelenik meg, amikor újra szól, vagy amikor a következő kérdésre lép (pl. „Ettél már?”).
  const sk=`${id}|${phase}|${olg?.count}|${!!olg?.done}`;
  if(sk!==o._said||wasHidden){
    const prev=(o._said||'').split('|'),fresh=wasHidden||prev[0]!==id||prev[2]!==String(olg?.count);
    o._said=sk;speak(overText(id),fresh?ringMs(t):300);
  }
  if(wasHidden)o.querySelector('.obtns button')?.focus({preventScroll:true});
}
// Ha az emlékeztető nem fér ki a képernyőre, arányosan kisebb lesz (legfeljebb 55%-ig).
function fitOverlay(){
  const o=$('#over');if(o.hidden)return;
  for(let f=1;f>=0.549;f-=0.05){o.style.setProperty('--ofs',f.toFixed(2));if(o.scrollHeight<=o.clientHeight+1)return}
}
addEventListener('resize',fitOverlay);
$('#over').addEventListener('click',e=>{
  const b=e.target.closest('button');if(!b||!curOver)return;
  if(b.dataset.act)answer(curOver,b.dataset.act);
  else if(b.dataset.tick)tickItem(curOver,b.dataset.tick);
  else if(b.dataset.meas)openMeas(b.dataset.meas);
});

/* ---------- mérések beírása a kijelzőn ---------- */
// Saját, számológépszerű számbillentyűzet: így nem ugrik fel az iPad billentyűzete.
let measKind=null,MK={f:[],v:{},a:0};
function openMeas(kind){
  measKind=kind;
  MK={a:0,v:{v1:'',v2:'',v3:''},f:kind==='glucose'
    ?[{k:'v1',l:'Vércukor',u:'mmol/l',dec:true}]
    :[{k:'v1',l:'Felső',u:'Hgmm'},{k:'v2',l:'Alsó',u:'Hgmm'},{k:'v3',l:'Pulzus',u:'nem kötelező'}]};
  $('#mTitle').textContent=kind==='glucose'?'Mennyi lett a vércukrod?':'Mekkora lett a vérnyomásod?';
  $('#meas').classList.toggle('bp',kind==='bp');
  $('#mErr').textContent='';renderPad();$('#meas').hidden=false;
}
function renderPad(){
  const box=i=>{const f=MK.f[i],v=MK.v[f.k];return `<button type="button" class="mval${i===MK.a?' on':''}" data-f="${i}" aria-label="${f.l}: ${v||'üres'}">${v?esc(v):'<span class="ph">–</span>'}</button>`};
  $('#mFields').innerHTML=measKind==='glucose'
    ?`<div class="mrow">${box(0)}</div>`
    :`<div class="mrow">${box(0)}<span class="mslash" aria-hidden="true">/</span>${box(1)}</div><div class="mrow mpulse"><span>Pulzus:</span>${box(2)}</div>`;
}
function padKey(k){
  const f=MK.f[MK.a];if(!f)return;let c=MK.v[f.k];
  if(/^\d$/.test(k)){
    if(f.dec){const [a,b]=c.split(',');if(b!==undefined?b.length>=1:a.length>=2)return;c+=k}
    else{if(c.length>=3)return;c+=k}
    MK.v[f.k]=c;
    if(!f.dec&&c.length===3&&MK.a<MK.f.length-1)MK.a++;
  }else if(k===','){if(f.dec&&c&&!c.includes(','))MK.v[f.k]=c+','}
  else if(k==='back'){if(!c&&MK.a>0)MK.a--;else MK.v[f.k]=c.slice(0,-1)}
  else if(k==='next'){MK.a=(MK.a+1)%MK.f.length}
  $('#mErr').textContent='';renderPad();
}
$('#mFields').addEventListener('click',e=>{const b=e.target.closest('[data-f]');if(b){MK.a=+b.dataset.f;renderPad()}});
$('#mPad').addEventListener('click',e=>{const b=e.target.closest('[data-k]');if(b)padKey(b.dataset.k)});
document.addEventListener('keydown',e=>{
  if($('#meas').hidden)return;
  if(/^\d$/.test(e.key))padKey(e.key);else if(e.key===','||e.key==='.')padKey(',');
  else if(e.key==='Backspace')padKey('back');else if(e.key==='Tab'){e.preventDefault();padKey('next')}
  else if(e.key==='Enter')$('#mSave').click();else if(e.key==='Escape')$('#mCancel').click();
});
const num=id=>{const v=(MK.v[id.replace(/^m/,'')]||'').replace(',','.');return v===''||v==='.'?null:+v};
$('#mCancel').addEventListener('click',()=>{$('#meas').hidden=true});
$('#mSave').addEventListener('click',async()=>{
  const v1=num('mv1'),v2=num('mv2'),v3=num('mv3'),bad=x=>x===null||!isFinite(x);
  let err='';
  if(measKind==='glucose'){if(bad(v1)||v1<1||v1>35)err='Írd be a mért értéket, például 6,4.'}
  else if(bad(v1)||bad(v2)||v1<60||v1>260||v2<30||v2>160)err='Írd be a felső és az alsó értéket, például 130 és 80.';
  else if(v3!==null&&(!isFinite(v3)||v3<30||v3>220))err='A pulzus 30 és 220 között legyen, vagy hagyd üresen.';
  $('#mErr').textContent=err;if(err)return;
  const row={date:ymd(new Date()),kind:measKind,v1,v2:measKind==='bp'?v2:null,v3:measKind==='bp'?v3:null,by:isDisplay()?'A kijelzőn':(myName()||S.me),at:new Date().toISOString()};
  if(await write(()=>ok(sb.from('measurements').insert(row)))){
    S.meas=[row,...S.meas];$('#meas').hidden=true;o_reset();reload('meas');
    if(bpHigh(row)){say('Köszönöm, elmentettem. Ez az érték magas, ezért szóltam a családnak.');await bpAlert(row)}
    else say('Köszönöm, elmentettem.');
  }
});
$('#addGlu').addEventListener('click',()=>openMeas('glucose'));
$('#addBp').addEventListener('click',()=>openMeas('bp'));
const o_reset=()=>{$('#over')._last='';renderOverlay()};
function renderDisplay(){
  const now=new Date(),today=ymd(now),tom=ymd(addDays(now,1));
  const prow=p=>`<li><span class="t">${p.time?esc(fmtT(p.time)):'Egész nap'}</span><span class="what">${esc(p.title)}${p.note?`<br><span class="s">${esc(p.note)}</span>`:''}</span><span></span></li>`;
  const tp=S.programs.filter(p=>p.date===today),tm=S.programs.filter(p=>p.date===tom);
  $('#dProg').innerHTML=tp.length?tp.map(prow).join(''):'<li class="empty" style="display:block">Mára nincs program.</li>';
  $('#dTomorrowWrap').hidden=!tm.length;
  $('#dTom').innerHTML=tm.map(prow).join('');
  const tt=todaysTasks().filter(([id,t])=>trig(t)!=='nomotion'&&S.logs.get(id)?.outcome!=='skipped'&&S.logs.get(id)?.outcome!=='no_motion');
  $('#dRem').innerHTML=tt.length?tt.map(([id,t])=>{const st=status(id,t),lg=S.logs.get(id);const tm=lg?.count&&trig(t)!=='time'?fmtIso(lg.first_at):fmtT(t.time);return `<li class="${st.k==='done'?'done':st.k==='showing'?'now':''}"><span class="t">${esc(tm)}</span><span class="what">${esc(t.title)}${trig(t)==='motion'&&!lg?'<br><span class="s">Amikor erre jársz</span>':''}</span>${st.k==='done'?TICK:'<span></span>'}</li>`}).join(''):'<li class="empty" style="display:block">Mára nincs emlékeztető.</li>';
  fitDisplay(tm.length>0);
}
// Ha nem fér ki a nap, előbb kisebb betű, aztán eltűnik a holnap, aztán még kisebb betű, végül a kész emlékeztetők.
function fitDisplay(hasTomorrow){
  const ds=$('.dayside');if(!ds||!isDisplay())return;
  ds.classList.remove('hide-done');$('#dTomorrowWrap').hidden=!hasTomorrow;
  const over=()=>ds.scrollHeight>ds.clientHeight+1;
  const tryFs=(from,to)=>{for(let f=from;f>=to-0.001;f-=0.05){ds.style.setProperty('--fs',f.toFixed(2));if(!over())return true}return false};
  if(tryFs(1,0.8))return;
  $('#dTomorrowWrap').hidden=true;
  if(tryFs(0.8,0.6))return;
  ds.classList.add('hide-done');
  tryFs(0.8,0.6);
}
addEventListener('resize',()=>{if(isDisplay())renderDisplay()});
function clock(){
  const d=new Date();
  $('#clock').textContent=`${d.getHours()}:${pad(d.getMinutes())}`;
  $('#dayname').textContent=cap(d.toLocaleDateString(LOC,{weekday:'long'}));
  $('#datestr').textContent=d.toLocaleDateString(LOC,{year:'numeric',month:'long',day:'numeric'});
}
if(standalone)$('#fsBtn').hidden=true;
$('#fsBtn').addEventListener('click',async()=>{
  audio();const el=document.documentElement;
  try{
    if(document.fullscreenElement||document.webkitFullscreenElement)await (document.exitFullscreen||document.webkitExitFullscreen).call(document);
    else await (el.requestFullscreen||el.webkitRequestFullscreen).call(el);
  }catch{toast(isIOS?'iPaden add hozzá az oldalt a Főképernyőhöz, és onnan indítsd: így teljes képernyőn fut.':'Itt nem engedélyezett a teljes képernyő.')}
});
let wake=null;
async function keepAwake(){try{if(isDisplay()&&!wake&&navigator.wakeLock){wake=await navigator.wakeLock.request('screen');wake.addEventListener('release',()=>wake=null)}}catch{}}
document.addEventListener('visibilitychange',()=>{if(!document.hidden){keepAwake();tick()}});

/* ---------- a családi oldal rajzolása ---------- */
function renderFamily(){
  const al=S.alerts.slice(0,12);
  $('#fAlerts').innerHTML=al.length?al.map(a=>{
    const open=!a.ack&&!a.resolved;
    const sub=a.resolved?`Végül elkészült (${esc(fmtIso(a.resolved_at))})`+(a.resolved_by?`, ${esc(a.resolved_by)}`:''):a.ack?`${esc(a.ack_by||'Valaki')} intézi (${esc(fmtIso(a.ack_at))} óta)`:'Még senki nem válaszolt';
    const IP={unplugged:'Az iPad nincs töltőn',battery_low:'Az iPad akkumulátora lemerülőben',offline:'Az iPad nem jelentkezik'};
    const head=IP[a.kind]?IP[a.kind]:a.kind==='bp_high'?`Magas vérnyomás: ${a.title}`:a.kind==='meds'?`${a.title}: a gyógyszerek nincsenek kipipálva`:a.kind==='nomotion'?`${a.title}: nem volt mozgás`:a.kind==='motion_missed'?`${a.title}: kimaradt, nem volt mozgás`:`${a.title}: nincs válasz`;
    const meta=a.kind==='bp_high'?`${fmtDay(a.date)} · ${fmtT(a.time)}-kor mérve (riasztás ${BP_HIGH.sys}/${BP_HIGH.dia} felett)`:a.kind==='unplugged'?`${fmtDay(a.date)} · ${fmtT(a.time)} óta nincs töltőre dugva`:a.kind==='battery_low'?`${fmtDay(a.date)} · ${fmtT(a.time)}-kor 20% alá esett, és nincs töltőn`:a.kind==='offline'?`${fmtDay(a.date)} · ${fmtT(a.time)} óta nem jelentkezik: lemerült, kikapcsolt, bezárták az oldalt, vagy nincs internet`:a.kind==='meds'?`${fmtDay(a.date)} · ${fmtT(a.time)} óta nincs kipipálva minden gyógyszer · riasztás: ${fmtIso(a.at)}`:a.kind==='nomotion'||a.kind==='motion_missed'?`${fmtDay(a.date)} · ${fmtT(a.time)} óta nem érzékelt mozgást a kijelző · riasztás: ${fmtIso(a.at)}`:`${fmtDay(a.date)} · emlékeztető: ${fmtT(a.time)} · ${a.count}× jelent meg · riasztás: ${fmtIso(a.at)}`;
    return `<div class="card item alert ${open?'':'ok'}"><div><h3>${esc(head)}</h3><div class="meta">${esc(meta)}</div><div class="meta"><b>${sub}</b></div></div><div class="btns">${open?`<button type="button" data-ack="${esc(a.id)}">Intézem</button>`:''}</div></div>`;
  }).join(''):'<p class="note">Nincs riasztás. Ha egy emlékeztetőre a határig nem jön válasz, itt jelenik meg.</p>';

  const m=S.motion?.date===today()?S.motion:null,lm=lastMotion();
  const alive=detectorAlive();
  const dv=S.dev,seenAgo=dv?.seen_at?Date.now()-new Date(dv.seen_at).getTime():null;
  const power=dv?.charging===true?`töltőn (${fmtIso(dv.power_at)} óta)`:dv?.charging===false?(dv.low_at?`<b class="st-missed">lemerülőben, nincs töltőn</b>`:`<b class="st-missed">nincs töltőn (${fmtIso(dv.power_at)} óta)</b>`):'töltés: nincs adat (lásd lent: Az iPad töltésének figyelése)';
  $('#fIpad').innerHTML=`<h3>iPad</h3><div class="meta">${seenAgo===null?'A kijelző még nem jelentkezett. (Csak akkor jelentkezik, ha az iPaden a főképernyőn lévő ikonról indítod.)':seenAgo<10*60000?`<span class="st-done">Működik</span> (utoljára ${esc(fmtIso(dv.seen_at))}-kor jelentkezett)`:`<b class="st-missed">${esc(fmtIso(dv.seen_at))} óta nem jelentkezik</b>`} · ${power}</div>`;
  $('#fMotion').innerHTML=`<h3>Mozgás ma</h3><div class="meta"><b>${lm?`Először ${esc(fmtIso(m?.first_at||new Date(lm).toISOString()))}, utoljára ${esc(fmtIso(new Date(lm).toISOString()))}`:'Ma még nem érzékelt mozgást a kijelző.'}</b></div><div class="meta ${alive?'st-done':'st-missed'}">${alive?'A kamera most figyeli a mozgást.':`A kamera most ki van kapcsolva${m?.seen_at?` (utoljára ${esc(fmtIso(m.seen_at))}-kor futott)`:''}. Csak akkor kapcsol be, amikor egy emlékeztető mozgásra vár, ha a kijelzőn a „Mozgásérzékelés” automatikusra van állítva.`}</div>`;
  $('#fMeas').innerHTML=S.meas.length?S.meas.slice(0,30).map(m=>`<div class="card item"><div><h3>${esc(cap(MEAS[m.kind]||m.kind))}: ${bpHigh(m)?`<b class="st-missed">${esc(fmtMeas(m))} (magas)</b>`:esc(fmtMeas(m))}</h3><div class="meta">${esc(fmtDay(m.date))}, ${esc(fmtIso(m.at))}${m.by?` · ${esc(m.by)}`:''}</div></div><div class="btns"></div></div>`).join(''):'<p class="note">Még nincs mérés. A kijelzőn a mérés gombokkal lehet beírni, vagy itt lent.</p>';
  const tt=todaysTasks();
  $('#fToday').innerHTML=tt.length?tt.map(([id,t])=>{const st=status(id,t);const lgx=S.logs.get(id),its=allItems(t);const itl=its.length&&lgx?.count?`<div class="meta">${its.map(i=>`${(lgx.ticked||[]).includes(i.id)?'✓':'○'} ${esc(i.text)}`).join(' · ')}</div>`:'';
    return `<div class="card item"><div><h3>${esc(fmtWin(t))} · ${esc(t.title)}</h3><div class="meta st-${st.k}"><b>${esc(st.txt)}</b>${st.by?` · ${esc(st.by)}`:''}</div>${itl}</div><div class="btns">${st.k!=='done'&&trig(t)!=='nomotion'&&S.logs.get(id)?.outcome!=='skipped'?`<button type="button" class="ghost" data-done="${esc(id)}">Késznek jelölöm</button>`:''}</div></div>`}).join(''):'<p class="note">Mára nincs beállított emlékeztető.</p>';

  const all=[...S.tasks].sort((a,b)=>toMin(a[1].time)-toMin(b[1].time));
  $('#fTasks').innerHTML=all.length?all.map(([id,t])=>{
    const days=Array.isArray(t.days)?(t.days.length===7?'Minden nap':[1,2,3,4,5,6,0].filter(d=>t.days.includes(d)).map(d=>DAYS[d]).join(', ')):'';
    const p=PRI[t.priority]?t.priority:'normal';
    const k=trig(t),FB={none:'ha nincs mozgás, kimarad',show:`ha nincs mozgás, ${fmtT(t.until)}-kor akkor is megjelenik`,alert:`ha nincs mozgás, ${fmtT(t.until)}-kor riasztás`};
    const how=k==='nomotion'?`ha ${fmtT(t.time)} és ${fmtT(t.until)} között nincs mozgás, riasztás a családnak`
      :(k==='motion'?`az első mozgásra${t.until?` · ${FB[t.fallback]||FB.none}`:''} · `:'')+`${repMs(t)/60000} percenként, legfeljebb ${lim(t)}×${t.alert_family===false?' · riasztás nélkül':' · utána riasztás a családnak'}`;
    const fl=F(t),fx=[fl.meds.length?`gyógyszerek: ${fl.meds.join(', ')}`+(fl.alert_min?` (riasztás ${fl.alert_min} perc után)`:''):'',fl.items.length?`teendők: ${fl.items.join(', ')}`:'',fl.measures.length?`mérés: ${fl.measures.map(x=>MEAS[x]).join(', ')}`:'',fl.answers==='meal'?`étkezés, visszakérdez: „${fl.followup||'Ettél már?'}”`:fl.answers==='yesno'?'Igen / Nem kérdés':''].filter(Boolean).join(' · ');
    return `<div class="card item"><div><h3>${esc(fmtWin(t))} · ${esc(t.title)} ${k==='nomotion'?'<span class="chip high">Mozgásfigyelés</span>':`<span class="chip ${p}">${PRINAME[p]}</span>`}${k==='motion'?' <span class="chip normal">Mozgásra</span>':''}${t.active===false?' <span class="chip low">Szüneteltetve</span>':''}</h3><div class="meta">${esc(days)} · ${esc(how)}</div>${fx?`<div class="meta">${esc(fx)}</div>`:''}${t.note?`<div class="meta">${esc(t.note)}</div>`:''}</div><div class="btns"><button type="button" class="ghost" data-edit="${esc(id)}">Szerkesztés</button><button type="button" class="danger" data-del="${esc(id)}">Törlés</button></div></div>`;
  }).join(''):'<p class="note">Még nincs emlékeztető. Az elsőt lent veheted fel.</p>';

  $('#fProgs').innerHTML=S.programs.length?S.programs.slice(0,40).map(p=>`<div class="card item"><div><h3>${esc(p.title)}</h3><div class="meta">${esc(fmtDay(p.date))}${p.time?', '+esc(fmtT(p.time)):', egész nap'}</div>${p.note?`<div class="meta">${esc(p.note)}</div>`:''}</div><div class="btns"><button type="button" class="danger" data-pdel="${esc(p.id)}">Törlés</button></div></div>`).join(''):'<p class="note">Nincs tervezett program.</p>';

  $('#fMembers').innerHTML=S.members.map(e=>`<div class="card item"><div><h3 style="overflow-wrap:anywhere">${esc(e)}</h3>${e===S.me?'<div class="meta">Te</div>':''}</div><div class="btns">${e!==S.me?`<button type="button" class="danger" data-mdel="${esc(e)}">Törlés</button>`:''}</div></div>`).join('');
  $('#meText').textContent=S.me?`Belépve: ${S.me}`:'';
  $('#pwSetUser').value=S.me;
}

/* az iPad töltésfigyelésének beállítása: a Parancsok app ezeket a címeket hívja meg */
let devKeyLoaded=false;
async function loadDevKey(){
  if(devKeyLoaded||!sb)return;
  try{
    const key=await ok(sb.rpc('device_key'));if(!key)return;devKeyLoaded=true;
    const base=`${C.supabaseUrl}/functions/v1/device?key=${key}&event=`;
    $('#devUrls').innerHTML=[['unplugged','Töltő leválasztva'],['plugged','Töltő csatlakoztatva'],['low','Akkumulátorszint 20% alá esik']].map(([e,l])=>`<div class="devurl"><b>${l}:</b><code>${esc(base+e)}</code><button type="button" class="ghost" data-copy="${esc(base+e)}">Másolás</button></div>`).join('');
  }catch(e){console.warn(e)}
}
$('#devSetup').addEventListener('toggle',()=>{if($('#devSetup').open)loadDevKey()});
$('#devUrls').addEventListener('click',async e=>{const b=e.target.closest('[data-copy]');if(!b)return;try{await navigator.clipboard.writeText(b.dataset.copy);toast('Kimásolva.')}catch{toast('Nem sikerült másolni: nyomd hosszan a címet.')}});

/* családi műveletek */
const delArm=new Map();
function armed(key,btn){
  if(delArm.get(key)>Date.now())return true;
  delArm.set(key,Date.now()+4000);btn.textContent='Koppints újra a törléshez';
  setTimeout(()=>{if(btn.isConnected)btn.textContent='Törlés'},4000);return false;
}
$('#family').addEventListener('click',async e=>{
  const b=e.target.closest('button,a[data-jump]');if(!b)return;
  if(b.dataset.jump){e.preventDefault();document.getElementById(b.dataset.jump).scrollIntoView({behavior:matchMedia('(prefers-reduced-motion:reduce)').matches?'auto':'smooth'});return}
  const d=b.dataset;
  if(d.ack)ack(d.ack);
  else if(d.done)markDone(d.done,'Jelölte: '+(myName()||'család'));
  else if(d.edit)editTask(d.edit);
  else if(d.del&&armed('t'+d.del,b)){S.tasks.delete(d.del);render();await write(()=>ok(sb.from('tasks').delete().eq('id',d.del)))}
  else if(d.pdel&&armed('p'+d.pdel,b)){S.programs=S.programs.filter(p=>p.id!==d.pdel);render();await write(()=>ok(sb.from('programs').delete().eq('id',d.pdel)))}
  else if(d.mdel&&armed('m'+d.mdel,b)){S.members=S.members.filter(m=>m!==d.mdel);render();await write(()=>ok(sb.from('members').delete().eq('email',d.mdel)))}
});
const myName=()=>$('#myName').value.trim();
$('#myName').value=store.get('fam-name')||'';
$('#myName').addEventListener('change',()=>store.set('fam-name',myName()));
async function ack(id){
  silence();
  const iso=new Date().toISOString(),who=myName()||S.me||'Valaki';
  S.alerts=S.alerts.map(a=>a.id===id?{...a,ack:true,ack_by:who,ack_at:iso}:a);render();
  await write(()=>ok(sb.from('alerts').update({ack:true,ack_by:who,ack_at:iso}).eq('id',id)));
}

/* emlékeztető űrlap */
$('#f-days').innerHTML=[1,2,3,4,5,6,0].map(d=>`<label for="f-d${d}"><input type="checkbox" id="f-d${d}" checked> ${DAYS[d]}</label>`).join('');
/* 24 órás időválasztó: a telefon saját (esetleg AM/PM) időválasztója helyett óra és perc lista */
function initTimePickers(){
  for(const w of document.querySelectorAll('.tp')){
    const id=w.dataset.for,opt=w.dataset.opt==='1';
    const h=[...Array(24)].map((_,i)=>`<option value="${pad(i)}">${pad(i)}</option>`).join(''),m=[...Array(60)].map((_,i)=>`<option value="${pad(i)}">${pad(i)}</option>`).join('');
    w.innerHTML=`<select id="${id}-h" aria-label="óra">${opt?'<option value="">--</option>':''}${h}</select><span aria-hidden="true">:</span><select id="${id}-m" aria-label="perc">${opt?'<option value="">--</option>':''}${m}</select>`;
    const sh=w.querySelector(`#${id}-h`),sm=w.querySelector(`#${id}-m`),hid=$('#'+id);
    const upd=()=>{
      if(sh.value&&!sm.value)sm.value='00';
      if(!sh.value&&sm.value)sm.value='';
      hid.value=sh.value?`${sh.value}:${sm.value}`:'';
      hid.dispatchEvent(new Event('input',{bubbles:true}));
    };
    sh.addEventListener('change',upd);sm.addEventListener('change',upd);
  }
  tpSync();
}
function tpSync(){
  for(const w of document.querySelectorAll('.tp')){
    const id=w.dataset.for,[h,m]=($('#'+id).value||'').split(':');
    $(`#${id}-h`).value=h||'';$(`#${id}-m`).value=m||'';
  }
}
initTimePickers();
function formMode(){
  const k=$('#f-trig').value,u=$('#f-until').value;
  $('#f-time-l').textContent=k==='time'?'Időpont':'Ettől';
  $('#f-title-l').textContent=k==='nomotion'?'Megnevezés':'Mit kell tenni';
  $('#f-title').placeholder=k==='nomotion'?'Reggeli felkelés':'Vedd be a kék gyógyszert';
  $('#f-until-w').hidden=k==='time';
  $('#f-until-s').textContent=k==='nomotion'?'Ha eddig nincs mozgás, riasztást kap a család.':'Nem kötelező. Eddig vár a mozgásra.';
  $('#f-fb-w').hidden=k!=='motion'||!u;
  for(const sel of ['#f-note-w','#f-repgrid','#f-alert-w','#f-more'])$(sel).hidden=k==='nomotion';
  const a=$('#f-ans').value;
  $('#f-meal-w').hidden=a!=='meal';$('#f-no-w').hidden=a!=='yesno';
  $('#f-alertmin-w').hidden=!$('#f-meds').value.trim();
}
function explain(){
  formMode();tpSync();
  const k=$('#f-trig').value,r=Math.max(1,+$('#f-rep').value||10),l=Math.min(10,Math.max(1,+$('#f-lim').value||3)),t=$('#f-time').value||'09:00',u=$('#f-until').value;
  const al=$('#f-alert').checked;
  if(k==='nomotion'){$('#f-explain').textContent=u?`Ha ${fmtT(t)} és ${fmtT(u)} között a kijelző nem érzékel mozgást, ${fmtT(u)}-kor riasztást kapnak a családtagok telefonjai. Ha közben van mozgás, nincs riasztás.`:'Add meg, meddig várjon mozgásra.';return}
  if(k==='motion'){
    const fb=$('#f-fb').value;
    const win=u?`${fmtT(t)} és ${fmtT(u)} között`:`${fmtT(t)} után`;
    const tail=!u?'':fb==='show'?` Ha ${fmtT(u)}-ig nincs mozgás, akkor is megjelenik.`:fb==='alert'?` Ha ${fmtT(u)}-ig nincs mozgás, riasztást kapnak a családtagok.`:` Ha ${fmtT(u)}-ig nincs mozgás, aznap kimarad.`;
    $('#f-explain').textContent=`${win} akkor jelenik meg, amikor a kijelző először mozgást érzékel. Utána ${r} percenként ismétlődik, legfeljebb ${l}×${al?', aztán riasztást kap a család':''}.${tail}`;
    return;
  }
  const base=toMin(t),at=m=>{const x=(base+m)%1440;return `${Math.floor(x/60)}:${pad(x%60)}`};
  const shows=[...Array(l)].map((_,i)=>at(i*r));
  $('#f-explain').textContent=`Ha senki nem nyomja meg a Kész gombot, az emlékeztető ekkor jelenik meg: ${shows.join(', ')}`+(al?`. ${at(l*r)}-kor riasztást kapnak a családtagok telefonjai.`:'.');
}
for(const id of ['f-rep','f-lim','f-time','f-alert','f-trig','f-until','f-fb','f-ans','f-meds'])$('#'+id).addEventListener('input',explain);
function resetForm(){$('#taskForm').reset();$('#f-time').value='09:00';$('#f-more').open=false;$('#f-trig').value='time';$('#f-until').value='';$('#f-fb').value='none';$('#f-id').value='';$('#formTitle').textContent='Új emlékeztető';$('#f-cancel').hidden=true;$('#ferr').textContent='';explain()}
function editTask(id){
  const t=S.tasks.get(id);if(!t)return;
  $('#f-id').value=id;$('#f-title').value=t.title||'';$('#f-time').value=t.time||'09:00';$('#f-note').value=t.note||'';
  for(let d=0;d<7;d++)$('#f-d'+d).checked=(t.days||[]).includes(d);
  $('#f-rep').value=repMs(t)/60000;$('#f-lim').value=lim(t);$('#f-pri').value=PRI[t.priority]?t.priority:'normal';
  $('#f-alert').checked=t.alert_family!==false;$('#f-active').checked=t.active!==false;
  $('#f-trig').value=trig(t);$('#f-until').value=t.until||'';$('#f-fb').value=t.fallback||'none';
  const fl=F(t);$('#f-meds').value=fl.meds.join('\n');$('#f-items').value=fl.items.join('\n');$('#f-alertmin').value=fl.alert_min||90;
  $('#f-m-glucose').checked=fl.measures.includes('glucose');$('#f-m-bp').checked=fl.measures.includes('bp');
  $('#f-ans').value=fl.answers;$('#f-later').value=fl.later_min;$('#f-fq').value=fl.followup;$('#f-fmin').value=fl.followup_min;$('#f-notext').value=fl.no_text;
  $('#f-more').open=!!(fl.meds.length||fl.items.length||fl.measures.length||fl.answers!=='done');
  $('#formTitle').textContent='Emlékeztető szerkesztése';$('#f-cancel').hidden=false;explain();
  $('#taskForm').scrollIntoView({block:'start'});$('#f-title').focus({preventScroll:true});
}
$('#f-cancel').addEventListener('click',resetForm);
$('#taskForm').addEventListener('submit',async e=>{
  e.preventDefault();
  const days=[0,1,2,3,4,5,6].filter(d=>$('#f-d'+d).checked);
  const id=$('#f-id').value||('t'+Date.now().toString(36)+Math.random().toString(36).slice(2,6));
  const row={id,title:$('#f-title').value.trim().slice(0,100),time:$('#f-time').value,note:$('#f-note').value.trim(),days,
    repeat_min:Math.min(240,Math.max(1,Math.round(+$('#f-rep').value||10))),lim:Math.min(10,Math.max(1,Math.round(+$('#f-lim').value||3))),
    priority:$('#f-pri').value,alert_family:$('#f-alert').checked,active:$('#f-active').checked,updated_at:new Date().toISOString(),
    trigger:$('#f-trig').value,until:$('#f-trig').value==='time'?'':$('#f-until').value,fallback:'none'};
  if(row.trigger==='motion'&&row.until)row.fallback=$('#f-fb').value;
  const lines=id=>$(id).value.split('\n').map(x=>x.trim()).filter(Boolean).slice(0,12).map(x=>x.slice(0,60));
  row.flow={meds:lines('#f-meds'),items:lines('#f-items'),measures:['glucose','bp'].filter(k=>$('#f-m-'+k).checked),answers:$('#f-ans').value,
    alert_min:Math.min(600,Math.max(0,Math.round(+$('#f-alertmin').value||0))),later_min:Math.min(240,Math.max(1,Math.round(+$('#f-later').value||30))),
    followup:$('#f-fq').value.trim().slice(0,80),followup_min:Math.min(240,Math.max(1,Math.round(+$('#f-fmin').value||10))),no_text:$('#f-notext').value.trim().slice(0,80)};
  if(!row.flow.meds.length)row.flow.alert_min=0;
  if(row.trigger==='nomotion'){row.note='';row.alert_family=true}
  const err=!row.title?'Írd be, mire emlékeztessen.':!row.time?'Válassz időpontot.':!days.length?'Válassz legalább egy napot.'
    :row.trigger==='nomotion'&&!row.until?'Add meg, meddig várjon mozgásra.'
    :row.until&&toMin(row.until)<=toMin(row.time)?'Az „Eddig” időpont legyen későbbi, mint az „Ettől”.':'';
  $('#ferr').textContent=err;if(err)return;
  const old=S.tasks.get(id);
  S.tasks.set(id,row);render();resetForm();
  if(!await write(()=>ok(sb.from('tasks').upsert(row)))){if(old)S.tasks.set(id,old);else S.tasks.delete(id);render();$('#ferr').textContent='Nem sikerült menteni.'}
});
explain();

/* program űrlap */
$('#p-date').value=ymd(new Date());
$('#progForm').addEventListener('submit',async e=>{
  e.preventDefault();
  const row={date:$('#p-date').value,time:$('#p-time').value,title:$('#p-title').value.trim(),note:$('#p-note').value.trim()};
  const err=!row.title?'Írd be, mi lesz.':!row.date?'Válassz dátumot.':row.date<ymd(new Date())?'Mai vagy későbbi napot válassz.':'';
  $('#perr').textContent=err;if(err)return;
  if(await write(()=>ok(sb.from('programs').insert(row)))){$('#p-title').value='';$('#p-note').value='';$('#p-time').value='';tpSync();reload('day')}
  else $('#perr').textContent='Nem sikerült menteni.';
});

/* családtagok */
$('#memForm').addEventListener('submit',async e=>{
  e.preventDefault();
  const email=$('#m-email').value.trim().toLowerCase();
  const err=!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)?'Írj be egy érvényes e-mail címet.':S.members.includes(email)?'Ez a cím már a listán van.':'';
  $('#merr').textContent=err;if(err)return;
  if(await write(()=>ok(sb.from('members').insert({email})))){$('#m-email').value='';reload('members')}
});
async function signOut(){try{await sb.auth.signOut()}catch{}location.hash='';location.reload()}
$('#logout').addEventListener('click',signOut);
$('#deniedOut').addEventListener('click',signOut);

/* ---------- riasztás ezen a telefonon ---------- */
let alarmLoop=null,alarmFor=null;
let seen;try{seen=new Set(JSON.parse(store.get('fam-seen')||'[]'))}catch{seen=new Set()}
function onAlerts(){
  if(view()!=='family')return;
  const open=S.alerts.filter(a=>!a.ack&&!a.resolved);
  const fresh=open.filter(a=>!seen.has(a.id));
  if(fresh.length){
    alarmFor=fresh[0].id;
    const f=fresh[0];
    $('#alarmText').textContent=f.kind==='bp_high'?`Magas vérnyomás: ${f.title} (${fmtT(f.time)}-kor mérve)`:f.kind==='unplugged'?`Az iPad ${fmtT(f.time)} óta nincs töltőn`:f.kind==='battery_low'?'Az iPad akkumulátora lemerülőben, és nincs töltőn':f.kind==='offline'?`Az iPad ${fmtT(f.time)} óta nem jelentkezik`:f.kind==='meds'?`${f.title}: a gyógyszerek még nincsenek kipipálva`:f.kind==='nomotion'||f.kind==='motion_missed'?`${f.title}: ${fmtT(f.time)} óta nem volt mozgás a kijelzőnél`:`${f.title} (${fmtT(f.time)}): nincs válasz a kijelzőn`;
    $('#alarm').hidden=false;startAlarm();
  }else if(!open.some(a=>a.id===alarmFor))silence();
}
function startAlarm(){
  stopLoop();
  const go=()=>{chime(3,.6);try{navigator.vibrate?.([400,200,400,200,400])}catch{}};
  go();alarmLoop=setInterval(go,20000);
}
function stopLoop(){if(alarmLoop)clearInterval(alarmLoop);alarmLoop=null}
function silence(){
  stopLoop();$('#alarm').hidden=true;
  for(const a of S.alerts)if(!a.ack&&!a.resolved)seen.add(a.id);
  store.set('fam-seen',JSON.stringify([...seen].slice(-60)));
}
$('#alarmAck').addEventListener('click',()=>{if(alarmFor)ack(alarmFor)});
$('#alarmMute').addEventListener('click',silence);
$('#testSound').addEventListener('click',()=>{audio();setTimeout(()=>{if(!chime(3,.6))toast('A böngésző letiltotta a hangot. Koppints újra a gombra.');try{navigator.vibrate?.([300,150,300])}catch{}},120)});

/* ---------- push értesítés ---------- */
let swReg=null;
if('serviceWorker' in navigator)navigator.serviceWorker.register('sw.js').then(r=>{swReg=r;pushState()}).catch(e=>console.warn(e));
const b64u=s=>{const b=atob((s+'='.repeat((4-s.length%4)%4)).replace(/-/g,'+').replace(/_/g,'/'));return Uint8Array.from(b,c=>c.charCodeAt(0))};
const pushSupported=()=>'serviceWorker' in navigator&&'PushManager' in window&&'Notification' in window;
async function pushState(){
  const st=$('#pushState');
  if(!pushSupported()){
    st.textContent=isIOS&&!standalone?'iPhone-on és iPaden előbb add hozzá az oldalt a Főképernyőhöz (Megosztás → Főképernyőhöz adás), és onnan nyisd meg. Utána itt bekapcsolhatod az értesítéseket.':'Ez a böngésző nem tud értesítést küldeni. Tartsd nyitva az oldalt, hogy halld a riasztást.';
    $('#pushBtn').hidden=true;return;
  }
  const sub=swReg&&await swReg.pushManager.getSubscription().catch(()=>null);
  if(sub&&Notification.permission==='granted'){st.textContent='Be van kapcsolva: a telefon akkor is szól, ha ez az oldal nincs nyitva.';$('#pushBtn').hidden=true;$('#pushTest').hidden=false}
  else if(Notification.permission==='denied'){st.textContent='Az értesítések le vannak tiltva. A telefon beállításaiban engedélyezheted őket ennél az oldalnál.';$('#pushBtn').hidden=true}
}
$('#pushBtn').addEventListener('click',async()=>{
  const btn=$('#pushBtn');btn.disabled=true;
  try{
    const perm=await Notification.requestPermission();
    if(perm!=='granted'){toast('Nem engedélyezted az értesítéseket.');return}
    const reg=swReg||await navigator.serviceWorker.ready;
    const {data,error}=await sb.functions.invoke('notify',{body:{action:'key'}});
    if(error||!data?.publicKey)throw error||new Error('no key');
    let sub=await reg.pushManager.getSubscription();
    if(!sub)sub=await reg.pushManager.subscribe({userVisibleOnly:true,applicationServerKey:b64u(data.publicKey)});
    await ok(sb.from('push_subs').upsert({endpoint:sub.endpoint,sub:sub.toJSON(),email:S.me}));
    toast('Kész: ezen a telefonon bekapcsoltad az értesítéseket.');
  }catch(e){console.warn(e);toast('Nem sikerült bekapcsolni az értesítéseket. Próbáld újra.')}
  finally{btn.disabled=false;pushState()}
});
$('#pushTest').addEventListener('click',async()=>{
  const {data,error}=await sb.functions.invoke('notify',{body:{action:'test'}});
  toast(error?'Nem sikerült elküldeni.':data?.sent?'Elküldve. Pár másodpercen belül meg kell érkeznie.':'Ehhez a címhez nincs bekapcsolt telefon.');
});

/* ---------- belépés ---------- */
let loginEmail='';
const showForm=id=>{for(const f of ['#pwForm','#loginForm','#codeForm'])$(f).hidden=f!==id;$('#l-msg').textContent=''};
$('#toCode').addEventListener('click',()=>{$('#l-email').value=$('#pw-email').value;showForm('#loginForm')});
$('#toPw').addEventListener('click',()=>showForm('#pwForm'));
$('#pwForm').addEventListener('submit',async e=>{
  e.preventDefault();
  const email=$('#pw-email').value.trim().toLowerCase(),password=$('#pw-pass').value;
  if(!email||!password){$('#l-msg').textContent='Írd be az e-mail címed és a jelszavad.';return}
  $('#l-msg').textContent='Belépés…';
  const {error}=await sb.auth.signInWithPassword({email,password});
  if(error){console.warn(error);$('#l-msg').textContent=/invalid/i.test(error.message)?'Hibás e-mail cím vagy jelszó.':/rate|seconds|many/i.test(error.message)?'Túl sok próbálkozás. Várj egy kicsit.':'Nem sikerült belépni. Ellenőrizd az internetkapcsolatot.';return}
  $('#pw-pass').value='';$('#l-msg').textContent='';
});
$('#pwSet').addEventListener('submit',async e=>{
  e.preventDefault();
  const a=$('#pwNew').value,b=$('#pwNew2').value;
  const err=a.length<8?'A jelszó legyen legalább 8 karakter.':a!==b?'A két jelszó nem egyezik.':'';
  $('#pwerr').textContent=err;if(err)return;
  const {error}=await sb.auth.updateUser({password:a});
  if(error){console.warn(error);$('#pwerr').textContent=/same|different/i.test(error.message)?'Ez megegyezik a régi jelszóval. Válassz másikat.':/weak|short|characters/i.test(error.message)?'Ez a jelszó túl gyenge. Válassz hosszabbat.':'Nem sikerült menteni. Próbáld újra.';return}
  $('#pwNew').value='';$('#pwNew2').value='';$('#pwerr').textContent='';toast('A jelszavad elmentve.');
});
$('#loginForm').addEventListener('submit',async e=>{
  e.preventDefault();
  const email=$('#l-email').value.trim().toLowerCase();
  if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)){$('#l-msg').textContent='Írj be egy érvényes e-mail címet.';return}
  $('#l-msg').textContent='Küldés…';
  const {error}=await sb.auth.signInWithOtp({email,options:{shouldCreateUser:true,emailRedirectTo:location.href.split('#')[0]}});
  if(error){$('#l-msg').textContent=/rate|seconds/i.test(error.message)?'Túl sok kérés. Várj egy kicsit, és próbáld újra.':'Nem sikerült elküldeni a kódot. Próbáld újra.';console.warn(error);return}
  loginEmail=email;$('#loginForm').hidden=true;$('#codeForm').hidden=false;
  $('#l-msg').textContent=`Elküldtük a kódot ide: ${email}. Nézd meg a leveleidet (a Spam mappát is).`;
  $('#l-code').focus();
});
$('#codeForm').addEventListener('submit',async e=>{
  e.preventDefault();
  const raw=$('#l-code').value.trim();
  if(!raw){$('#l-msg').textContent='Írd be a kódot.';return}
  $('#l-msg').textContent='Ellenőrzés…';
  // A levélben lévő link is beilleszthető: abból a token_hash-t használjuk, így nem kell a linket megnyitni.
  let hash=null,ltype='magiclink';
  if(/token=/.test(raw)){try{const u=new URL(raw.replace(/&amp;/g,'&'));hash=u.searchParams.get('token');ltype=u.searchParams.get('type')||ltype}catch{}}
  const {error}=hash
    ?await sb.auth.verifyOtp({token_hash:hash,type:ltype==='signup'?'signup':ltype==='recovery'?'recovery':'magiclink'})
    :await sb.auth.verifyOtp({email:loginEmail,token:raw.replace(/\s/g,''),type:'email'});
  if(error){$('#l-msg').textContent='Hibás vagy lejárt kód. Kérj újat.';console.warn(error);return}
  $('#l-msg').textContent='';
});
$('#l-back').addEventListener('click',()=>showForm('#loginForm'));

let started=false;
async function onSession(session){
  if(DEMO&&started)return; // a bemutató alatt a memóriában futó adattár nem tud tagságot ellenőrizni
  if(!session){S.auth='login';route();return}
  S.me=(session.user.email||'').toLowerCase();
  let member=false;
  try{member=(await ok(sb.rpc('claim_first_member')))===true}catch(e){console.warn(e);toast('Nincs kapcsolat a szerverrel.')}
  if(!member){S.auth='denied';$('#deniedText').textContent=`Ezzel a címmel léptél be: ${S.me}.`;route();return}
  S.auth='in';
  if(!location.hash&&store.get('view'))history.replaceState(null,'','#'+store.get('view'));
  if(DEMO&&!started){try{await startDemo()}catch(e){console.warn(e);toast('A bemutatót nem sikerült elindítani.')}}
  route();
  if(!started){started=true;listen()}
}

/* ---------- bemutató: egy nap lejátszása a kijelzőn, mentés és értesítés nélkül ---------- */
// A valódi emlékeztetőket és programokat egyszer beolvassa, aztán egy memóriában futó adattárral és
// átállított órával dolgozik. Semmi nem kerül a szerverre, a család nem kap értesítést.
function memoryClient(seed){
  const db={tasks:[],logs:[],alerts:[],programs:[],members:[],motion_days:[],push_subs:[],measurements:[],display_status:[],...seed};
  const key={tasks:'id',logs:'id',alerts:'id',programs:'id',members:'email',motion_days:'date',push_subs:'endpoint',measurements:'id',display_status:'id'};
  const defaults={alerts:{ack:false,resolved:false,pushed:false,kind:'reminder'},logs:{done:false,alerted:false,ticked:[],phase:'main',next_at:null,meds_alerted:false,count:0}};
  const subs=[];const emit=t=>setTimeout(()=>subs.forEach(cb=>cb({table:t})),10);
  const val=v=>v===null||v===undefined?'':String(v);
  function Q(t){this.t=t;this.f=[];this.op='select'}
  Q.prototype={
    select(){return this},eq(c,v){this.f.push(r=>val(r[c])===val(v));return this},gte(c,v){this.f.push(r=>val(r[c])>=val(v));return this},
    lt(c,v){this.f.push(r=>val(r[c])<val(v));return this},gt(c,v){this.f.push(r=>+r[c]>+v);return this},in(c,vs){this.f.push(r=>vs.map(val).includes(val(r[c])));return this},
    order(c,o){this.ord=[c,o?.ascending!==false];return this},limit(n){this.lim=n;return this},maybeSingle(){this.single=true;return this},
    upsert(p,o){this.op='upsert';this.p=p;this.o=o||{};return this},insert(p){this.op='insert';this.p=p;this.o={};return this},
    update(p){this.op='update';this.p=p;return this},delete(){this.op='delete';return this},
    run(){
      const T=db[this.t]||(db[this.t]=[]),k=key[this.t]||'id',m=r=>this.f.every(f=>f(r));
      if(this.op==='select'){let r=T.filter(m).map(x=>({...x}));if(this.ord){const [c,a]=this.ord;r.sort((x,y)=>(val(x[c])<val(y[c])?-1:val(x[c])>val(y[c])?1:0)*(a?1:-1))}if(this.lim)r=r.slice(0,this.lim);return {data:this.single?(r[0]||null):r,error:null}}
      if(this.op==='upsert'||this.op==='insert'){const out=[];for(const p of [].concat(this.p)){const row={...p};if(!row[k])row[k]=Math.random().toString(36).slice(2);const i=T.findIndex(r=>r[k]===row[k]);if(i>=0){if(this.op==='insert')return {data:null,error:{message:'duplicate'}};if(!this.o.ignoreDuplicates)T[i]={...T[i],...row}}else{const n={...(defaults[this.t]||{}),...row};T.push(n);out.push(n)}}emit(this.t);return {data:out,error:null}}
      if(this.op==='update'){const r=T.filter(m);r.forEach(x=>Object.assign(x,this.p));emit(this.t);return {data:r,error:null}}
      if(this.op==='delete'){db[this.t]=T.filter(r=>!m(r));emit(this.t);return {data:null,error:null}}
    },
    then(a,b){return Promise.resolve().then(()=>this.run()).then(a,b)}
  };
  return {
    from:t=>new Q(t),rpc:async()=>({data:null,error:null}),
    channel(){const ch={on(_,__,cb){subs.push(cb);return ch},subscribe(cb){setTimeout(()=>cb('SUBSCRIBED'),0);return ch}};return ch},
    functions:{invoke:async(n,o)=>{const b=o?.body||{};if(b.action==='alert'){const a=db.alerts.find(x=>x.id===b.id);if(a)demoNotice(a)}return {data:{sent:0},error:null}}},
    auth:{signOut:async()=>({})},
  };
}
const D={steps:[],i:-1,base:0,anchor:0};
function startClock(){
  const Real=Date;
  class SimDate extends Real{constructor(...a){if(a.length)super(...a);else super(D.base+(Real.now()-D.anchor))}static now(){return D.base+(Real.now()-D.anchor)}}
  window.Date=SimDate;D.Real=Real;
}
const hm=m=>`${Math.floor(m/60)}:${pad(m%60)}`;
function setClock(min){const d=new D.Real();d.setHours(Math.floor(min/60),min%60,30,0);D.base=d.getTime();D.anchor=D.Real.now()}
async function startDemo(){
  const [tasks,programs]=await Promise.all([ok(sb.from('tasks').select('*')),ok(sb.from('programs').select('*'))]);
  sb=memoryClient({tasks,programs});
  startClock();setClock(5*60+55);
  document.body.classList.add('demo');
  const st=[];
  for(const t of tasks.filter(t=>t.active!==false).sort((a,b)=>toMin(a.time)-toMin(b.time))){
    const k=trig(t),from=toMin(t.time);
    if(k==='nomotion')st.push({at:from,cap:`A kijelző figyelni kezdi, van-e mozgás ${fmtT(t.until)}-ig („${t.title}”). Ha nincs, a család riasztást kapna.`});
    else if(k==='motion')st.push({at:from+15,motion:true,id:t.id,cap:`Valaki elmegy a kijelző előtt. Ezért jelenik meg: „${t.title}”`});
    else st.push({at:from,id:t.id,cap:`Eljött az ideje: „${t.title}”`});
  }
  st.sort((a,b)=>a.at-b.at);
  D.steps=[{at:5*60+55,cap:'Bemutató: így telik egy nap a kijelzőn. A „Következő” a nap következő eseményére ugrik, a „+10 perc” előre teker. A gombokat nyugodtan nyomkodd: semmi nem mentődik, és a család nem kap értesítést.'},...st,{at:22*60,cap:'Vége a napnak. A „Kilépés” visszavisz a valódi kijelzőhöz.'}];
  $('#demoBar').hidden=false;demoShow(0);
}
function demoCaption(txt){$('#demoCap').textContent=`${hm(new Date().getHours()*60+new Date().getMinutes())} · ${txt}`}
async function demoShow(i){
  D.i=Math.min(i,D.steps.length-1);const s=D.steps[D.i];
  const cur=new Date().getHours()*60+new Date().getMinutes();
  if(s.at>cur)setClock(s.at);
  demoCaption(s.cap);$('#demoAlert').textContent='';
  if(s.motion)onMotion();
  await demoTick();await new Promise(r=>setTimeout(r,800));renderOverlay();
  if(s.id&&curOver&&curOver!==s.id&&!$('#over').hidden)$('#demoAlert').textContent+=(($('#demoAlert').textContent)?' ':'')+'Elöl még egy korábbi, be nem fejezett emlékeztető látszik; ha kész, utána jön ez.';
  $('#demoNext').hidden=D.i>=D.steps.length-1;
}
async function demoTick(){clock();await tick();renderDisplay();renderOverlay();renderMotion()}
function demoNotice(a){
  if(a.kind==='bp_high'){const el=$('#demoAlert');el.textContent=`${el.textContent?el.textContent+' ':''}Most a családtagok telefonja riasztást kapna: magas vérnyomás, ${a.title}.`;return}
  const what=a.kind==='meds'?'a gyógyszerek nincsenek kipipálva':a.kind==='nomotion'?'nem volt mozgás':a.kind==='motion_missed'?'nem volt mozgás, az emlékeztető kimaradt':'nem jött válasz a kijelzőn';
  const el=$('#demoAlert');el.textContent=`${el.textContent?el.textContent+' ':''}Most a családtagok telefonja riasztást kapna: „${a.title}”: ${what}.`;
}
if(DEMO){
  $('#demoNext').addEventListener('click',()=>demoShow(D.i+1));
  $('#demoPlus').addEventListener('click',async()=>{const cur=new Date().getHours()*60+new Date().getMinutes();if(cur+10<24*60){D.base=Date.now()+10*60000+3000;D.anchor=D.Real.now()}demoCaption('10 perccel később.');$('#demoAlert').textContent='';await demoTick();
    while(D.i+1<D.steps.length&&D.steps[D.i+1].at<=cur+10)D.i++;});
  $('#demoExit').addEventListener('click',()=>{location.replace(location.pathname+'#display');location.reload()});
}

/* ---------- nézetváltás és időzítés ---------- */
function render(){
  const v=view();
  if(v==='display')renderDisplay();
  else if(v==='family')renderFamily();
}
function route(){
  const v=view();
  for(const s of document.querySelectorAll('[data-view]'))s.hidden=s.dataset.view!==v;
  document.documentElement.classList.toggle('kiosk',v==='display');
  $('#soundhint').hidden=true;
  if(v==='display'||v==='family')store.set('view',v);
  if(v!=='family')stopLoop();
  render();renderOverlay();
  if(v==='display'){clock();keepAwake();tick();renderMotion();heartbeat(true)}
  else if(M.on)motionStop(true);
  if(v==='family'){onAlerts();pushState()}
  scrollTo(0,0);
}
// A fali kijelző nem görgethető és nem nagyítható; csak a teljes képernyős emlékeztető görgethető, ha nem fér ki.
const kiosk=()=>document.documentElement.classList.contains('kiosk');
document.addEventListener('touchmove',e=>{if(kiosk()&&!e.target.closest('#over,#meas'))e.preventDefault()},{passive:false});
for(const ev of ['gesturestart','gesturechange'])document.addEventListener(ev,e=>{if(kiosk())e.preventDefault()});
addEventListener('hashchange',()=>{if(/access_token|error_description/.test(location.hash))return;if(location.hash==='#demo'||DEMO){location.reload();return}route()});
setInterval(()=>{if(isDisplay()){clock();renderDisplay();renderOverlay();renderMotion()}},5000);
setInterval(tick,15000);

if(!C.supabaseUrl||!C.supabaseKey||!window.supabase){
  document.body.innerHTML='<p style="padding:24px;font-size:20px">Az oldal beállítása nincs kész, vagy nem töltődött be. Ellenőrizd az internetkapcsolatot, és töltsd újra.</p>';
}else{
  sb=window.supabase.createClient(C.supabaseUrl,C.supabaseKey,{auth:{persistSession:true,autoRefreshToken:true,detectSessionInUrl:true,flowType:'implicit'}});
  sb.auth.onAuthStateChange((ev,session)=>{
    if(ev==='INITIAL_SESSION'||ev==='SIGNED_IN'||ev==='SIGNED_OUT')setTimeout(()=>onSession(session),0);
  });
}
}
