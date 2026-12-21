/* ===== Drive store: petravanta's apps =====
   Canonical copy: https://github.com/petravanta/general/blob/main/shared/drive-store.js (see STANDARDS.md, "Data lives in Google Drive").
   Apps load it by URL (STANDARDS.md, "Shared code"), after google-token.js. This is version 1 of its interface and storage:
   change it only in ways every app keeps working with, and keep reading what earlier versions saved. Anything else
   goes in a new drive-store-v2.js that apps move to one at a time.
   Keeps an app's data in one JSON file in the user's Google Drive, at petravanta/<App name>/<file> (drive.file scope: the apps
   only see files they created). A file saved before folders existed is moved there once, on the first connect.
   The browser keeps a copy of the last data, so the app opens straight away even when the hour-long Google sign-in has run out,
   and changes that haven't reached Drive yet (for example while offline). The first tap after that reconnects, merges with
   Drive's copy and saves. */
function DriveStore(o){
  // o: {clientId, file:'App data.json', folder:'App name' (default: file without ' data.json'), app:'app-id', key:'localStorage prefix', empty:()=>data, merge:(remote,local)=>data,
  //     onChange:()=>{}, onRemote:data=>{} (Drive's copy changed what the app shows)}
  const API='https://www.googleapis.com';
  const get=k=>{try{return JSON.parse(localStorage.getItem(o.key+'.'+k)||'null')}catch(e){return null}};
  const put=(k,v)=>{try{v==null?localStorage.removeItem(o.key+'.'+k):localStorage.setItem(o.key+'.'+k,JSON.stringify(v));return true}catch(e){return false}};
  const S={problem:null,retry:0,token:null,exp:0,email:get('email')||'',fileId:get('file'),folderId:get('folder'),known:!!get('known'),data:null,stale:false,busy:false,err:null,last:null,timer:null,ask:0,rev:0,done:0,again:false};
  // The app's own token from before tokens were shared; good until it runs out
  const t=get('token'); if(t&&t.exp>Date.now()){S.token=t.token;S.exp=t.exp} put('token',null);
  if(S.known){const c=get('copy')||get('pending'); if(c){S.data=c; S.stale=true}}
  // Load Google's script now: if it only starts loading on the tap, the browser may block its window
  if(o.clientId&&S.known) GoogleToken.gis().catch(()=>{});
  const live=()=>{
    const g=GoogleToken.get(S.email); if(g&&g.exp>S.exp){S.token=g.token;S.exp=g.exp}
    return !!S.token&&Date.now()<S.exp;
  };
  const note=()=>{try{o.onChange&&o.onChange()}catch(e){}};
  // Opens Google's window, so call this from a tap. For an account that already agreed, the window closes by itself.
  // A first connect suggests the account the other apps use; after that, the account this app connected with.
  async function signIn(){
    const r=await GoogleToken.request({clientId:o.clientId,hint:S.email||(S.known?'':GoogleToken.lastEmail),prompt:S.known||GoogleToken.lastEmail?'':'consent'});
    S.token=r.token; S.exp=r.exp; S.known=true; put('known',true);
    if(r.email&&r.email!==S.email){S.email=r.email; put('email',r.email)}
  }
  // Google asks apps to back off when it is busy: 429, a 403 whose reason is a rate limit, or a 5xx. Wait and try again,
  // longer each time with a random spread (Google's advice), up to 4 tries, then leave it to flush()'s later retry.
  const wait=ms=>new Promise(r=>setTimeout(r,ms));
  // A failed response as {code:'http', status, reason: Google's reason (e.g. 'userRateLimitExceeded'), msg: Google's message}
  async function failure(r){
    let reason='', msg='';
    try{const j=(await r.json()).error||{}; reason=((j.errors||[])[0]||{}).reason||j.status||''; msg=j.message||''}catch(e){}
    return {code:'http',status:r.status,reason,msg};
  }
  async function call(path,opt={}){
    for(let n=0;;n++){
      if(!live()) throw {code:'expired'};
      let r; try{r=await fetch(API+path,{...opt,headers:{...(opt.headers||{}),Authorization:'Bearer '+S.token}})}catch(e){throw {code:'offline'}}
      if(r.status===401){S.token=null; S.exp=0; GoogleToken.forget(S.email); throw {code:'expired'}}
      if(r.ok) return r;
      const e=await failure(r), k=kind(e);
      if(n<3&&(k==='busy'||k==='server')){
        const ra=Number(r.headers.get('Retry-After')), ms=ra>0?Math.min(ra,60)*1000:(2**n)*1000+Math.random()*1000;
        S.problem=explain(e,ms); note(); await wait(ms); continue;
      }
      throw e;
    }
  }
  // What went wrong, in words a person can act on. See STANDARDS.md, "When Google Drive says no".
  function kind(e){
    if(!e||e.code==='expired') return null;
    if(e.code==='offline') return 'offline';
    const s=e.status, r=e.reason||'';
    if(/storageQuotaExceeded/.test(r)) return 'full';
    if(s===429||/rateLimitExceeded|quotaExceeded|dailyLimitExceeded|RESOURCE_EXHAUSTED/i.test(r)) return 'busy';
    if(s===403) return 'denied';
    if(s===404) return 'missing';
    if(s>=500) return 'server';
    return 'http';
  }
  const TEXT={
    offline:'Offline · changes save to Drive when you’re back online',
    busy:'Google Drive is busy · trying again by itself',
    server:'Google Drive had a problem on its side · trying again by itself',
    full:'Your Google Drive is full · free up space and the app saves again',
    denied:'Google Drive didn’t allow this · disconnect and connect Google Drive again, and tick the Drive box',
    missing:'Couldn’t find this app’s file in Google Drive · trying again',
    http:'Google Drive didn’t accept the change · trying again'};
  // retryIn: ms until the next try, or 0 when it waits for the person (a tap, a reconnect, the connection coming back)
  function explain(e,retryIn){
    const k=kind(e); if(!k) return null;
    return {kind:k,status:e.status||0,reason:e.reason||'',message:e.msg||'',retrying:retryIn>0,retryAt:retryIn>0?new Date(Date.now()+retryIn):null,at:new Date(),
      text:TEXT[k]+(e.status?` (${e.status}${e.reason?' '+e.reason:''})`:'')};
  }
  // Retried by flush(): every kind except offline (waits for 'online'), full and denied (wait for the person)
  const AGAIN={busy:1,server:1,missing:1,http:1};
  // Files live in petravanta/<App name>/ in the user's Drive (STANDARDS.md, "Where it lives").
  // Every app shares one OAuth client, so they all see the one petravanta folder whichever app made it.
  const ROOT='petravanta', SUB=o.folder||o.file.replace(/ data\.json$/i,'');
  const FOLDER='application/vnd.google-apps.folder', qs=v=>"'"+String(v).replace(/\\/g,'\\\\').replace(/'/g,"\\'")+"'";
  async function folder(name,parent){
    const q=encodeURIComponent(`name=${qs(name)} and mimeType='${FOLDER}' and ${qs(parent)} in parents and trashed=false`);
    const j=await (await call(`/drive/v3/files?q=${q}&orderBy=createdTime&fields=files(id)`)).json();
    if(j.files&&j.files[0]) return j.files[0].id; // two apps racing may make two; the oldest wins from then on
    return (await (await call('/drive/v3/files?fields=id',{method:'POST',headers:{'Content-Type':'application/json'},
      body:JSON.stringify({name,mimeType:FOLDER,parents:[parent]})})).json()).id;
  }
  async function home(){
    if(S.folderId) return S.folderId;
    S.folderId=await folder(SUB,await folder(ROOT,'root')); put('folder',S.folderId); return S.folderId;
  }
  // One-time move of a file saved before folders (in My Drive's root) into the app's folder. Moving keeps the file's id,
  // so other devices that remember it carry on.
  async function tidy(id){
    if(get('moved')===id) return;
    const dir=await home(), f=await (await call(`/drive/v3/files/${id}?fields=parents`)).json(), from=(f.parents||[]).filter(p=>p!==dir);
    if((f.parents||[]).indexOf(dir)<0) await call(`/drive/v3/files/${id}?addParents=${dir}`+(from.length?`&removeParents=${from.join(',')}`:'')+'&fields=id',
      {method:'PATCH',headers:{'Content-Type':'application/json'},body:'{}'});
    put('moved',id);
  }
  async function find(){
    if(S.fileId){try{const j=await (await call(`/drive/v3/files/${S.fileId}?fields=id,trashed`)).json(); if(!j.trashed){await tidy(S.fileId); return S.fileId}}catch(e){if(e.code!=='http') throw e}}
    const dir=await home(), name=`name=${qs(o.file)} and trashed=false`, list=async q=>
      (await (await call(`/drive/v3/files?q=${encodeURIComponent(q)}&orderBy=modifiedTime desc&fields=files(id)`)).json()).files||[];
    // The app's folder first, then anywhere else this app can see (a copy saved before folders)
    const hit=(await list(`${name} and ${qs(dir)} in parents`))[0]||(await list(name))[0];
    S.fileId=hit?hit.id:null; put('file',S.fileId); if(S.fileId) await tidy(S.fileId); return S.fileId;
  }
  // Safety net: before this browser writes over Drive's copy with a merge, keep that copy here (backup()), so a bad
  // merge can be undone. Drive also keeps about 30 days of the file's earlier versions (File → Manage versions).
  const keep=remote=>{if(remote) put('backup',{at:new Date().toISOString(),data:remote})};
  async function read(){const id=await find(); return id?(await call(`/drive/v3/files/${id}?alt=media`)).json():null}
  async function write(data){
    const body=JSON.stringify({app:o.app,saved:new Date().toISOString(),...data}), up=id=>call(`/upload/drive/v3/files/${id}?uploadType=media`,{method:'PATCH',headers:{'Content-Type':'application/json'},body});
    // The file id is known after the first load: write straight to it, and only look for the file again if Drive says it is gone
    if(S.fileId){try{await up(S.fileId);return}catch(e){if(!(e.code==='http'&&e.status===404)) throw e; S.fileId=null; put('file',null)}}
    const id=await find();
    if(id){await up(id);return}
    const b='b'+Math.random().toString(36).slice(2), meta=JSON.stringify({name:o.file,mimeType:'application/json',parents:[await home()]});
    const j=await (await call('/upload/drive/v3/files?uploadType=multipart&fields=id',{method:'POST',headers:{'Content-Type':'multipart/related; boundary='+b},
      body:`--${b}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${meta}\r\n--${b}\r\nContent-Type: application/json\r\n\r\n${body}\r\n--${b}--`})).json();
    S.fileId=j.id; put('file',j.id);
  }
  // Merge Drive's copy in before every write, never only when this browser's copy is known to be old. A tab or
  // installed app can sit open for days while another device saves (a workout, a note); when it later saves, it has to
  // add to what Drive has rather than write its older copy over it. One small read per save is the price.
  // Returns Drive's copy as read, or null when there is no file yet.
  async function catchUp(){
    const remote=await read(); S.stale=false;
    if(!remote) return null;
    const before=JSON.stringify(S.data), merged=o.merge(remote,S.data);
    if(JSON.stringify(merged)===before) return remote;
    keep(remote); S.data=merged; put('copy',S.data);
    try{o.onRemote&&o.onRemote(S.data)}catch(e){}
    return remote;
  }
  // Every write makes a new version in Drive's history, so don't write what Drive already has. Compares the data
  // only: the 'app' and 'saved' stamps that write() adds don't count, and key order doesn't matter.
  const canon=v=>Array.isArray(v)?'['+v.map(canon).join(',')+']':v&&typeof v==='object'?
    '{'+Object.keys(v).filter(k=>v[k]!==undefined).sort().map(k=>JSON.stringify(k)+':'+canon(v[k])).join(',')+'}':JSON.stringify(v===undefined?null:v);
  const same=(remote,data)=>{if(!remote) return false; const {app,saved,...r}=remote; return canon(r)===canon(data)};
  // Changes not yet in Drive: a save() since the last write that reached it, or ones left from an earlier visit
  const dirty=()=>S.rev!==S.done||!!get('pending');
  // S.rev counts save() calls, so a save that lands while a write is on its way is written next, not dropped.
  // flush() runs on every hide, reconnect and 'online', so with nothing waiting it does nothing: no read, no write.
  async function flush(){
    clearTimeout(S.timer); if(!S.data||!dirty()) return;
    if(S.busy){S.again=true; return}
    if(!live()){note();return}
    S.busy=true; S.again=false; note(); const rev=S.rev;
    try{
      const remote=await catchUp(); if(!same(remote,S.data)) await write(S.data); S.err=null; S.problem=null; S.last=new Date(); S.retry=0;
      if(S.rev===rev){S.done=rev; put('pending',null)} else S.again=true;
    }
    catch(e){
      S.err=e.code==='expired'?null:e.code==='offline'?'offline':'error';
      // Drive was busy or failed: try again by itself, 30 s, then 1, 2, 4, up to 5 minutes apart
      const again=!!AGAIN[kind(e)]; if(again){S.retry=Math.min((S.retry||15000)*2,300000); clearTimeout(S.timer); S.timer=setTimeout(flush,S.retry)}
      S.problem=explain(e,again?S.retry:0); S.again=false;
    }
    finally{S.busy=false; note(); if(S.again){S.again=false; clearTimeout(S.timer); S.timer=setTimeout(flush,500)}}
  }
  // Load: Drive's copy, merged with any changes this browser hadn't saved yet. Creates the file on first use.
  async function load(interactive){
    if(!live()){ if(!interactive) throw {code:'expired'}; await signIn() }
    S.busy=true; note();
    const pending=get('pending'), rev=S.rev;
    try{
      const remote=await read();
      let data=remote?o.merge(remote,o.empty()):o.empty();
      if(pending){keep(remote); data=o.merge(pending,data)}
      S.data=data; S.stale=false; S.err=null; S.problem=null; S.last=new Date(); put('copy',data);
      if(!remote||(pending&&!same(remote,data))) await write(data);
      if(pending) put('pending',null); S.done=rev;
      return data;
    }catch(e){
      // offline with unsaved changes: carry on from them; they go to Drive once the connection is back
      if(e.code==='offline'&&pending){S.data=o.merge(pending,o.empty()); S.stale=true; S.err='offline'; S.problem=explain(e,0); return S.data}
      S.err=e.code==='offline'?'offline':e.code==='expired'?null:'error'; S.problem=explain(e,0); throw e;
    }finally{S.busy=false; note()}
  }
  // Pick up changes made on another device
  async function refresh(){
    if(!live()||S.busy||!S.data) return false;
    try{const r=await read(); if(!r) return false; const before=JSON.stringify(S.data); S.data=o.merge(r,S.data); S.stale=false; S.problem=null; put('copy',S.data); return JSON.stringify(S.data)!==before}
    catch(e){return false}
  }
  function save(data){S.data=data; S.rev++; put('copy',data); if(!put('pending',data)) {/* storage full or blocked: Drive still gets it */} clearTimeout(S.timer); S.timer=setTimeout(flush,1500); note()}
  function signOut(){
    GoogleToken.forget(S.email);
    S.token=null; S.exp=0; S.data=null; S.stale=false; S.problem=null; S.email=''; ['known','file','folder','moved','pending','copy','email','backup'].forEach(k=>put(k,null)); S.known=false; note();
  }
  // Tokens last an hour. Renew on a tap when it is close to running out or gone, then save anything waiting.
  document.addEventListener('click',e=>{
    if(!o.clientId||!S.known||e.target.closest('[data-drive]')) return;
    live(); if(S.exp-Date.now()>10*60000||Date.now()-S.ask<60000) return;
    S.ask=Date.now(); signIn().then(flush).catch(()=>note());
  },true);
  // Another app or tab reconnected this account: carry on with its token
  GoogleToken.onChange(()=>{if(S.known&&S.data&&live()) flush(); else note()});
  document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='hidden') flush()});
  window.addEventListener('online',()=>flush());
  function status(){
    if(!S.data) return '';
    if(S.problem&&S.problem.retrying&&S.busy) return S.problem.text; // backing off inside a save
    if(S.busy) return 'Saving to Google Drive…';
    const waiting=!!get('pending');
    if(S.problem&&live()) return S.problem.text;
    if(S.err==='offline') return TEXT.offline;
    if(!live()) return waiting?'Tap anywhere to save to Google Drive':'Tap anywhere to reconnect Google Drive';
    if(waiting) return 'Saving to Google Drive…';
    return 'Saved to Google Drive'+(S.last?' · '+S.last.toLocaleTimeString([],{hour:'numeric',minute:'2-digit'}):'');
  }
  // backup(): {at, data}, Drive's copy from just before this browser last merged into it, or null
  // folder(): the id of petravanta/<App name>/, made if missing, for anything else the app saves to Drive (Google Docs, photos)
  // problem: null when all is well, else {kind, text, status, reason, message, retrying, retryAt, at} (STANDARDS.md, "When Google Drive says no")
  return {load,save,flush,refresh,signIn,signOut,status,live,folder:home,explain,backup:()=>get('backup'),get problem(){return S.problem},
    get data(){return S.data}, get known(){return S.known}, get configured(){return !!o.clientId}, get file(){return o.file},
    get needsTap(){return !!S.data&&!live()}};
}
/* ===== end Drive store ===== */
