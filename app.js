{
const $=id=>document.getElementById(id);
const LAND=()=>matchMedia('(min-width:1000px),(orientation:landscape) and (max-height:600px)').matches;
const CATALOG=[
 {id:'ode',t:'Ode to Joy',c:'Beethoven',lv:'Beginner',f:'scores/ode-to-joy.musicxml',bpm:100},
 {id:'minuet',t:'Minuet in G',c:'Petzold, long credited to Bach',lv:'Beginner',f:'scores/minuet-in-g.musicxml',bpm:120},
 {id:'elise',t:'Für Elise',c:'Beethoven',lv:'Intermediate',f:'scores/fur-elise.musicxml',bpm:78},
 {id:'gym',t:'Gymnopédie No. 1',c:'Satie',lv:'Intermediate',f:'scores/gymnopedie-1.musicxml',bpm:72},
 {id:'clem',t:'Sonatina Op. 36 No. 1, first movement',c:'Clementi',lv:'Intermediate',f:'scores/clementi-sonatina-36-1.musicxml',bpm:120},
 {id:'bach',t:'Prelude in C, BWV 846',c:'Bach',lv:'Intermediate',f:'scores/bach-prelude-c.musicxml'}
];
const SRC=[
 ['IMSLP','Largest public-domain library. PDF, sometimes MIDI or MusicXML',q=>'https://imslp.org/index.php?title=Special%3ASearch&search='+q],
 ['Mutopia','Free scores, each with PDF and MIDI',q=>'https://www.mutopiaproject.org/cgibin/make-table.cgi?searchingfor='+q],
 ['MuseScore','Community scores. MusicXML and MIDI downloads',q=>'https://musescore.com/sheetmusic?text='+q],
 ['Google','Free piano PDFs from anywhere',q=>'https://www.google.com/search?q='+q+'+free+piano+sheet+music+pdf']
];

/* ---------- state ---------- */
const S={song:null,pos:0,playing:false,rate:1,startCtx:0,startPos:0,next:0,hands:[true,true],names:true,loop:{on:false,a:0,b:3},curIdx:0,dirty:true};
let ctx=null,master=null,bufs=[],voices=[],tick=null,osmd=null,ready=0;

/* ---------- piano sampler ---------- */
const SAMP=[];for(let o=0;o<=8;o++)for(const [n,k] of [['C',0],['Ds',3],['Fs',6],['A',9]]){const m=12*(o+1)+k;if(m>=21&&m<=108&&!(o==8&&n!='C')&&!(o==0&&n!='A'))SAMP.push({n:n+o,m})}
function audio(){
 if(ctx)return;
 const AC=window.AudioContext||window.webkitAudioContext;ctx=new AC();
 try{if(navigator.audioSession)navigator.audioSession.type='playback'}catch(e){} // sound even with the iPhone silent switch on
 master=ctx.createGain();master.gain.value=.8;const comp=ctx.createDynamicsCompressor();master.connect(comp);comp.connect(ctx.destination);
 load();
}
let loading=false,waiting=false; // waiting: Play was pressed before the sounds this piece needs were in
function load(){
 const todo=SAMP.filter(s=>!s.buf);if(loading||!todo.length)return;
 loading=true;ready=SAMP.length-todo.length;
 Promise.all(todo.map(async s=>{s.bad=false;try{const r=await fetch('s/'+s.n+'.mp3');const ab=await r.arrayBuffer();s.buf=await new Promise((ok,no)=>ctx.decodeAudioData(ab,ok,no))}catch(e){s.bad=true}
  ready++;status();if(waiting&&soundsIn())play()})).then(()=>{loading=false});
}
function soundsIn(){return S.song.notes.every(n=>{const s=closest(n.m,SAMP);return s.buf||s.bad})}
function wait(on){waiting=on;$('wait').hidden=!on;setIcon()}
function status(){const st=$('status'),off=!!(navigator.serviceWorker&&navigator.serviceWorker.controller);$('saved').toggleAttribute('hidden',!off);const loaded=SAMP.filter(s=>s.buf).length;st.textContent=ready>=SAMP.length?(loaded?(off?'Saved on this device, works offline.':''):'Piano sound could not load.'):'Loading piano sound '+ready+' of '+SAMP.length;}
if(navigator.serviceWorker)navigator.serviceWorker.addEventListener('controllerchange',status);status();
const nearest=m=>closest(m,SAMP.filter(s=>s.buf));
function closest(m,l){let b=null,d=99;for(const s of l){const x=Math.abs(s.m-m);if(x<d){d=x;b=s}}return b}
let TUNE=+localStorage.getItem('pr-tune')||0,ref=null; // cents the app's sound is shifted to match the piano; notes on screen never change
const refHz=()=>440*2**(TUNE/1200);
function tuneUI(){$('tune').value=TUNE;$('tunelab').textContent='A = '+refHz().toFixed(1)+' Hz'+(TUNE?' ('+(TUNE>0?'+':'−')+Math.abs(TUNE)+' cents)':'');if(ref)ref.o.frequency.value=refHz()}
function tuneSet(c){TUNE=Math.max(-200,Math.min(200,Math.round(c)));try{localStorage.setItem('pr-tune',TUNE)}catch(e){}tuneUI()}
function refStop(){if(!ref)return;const r=ref;ref=null;try{r.g.gain.setTargetAtTime(0,ctx.currentTime,.05);r.o.stop(ctx.currentTime+.4)}catch(e){}$('tune-hear').textContent='Hold A'}
function refToggle(){if(ref)return refStop();audio();if(ctx.state==='suspended')ctx.resume();const o=ctx.createOscillator(),g=ctx.createGain();o.frequency.value=refHz();g.gain.value=0;g.gain.setTargetAtTime(.25,ctx.currentTime,.03);o.connect(g);g.connect(master);o.start();ref={o,g};$('tune-hear').textContent='Stop A'}
$('tune').oninput=e=>tuneSet(+e.target.value);$('tn-').onclick=()=>tuneSet(TUNE-1);$('tn+').onclick=()=>tuneSet(TUNE+1);$('tn0').onclick=()=>tuneSet(0);$('tune-hear').onclick=refToggle;tuneUI();
function playNote(m,when,dur,vel){
 const s=nearest(m);if(!s)return;
 const src=ctx.createBufferSource();src.buffer=s.buf;src.playbackRate.value=2**((m-s.m)/12+TUNE/1200);
 const g=ctx.createGain();g.gain.value=vel;src.connect(g);g.connect(master);
 const off=when+Math.max(dur,.3);g.gain.setValueAtTime(vel,off);g.gain.setTargetAtTime(0,off,.14);
 src.start(when);src.stop(off+1.2);
 const v={src,g,w:when};voices.push(v);src.onended=()=>{voices=voices.filter(x=>x!==v)};
}
function silence(){const t=ctx?ctx.currentTime:0;for(const v of voices){try{v.g.gain.cancelScheduledValues(t);v.g.gain.setValueAtTime(v.g.gain.value,t);v.g.gain.linearRampToValueAtTime(0,t+.012);v.src.stop(t+.02)}catch(e){}}voices=[]}

/* ---------- song helpers ---------- */
const PC=['C','C♯','D','D♯','E','F','F♯','G','G♯','A','A♯','B'];
const nameOf=n=>n.nm||(PC[n.m%12]);
const lb=(arr,t)=>{let l=0,h=arr.length;while(l<h){const m=(l+h)>>1;if(arr[m].t<t)l=m+1;else h=m}return l};
const barAt=t=>{const b=S.song.bars;let l=0,h=b.length-1;while(l<h){const m=(l+h+1)>>1;if(b[m].t<=t+1e-6)l=m;else h=m-1}return l};
const loopT=()=>{const b=S.song.bars,L=S.loop;return [b[L.a].t,L.b+1<b.length?b[L.b+1].t:S.song.end]};
const inLoop=p=>{if(S.loop.on){const [a,b]=loopT();if(p>=b-1e-6)return a}return p}; // past the end of the loop means back to its start
const fmt=s=>{s=Math.max(0,Math.round(s));return Math.floor(s/60)+':'+String(s%60).padStart(2,'0')};
function curPos(){if(!S.playing)return S.pos;const t=ctx.currentTime;if(S.prev&&t<S.startCtx)return S.prev.p+(t-S.prev.c)*S.rate;return S.startPos+Math.max(0,t-S.startCtx)*S.rate}

function finish(song){
 song.notes.sort((a,b)=>a.t-b.t||a.m-b.m);
 song.end=Math.max(0,...song.notes.map(n=>n.t+n.d),song.bars.length?song.bars[song.bars.length-1].t:0);
 song.maxD=Math.max(0,...song.notes.map(n=>n.d));
 if(song.notes.length){let lo=127,hi=0;for(const n of song.notes){lo=Math.min(lo,n.m);hi=Math.max(hi,n.m)}
  lo=Math.min(lo,hi-24);lo-=lo%12;if(lo>0)lo=Math.max(21,lo);hi=Math.min(108,hi+(11-hi%12)+0);song.lo=Math.max(21,lo);song.hi=Math.min(108,hi)}
 return song;
}

function sheetLayout(){return localStorage.getItem('pr-layout')||'compact'}
function renderSheet(){
 if(!osmd)return;const L=sheetLayout(),w=$('sheet').clientWidth-16;sw0=w+16;const base=w<520?.62:.85;
 osmd.zoom=L==='large'?base*1.3:L==='line'?base*1.05:base*.8;
 try{osmd.setOptions({renderSingleHorizontalStaffline:L==='line'});const r=osmd.EngravingRules;r.MinimumDistanceBetweenSystems=L==='large'?3:1.5;r.StaffDistance=L==='large'?4:3;r.BetweenStaffDistance=L==='large'?4:3}catch(e){}
 $('sheet').classList.toggle('line',L==='line');
 osmd.render();S.stepPos=null;S.curIdx=0;osmd.cursor.show();osmd.cursor.reset();osmd.cursor.update();
}
/* ---------- loading ---------- */
// bar order as played: repeats and 1st/2nd endings (D.C. and D.S. are not followed)
function playOrder(SM){
 const T=opensheetmusicdisplay.RepetitionInstructionEnum,has=(l,t)=>(l||[]).find(r=>r.type===t),n=SM.length,out=[];
 const fwd=SM.map(m=>!!has(m.FirstRepetitionInstructions,T.StartLine)),back=SM.map(m=>!!has(m.LastRepetitionInstructions,T.BackJumpLine)),end=[];
 let cur=null;SM.forEach((m,i)=>{const e=has(m.FirstRepetitionInstructions,T.Ending);if(e)cur=e.endingIndices;else if(fwd[i])cur=null;end[i]=cur;if(has(m.LastRepetitionInstructions,T.Ending)||back[i])cur=null});
 const later=(i,p)=>{for(let j=i+1;j<n&&!fwd[j];j++)if(end[j]&&end[j].includes(p))return true;return false};
 for(let i=0,start=0,pass=1;i<n&&out.length<5000;){
  if(fwd[i]&&i!==start){start=i;pass=1}
  if(end[i]&&!end[i].includes(pass)){i++;continue}
  out.push(i);
  if(back[i]){if(pass<2||(end[i]&&end[i].includes(pass+1))||later(i,pass+1)){pass++;i=start;continue}start=i+1;pass=1}
  else if(end[i]&&end[i]!==end[i+1]&&!later(i,pass+1)){start=i+1;pass=1}
  i++;
 }
 return out;
}
function clearSheet(){osmd=null;$('osmd').innerHTML='';$('pdf').innerHTML=''}
const nf=()=>new Promise(r=>requestAnimationFrame(()=>setTimeout(r,0)));
let opT=null;function opening(t){clearTimeout(opT);opT=setTimeout(()=>busy('Opening '+t,.1),150)}
function opened(){clearTimeout(opT);opT=null;busy(null)}
function prog(p){if(!$('busy').hidden)$('busyb').style.width=Math.round(p*100)+'%'}
async function loadFromText(name,meta,data,isBin){
 stop();await nf();
 const song={title:meta.t||name,composer:meta.c||'',notes:[],bars:[],steps:[],nsrc:0,end:0,kind:'xml'};
 const box=$('osmd'),old=[osmd,[...box.childNodes],[...$('pdf').childNodes]];clearSheet();
 try{
 osmd=new opensheetmusicdisplay.OpenSheetMusicDisplay(box,{autoResize:false,backend:'svg',drawTitle:false,drawSubtitle:false,drawComposer:false,drawPartNames:false,drawCredits:false,followCursor:false,cursorsOptions:[{type:0,color:'#ff6a3d',alpha:.5,follow:false}]});
 await osmd.load(data);if(!osmd.Sheet||!osmd.Sheet.SourceMeasures.length)throw new Error('It has no music in it.');prog(.35);await nf();renderSheet();prog(.85);await nf();
}catch(e){osmd=old[0];box.replaceChildren(...old[1]);$('pdf').replaceChildren(...old[2]);throw e} // keep the open piece working
 const SM=osmd.Sheet.SourceMeasures,bpm=meta.bpm||osmd.Sheet.DefaultStartTempoInBpm||90;
 if(!meta.bpm&&!meta.tempoBars){const l=[];for(const m of SM){const v=m.TempoInBPM||bpm;if(!l.length||l[l.length-1].bpm!==v)l.push({at:m.AbsoluteTimestamp.RealValue,bpm:v})}if(l.length>1)meta={...meta,tempos:l}}
 const tp=meta.tempoBars?meta.tempoBars.map(x=>({at:(SM.find(m=>m.MeasureNumber===x.bar)||SM[0]).AbsoluteTimestamp.RealValue,bpm:x.bpm})):(meta.tempos||[{at:0,bpm}]);song.bpm=tp[tp.length-1].bpm;
 const w2s=x=>{let s=0;for(let i=0;i<tp.length;i++){const a=tp[i].at,b=i+1<tp.length?tp[i+1].at:Infinity;if(x>a)s+=(Math.min(x,b)-a)*240/tp[i].bpm}return s};
 const M=SM.map(m=>{const at=m.AbsoluteTimestamp.RealValue,t=w2s(at);return{at,t,len:w2s(at+m.Duration.RealValue)-t,label:String(m.MeasureNumber),steps:[],notes:[]}});let mi=0;
 const c=osmd.cursor;c.show();c.reset();let guard=0;
 while(!c.iterator.EndReached&&guard++<20000){
  const it=c.iterator,wn=it.currentTimeStamp.RealValue,ts=w2s(wn);while(mi+1<M.length&&M[mi+1].at<=wn+1e-9)mi++;M[mi].steps.push({t:ts-M[mi].t,s:song.nsrc++});
  for(const ve of it.CurrentVoiceEntries)for(const nt of ve.Notes){
   if(nt.isRest())continue;let len=nt.Length.RealValue;
   if(nt.NoteTie){if(nt.NoteTie.StartNote!==nt)continue;len=nt.NoteTie.Duration.RealValue}
   if(len<=0)continue;
   let nm;try{const P=nt.Pitch,L={0:'C',2:'D',4:'E',5:'F',7:'G',9:'A',11:'B'}[P.FundamentalNote];nm=L+(P.AccidentalHalfTones>0?'♯':'♭').repeat(Math.abs(P.AccidentalHalfTones))}catch(e){}
   M[mi].notes.push({t:ts-M[mi].t,d:w2s(wn+len)-ts,m:nt.halfTone+12,h:nt.ParentStaff.idInMusicSheet===1?1:0,nm});
  }
  it.moveToNext();
 }
 c.reset();c.update();
 let T=0;for(const i of playOrder(SM)){const m=M[i],at=x=>({...x,t:T+x.t});song.bars.push({t:T,label:m.label});song.steps.push(...m.steps.map(at));song.notes.push(...m.notes.map(at));T+=m.len}
 for(const [b,on,m] of meta.held||[]){const t=w2s(M[b].at+on/16),i=song.notes.findIndex(n=>n.m===m&&Math.abs(n.t-t)<.01),p=song.notes.find(n=>n.m===m&&Math.abs(n.t+n.d-t)<.02);if(i>=0&&p){p.d+=song.notes[i].d;song.notes.splice(i,1)}}
 try{song.fifths=SM[0].ActiveKeySignature.Key}catch(e){}
 S.curIdx=0;
 return finish(song);
}
async function pickCatalog(item){
 if(item.own){$('q').value=item.t+' '+item.c;renderFind();$('notice').innerHTML='<p class="warn"><b>Nuvole Bianche is still under copyright,</b> so it is not built in. Load the PDF or score file you bought with “Choose a file” below. Official scores are mostly sold as PDF.</p>';return}
 if(S.src&&S.src.cat===item.id&&S.song&&S.song.kind!=='practice'&&S.song.kind!=='map'){$('find').classList.remove('on');return}
 opening(item.t);try{const txt=await (await fetch(item.f)).text();
 const song=await loadFromText(item.t,item,txt);
 setSong(song);S.src={cat:item.id}}finally{opened()}
}
function setSong(song){
 stop();$('chk').hidden=true;$('pdfsec').hidden=true;if(AS.on)asStop();
 if(song.kind!=='practice'&&song.kind!=='map'&&!(PR&&song===PR.song))PR=null;
 S.song=song;S.pos=0;S.playing=false;S.curIdx=0;
 S.loop={on:false,a:0,b:Math.min(3,song.bars.length-1)};
 $('lp').setAttribute('aria-pressed','false');$('loopbox').style.display='none';
 $('title').firstChild.nodeValue=song.title;$('sub').textContent=song.composer||(song.kind==='midi'?'MIDI file':song.kind==='pdf'?'PDF':'');
 const e=$('empty');
 if(song.kind==='map'){e.style.display='none'}else if(!song.notes.length){e.style.display='flex';e.innerHTML=song.kind==='pdf'?'<div>This PDF is shown as sheet music. To see falling notes, it has to be turned into MusicXML first.<br>'+CLAUDE+'</div>':'No notes found in this file.'}else e.style.display='none';
 if(song.kind==='midi'){$('msg').textContent='MIDI has notes but no notation. Load a MusicXML file to see sheet music.'}else $('msg').textContent='';
 $('find').classList.remove('on');
 syncCursor(0);setIcon();updateUI();S.dirty=true;
 setTimeout(()=>{if(osmd&&S.song===song&&!S.stepPos&&ensureStepPos())syncCursor(curPos())},700);
}

/* ---------- file import ---------- */
const Store=(()=>{ // swap this object for a cloud backend later
 let dbp=null;
 const db=()=>dbp||(dbp=new Promise((ok,no)=>{try{const r=indexedDB.open('piano-library',1);r.onupgradeneeded=()=>r.result.createObjectStore('pieces',{keyPath:'id'});r.onsuccess=()=>ok(r.result);r.onerror=()=>no(r.error)}catch(e){no(e)}}));
 const tx=async(m,f)=>{const d=await db();return new Promise((ok,no)=>{const t=d.transaction('pieces',m),o=f(t.objectStore('pieces'));t.oncomplete=()=>ok(o&&o.result);t.onerror=()=>no(t.error)})};
 return{ok:true,list:()=>tx('readonly',o=>o.getAll()).then(a=>a.sort((x,y)=>y.added-x.added)),put:r=>tx('readwrite',o=>o.put(r)),del:id=>tx('readwrite',o=>o.delete(id))};
})();
async function openBuffer(buf,name,meta){
 const u=new Uint8Array(buf),head=String.fromCharCode(...u.slice(0,4));
 if(head==='MThd'){const m=finish(parseMidi(buf,name));clearSheet();setSong(m);return 'midi'}
 if(head==='%PDF'){await loadPdf(buf.slice(0),name);return 'pdf'}
 let data;
 if(head.startsWith('PK')){let s='';for(let i=0;i<u.length;i+=8192)s+=String.fromCharCode(...u.subarray(i,i+8192));data=s}
 else data=new TextDecoder(u[0]===255&&u[1]===254?'utf-16le':u[0]===254&&u[1]===255?'utf-16be':'utf-8').decode(buf);
 setSong(await loadFromText(name,meta||{t:name},data));return 'xml'
}
const tidyName=n=>String(n||'').replace(/[_-]+/g,' ').replace(/\s+/g,' ').trim().replace(/(^|\s)([a-z])/g,(m,a,b)=>a+b.toUpperCase());
const rawBase=f=>String(f||'').replace(/\.[^.]+$/,'');
function xmlInfo(buf){ // title and composer written inside a plain MusicXML file
 try{const u=new Uint8Array(buf);if(u[0]===0x50)return{};const s=new TextDecoder().decode(u.subarray(0,30000));
  const g=re=>{const m=s.match(re);return m?m[1].replace(/<[^>]*>/g,'').replace(/&amp;/g,'&').replace(/&lt;/g,'<').replace(/&gt;/g,'>').replace(/&quot;/g,'"').replace(/&apos;|&#39;/g,"'").replace(/\s+/g,' ').trim():''};
  return{t:g(/<work-title>([\s\S]*?)<\/work-title>/)||g(/<movement-title>([\s\S]*?)<\/movement-title>/),c:g(/<creator[^>]*type="composer"[^>]*>([\s\S]*?)<\/creator>/)}}catch(e){return{}}
}
async function importFile(file){
 try{
  const buf=await file.arrayBuffer(),name=file.name.replace(/\.[^.]+$/,'');
  if(String.fromCharCode(...new Uint8Array(buf.slice(0,4)))==='%PDF'){$('find').classList.remove('on');return await importPdf(buf,name,file.name)}
  const inf=xmlInfo(buf),nice=inf.t||tidyName(name),kind=await openBuffer(buf,nice,{t:nice,c:inf.c||''});
  const id=Date.now().toString(36)+Math.random().toString(36).slice(2,6);S.src={id};
  try{await Store.put({id,title:nice,composer:inf.c||(S.song&&S.song.composer)||'',kind,buf,added:Date.now(),size:buf.byteLength,fname:file.name});toast2('Saved to your library')}catch(e){toast2('Opened, but this browser would not save it')}
 }catch(err){busy(null);$('find').classList.remove('on');alert_(('Could not open that file. '+(err&&err.message||'')).slice(0,200))}
}
/* ---------- PDF -> notes, on this device ---------- */
const need=src=>new Promise((ok,no)=>{const e=document.createElement('script');e.src=src;e.onload=ok;e.onerror=()=>no(new Error('Could not load the PDF reader. Check your connection.'));document.head.appendChild(e)});
let libP=null;const pdfLibs=()=>libP||(libP=need('lib/pdf.min.js').then(()=>need('omr.js')).catch(e=>{libP=null;throw e}));
function busy(t,p){const b=$('busy');b.hidden=t==null;if(t!=null){$('busyt').textContent=t;$('busyb').style.width=Math.round((p||0)*100)+'%'}}
// where a PDF this app cannot read can be converted by hand
const CLAUDE='<a class="cl" target="_blank" rel="noopener" href="https://claude.ai/code/project/chan_01Ag8zHczgDkb9EvpY67tUSi">Convert with Claude</a><small>Send the PDF there, save the MusicXML file you get back, then add it with Choose a file.</small>';
const OMRV=2; // raise with OMR.version: saved PDFs are read again when the reader gets better
async function convert(buf,name,note){
 await pdfLibs();pdfjsLib.GlobalWorkerOptions.workerSrc='lib/pdf.worker.min.js';
 const doc=await pdfjsLib.getDocument({data:buf.slice(0)}).promise,r=await OMR.convertPdf(pdfjsLib,doc,note),t=r.title||name;
 return{kind:'score',title:t,xml:r.xml,meta:{v:OMR.version,t,c:r.composer||'',tempoBars:r.tempos.length?r.tempos:undefined,uncertain:r.uncertain,held:r.held,bars:r.bars,notes:r.notes,tempoFound:r.tempos.length>0}};
}
async function importPdf(buf,name,fname){
 let rec={id:Date.now().toString(36)+Math.random().toString(36).slice(2,6),title:tidyName(name),kind:'pdf',buf,added:Date.now(),size:buf.byteLength,fname},why='';
 busy('Reading the notes from your PDF',0);
 try{Object.assign(rec,await convert(buf,name,busy));
 }catch(e){why=e&&e.unsupported?e.message:'I could not read notes from this PDF ('+((e&&e.message)||'unknown problem')+'). It can only show the PDF.'}
 busy(null);
 let saved=true;try{await Store.put(rec)}catch(e){saved=false}
 await openRec(rec,why);
 if(rec.xml)setMode('sheet');
 toast2(saved?(rec.xml?'Converted and saved to your library':'Saved to your library'):'Opened, but this browser would not save it');
}
async function openRec(r,why){
 if(r.kind==='score'&&r.buf&&r.meta&&(r.meta.v||1)<OMRV)try{const n=await convert(r.buf,r.title,busy);n.meta.t=r.meta.t;n.meta.c=r.meta.c;r.xml=n.xml;r.meta=n.meta;await Store.put(r)}catch(e){}finally{busy(null)}
 await openRec_(r,why);S.src={id:r.id};
}
async function openRec_(r,why){
 if(r.xml){let sg;try{sg=await loadFromText(r.title,r.meta,r.xml)}catch(e){if(!r.buf)throw e;await loadPdf(r.buf.slice(0),r.title);showCheck({why:'The converted score would not display, so this shows the PDF.'},true);return}setSong(sg);S.curRec=r;let seen=[];try{seen=JSON.parse(localStorage.getItem('pr-seen')||'[]')}catch(e){}
  if(r.buf&&r.meta){if(!seen.includes(r.id)){showCheck(r,false);seen.push(r.id);try{localStorage.setItem('pr-seen',JSON.stringify(seen.slice(-200)))}catch(e){}}}
  else showCheck(r,false);$('pdfsec').hidden=!(r.buf&&r.meta)}
 else if(r.kind==='xml'||r.kind==='midi'){await openBuffer(r.buf.slice(0),r.title,{t:r.title,c:r.composer||''})}
 else{await loadPdf(r.buf.slice(0),r.title);if(why)showCheck({why},true)}
}
function showCheck(r,pdfView){
 const c=$('chk');let h='';
 if(r.why){h='<b>Showing the PDF only.</b> '+esc(r.why)+'<div class="row">'+CLAUDE+'</div>'}
 else if(pdfView){h='<b>This is your original PDF.</b>'+'<div class="row"><button id="chkback">Back to converted score</button></div>'}
 else{
  const m=r.meta||{},u=m.uncertain||[];
  h='<b>Converted from your PDF</b> · '+m.bars+' bars, '+m.notes+' notes. It reads the printed notes directly, so most bars are exact, but check it against the original.';
  if(u.length)h+='<div style="margin-top:6px">Least sure about these bars (tap to jump):</div><div class="bars">'+u.map(n=>'<button data-bar="'+n+'">'+n+'</button>').join('')+'</div>';
  else h+=' <span>No bar needed a guess.</span>';
  if(!m.tempoFound)h+='<div>No tempo marking found, so it plays at a default speed. Change it in Options.</div>';
  h+='<div class="row"><button id="chkpdf">See original PDF</button><button id="chkhide">Hide this</button></div>';
 }
 c.innerHTML=h;c.hidden=false;
 c.querySelectorAll('[data-bar]').forEach(b=>b.onclick=()=>{const i=Math.max(0,S.song.bars.findIndex(x=>x.label===b.dataset.bar));seek(S.song.bars[i].t);bump()});
 const q=id=>c.querySelector(id);
 if(q('#chkhide'))q('#chkhide').onclick=()=>{c.hidden=true};
 if(q('#chkpdf'))q('#chkpdf').onclick=async()=>{await loadPdf(r.buf.slice(0),r.title);$('empty').textContent='';showCheck(r,true);S.checkRec=r};
 if(q('#chkback'))q('#chkback').onclick=()=>openRec(S.checkRec||r);
 if(pdfView&&!r.why)S.checkRec=r;
}
function toast2(t){const el=$('note2');el.textContent=t;el.classList.remove('on');void el.offsetWidth;el.classList.add('on')}
const alert_=toast2;
async function loadPdf(buf,name){
 await pdfLibs();stop();const host=$('pdf');
 pdfjsLib.GlobalWorkerOptions.workerSrc='lib/pdf.worker.min.js';
 const pdf=await pdfjsLib.getDocument({data:buf}).promise;clearSheet();
 const song={title:name,composer:'',notes:[],bars:[{t:0,label:'1'}],steps:[],end:0,kind:'pdf'};
 setSong(song);
 const w=$('sheet').clientWidth,dpr=Math.min(2,window.devicePixelRatio||1);
 for(let i=1;i<=pdf.numPages;i++){
  const pg=await pdf.getPage(i),v0=pg.getViewport({scale:1}),sc=(w||innerWidth)/v0.width,v=pg.getViewport({scale:sc*dpr});
  if(S.song!==song)return; // another piece was opened meanwhile
  const cv=document.createElement('canvas');cv.width=v.width;cv.height=v.height;host.appendChild(cv);
  await pg.render({canvasContext:cv.getContext('2d'),viewport:v}).promise;
 }
}
function parseMidi(buf,name){
 const dv=new DataView(buf);let p=0;const u32=()=>{const v=dv.getUint32(p);p+=4;return v},u16=()=>{const v=dv.getUint16(p);p+=2;return v};
 u32();u32();const fmt=u16(),nt=u16(),div=u16();if(div&0x8000)throw new Error('This MIDI timing is not supported.');
 const tempos=[],sigs=[],ons=[];
 for(let t=0;t<nt&&p<buf.byteLength;t++){
  u32();const len=u32(),end=p+len;let tick=0,run=0;const open={};
  const vlq=()=>{let v=0,b;do{b=dv.getUint8(p++);v=(v<<7)|(b&127)}while(b&128);return v};
  while(p<end){tick+=vlq();let s=dv.getUint8(p);if(s&128){p++;run=s}else s=run;
   const ty=s&0xf0,ch=s&15;
   if(s===0xff){const mt=dv.getUint8(p++),l=vlq();if(mt===0x51)tempos.push([tick,(dv.getUint8(p)<<16)|(dv.getUint8(p+1)<<8)|dv.getUint8(p+2)]);if(mt===0x58)sigs.push([tick,div*4*dv.getUint8(p)/2**dv.getUint8(p+1)]);p+=l}
   else if(s===0xf0||s===0xf7){p+=vlq()}
   else if(ty===0xc0||ty===0xd0){p++}
   else{const a=dv.getUint8(p++),b=dv.getUint8(p++);
    if(ch===9)continue;
    if(ty===0x90&&b>0)open[ch+':'+a]=[tick,b];
    else if(ty===0x80||(ty===0x90&&b===0)){const o=open[ch+':'+a];if(o){ons.push({a:o[0],b:tick,m:a,k:t});delete open[ch+':'+a]}}}
  }
  p=end;
 }
 const at0=(l,v)=>{l.sort((x,y)=>x[0]-y[0]);if(!l.length||l[0][0]>0)l.unshift([0,v])};at0(tempos,500000);at0(sigs,div*4);
 // two tracks are the two hands, higher one right; otherwise split at middle C
 const avg=k=>{const l=ons.filter(o=>o.k===k);return l.reduce((s,o)=>s+o.m,0)/l.length},ks=[...new Set(ons.map(o=>o.k))],rh=ks.length===2?(avg(ks[0])>=avg(ks[1])?ks[0]:ks[1]):null;
 const sec=tk=>{let s=0,pt=0,us=500000;for(const [t,u] of tempos){if(t>=tk)break;s+=(t-pt)/div*us/1e6;pt=t;us=u}return s+(tk-pt)/div*us/1e6};
 const song={title:name,composer:'',notes:ons.map(o=>({t:sec(o.a),d:Math.max(.05,sec(o.b)-sec(o.a)),m:o.m,h:(rh===null?o.m<60:o.k!==rh)?1:0})),bars:[],steps:[],kind:'midi',bpm:60e6/tempos[0][1]};
 const last=Math.max(0,...ons.map(o=>o.b));
 for(let tk=0,j=0;tk<last;tk+=Math.max(1,sigs[j][1])){while(j+1<sigs.length&&sigs[j+1][0]<=tk)j++;song.bars.push({t:sec(tk),label:String(song.bars.length+1)})}
 if(!song.bars.length)song.bars.push({t:0,label:'1'});
 return song;
}

/* ---------- transport ---------- */
function play(){
 audio();if(ctx.state!=='running')ctx.resume();
 if(!S.song||!S.song.notes.length)return;
 if(!waiting)load(); // tries again anything that failed before
 if(!soundsIn()){wait(true);return}
 wait(false);if(!nearest(60)){toast2('The piano sounds could not load. Check your connection and press Play again.');return}
 if(S.pos>=S.song.end-.05)S.pos=0;S.pos=inLoop(S.pos);
 if(AS.on)asStop();S.playing=true;S.prev=null;S.startPos=S.pos;S.startCtx=ctx.currentTime+.05;S.next=lb(S.song.notes,S.pos-1e-6);held();
 clearInterval(tick);tick=setInterval(sched,25);setIcon();
}
function held(){const p=S.startPos;for(const n of S.song.notes){if(n.t>=p)break;if(n.t+n.d>p+.03&&S.hands[n.h])playNote(n.m,S.startCtx,(n.t+n.d-p)/S.rate,.55)}}
function stop(){if(waiting)wait(false);if(S.playing){S.pos=curPos()}S.playing=false;clearInterval(tick);if(ctx)silence();setIcon()}
function seek(p){
 p=Math.max(0,Math.min(S.song.end,p));if(S.playing)p=inLoop(p);S.pos=p;
 if(S.playing){silence();S.prev=null;S.startPos=p;S.startCtx=ctx.currentTime+.03;S.next=lb(S.song.notes,p-1e-6);if(!scrubbing)held()}
 syncCursor(p);S.dirty=true;updateUI();
}
function sched(){
 const song=S.song,now=ctx.currentTime,hz=now+.4,N=song.notes;
 const wrap=()=>{const [a,b]=loopT();S.prev={p:S.startPos,c:S.startCtx};S.startCtx+= (b-S.startPos)/S.rate;S.startPos=a;S.next=lb(N,a-1e-6)};
 for(let guard=0;guard<4000;guard++){
  const ln=S.loop.on?loopT():null;
  if(S.next<N.length){
   const n=N[S.next];
   if(ln&&n.t>=ln[1]-1e-6){if(S.startCtx+(ln[1]-S.startPos)/S.rate>hz)break;wrap();continue}
   const when=S.startCtx+(n.t-S.startPos)/S.rate;if(when>hz)break;
   S.next++;if(!S.hands[n.h]||when<now-.05)continue;
   playNote(n.m,Math.max(when,now),n.d/S.rate,.55+.002*(n.m<60?0:0));
  }else if(ln&&S.startCtx+(ln[1]-S.startPos)/S.rate<=hz){wrap()}else break;
 }
 if(!S.loop.on&&curPos()>song.end+.6){S.pos=0;stop();seek(0)}
}

/* ---------- cursor / sheet ---------- */
function syncCursor(p){
 if(!osmd||!S.song.steps.length)return;
 const st=S.song.steps;const i=st[Math.max(0,lb(st,p+1e-6)-1)].s; // printed position
 if(i===S.curIdx&&osmd.cursor.cursorElement)return;
 if(!S.stepPos)ensureStepPos();
 const c=osmd.cursor;if(i<S.curIdx){c.reset();S.curIdx=0}
 while(S.curIdx<i&&!c.iterator.EndReached){c.iterator.moveToNext();S.curIdx++}
 c.update();
 followSheet(!S.playing);
}
function ensureStepPos(){
 const sh=$('sheet'),st=S.song&&S.song.steps;if(!osmd||!st||!st.length||!sh.clientHeight)return null;
 if(S.stepPos)return S.stepPos;
 const c=osmd.cursor,sr=sh.getBoundingClientRect(),out=[];let d=null;
 c.reset();
 const n=S.song.nsrc;for(let i=0;i<n;i++){c.update();const el=c.cursorElement;
  if(el){const l=parseFloat(el.style.left)||0,t=parseFloat(el.style.top)||0;if(!d){const r=el.getBoundingClientRect(),o=$('osmd').getBoundingClientRect();d={x:r.left-o.left-l,y:r.top-o.top-t}}out.push({x:l+d.x,y:t+d.y,h:el.height||0})}else out.push(out[out.length-1]||{x:0,y:0});
  if(c.iterator.EndReached)break;c.iterator.moveToNext()}
 while(out.length<n)out.push(out[out.length-1]);
 c.reset();S.curIdx=0;c.update();S.stepPos=out;return out;
}
function followSheet(snap){
 const sh=$('sheet');if(!osmd||!sh.clientHeight||!S.song.steps.length)return;
 const sp=S.stepPos||ensureStepPos();if(!sp)return;
 const st=S.song.steps,p=curPos(),i=Math.max(0,lb(st,p+1e-6)-1),si=st[i].s,a=sp[si],b=i+1<st.length&&st[i+1].s===si+1?sp[si+1]:a;
 const t0=st[i].t,t1=i+1<st.length?st[i+1].t:t0+1,f=Math.max(0,Math.min(1,(p-t0)/((t1-t0)||1)));
 const move=(cur,tg)=>snap||Math.abs(tg-cur)<.5?tg:cur+(tg-cur)*.18;
 const ob=$('osmd');if(sh.classList.contains('line')){const tx=a.x+(b.x-a.x)*f+ob.offsetLeft-sh.clientWidth*.3;sh.scrollLeft=move(sh.scrollLeft,Math.max(0,tx))}
 else{const ty=a.y+ob.offsetTop-sh.clientHeight*.22;sh.scrollTop=move(sh.scrollTop,Math.max(0,ty))}
}

function noteHit(e){
 if(!osmd||!S.song||!S.song.steps.length||!e.target.closest('#osmd'))return null;
 let r=null,bd0=1e9;for(const g of $('osmd').querySelectorAll('.vf-stavenote')){const q=g.getBoundingClientRect();if(!q.width)continue;const dx=Math.max(q.left-e.clientX,0,e.clientX-q.right),dy=Math.max(q.top-e.clientY,0,e.clientY-q.bottom),dd=dx*dx+dy*dy;if(dd<bd0){bd0=dd;r=q}}
 if(!r||bd0>14*14)return null;const sp=S.stepPos||ensureStepPos();if(!sp)return null;
 const o=$('osmd').getBoundingClientRect(),cx=(r.left+r.right)/2-o.left,cy=(r.top+r.bottom)/2-o.top;
 let best=-1,bd=1e9;for(let i=0;i<sp.length;i++){const q=sp[i];if(cy<q.y-20||cy>q.y+(q.h||200)+20)continue;const d=Math.abs(q.x+6-cx);if(d<bd){bd=d;best=i}}
if(best<0||bd>60)return null;let t=null;for(const x of S.song.steps)if(x.s===best&&(t===null||Math.abs(x.t-S.pos)<Math.abs(t-S.pos)))t=x.t;return t>0?t:1e-6; // in a repeat, the time through nearest to where you are
}
/* ---------- falling view ---------- */
const cv=$('fall'),g=cv.getContext('2d');let W=0,H=0,dpr=1;
let fits=0;function fit(){fits++;const r=cv.getBoundingClientRect();dpr=Math.min(2,window.devicePixelRatio||1);W=r.width;H=r.height;cv.width=Math.round(W*dpr);cv.height=Math.round(H*dpr);S.dirty=true}
const isBlack=m=>[1,3,6,8,10].includes(m%12);
const COL=['#ff6a3d','#7fb2ff'],COLD=['#c4482a','#4d7fcf'];
function draw(){
 g.setTransform(dpr,0,0,dpr,0,0);g.fillStyle='#0f1013';g.fillRect(0,0,W,H);
 const song=S.song;if(song&&song.kind==='map'&&W){drawMap(song);return}
 if(!song||!song.notes.length||!W)return;
 const pos=curPos(),lo=song.lo,hi=song.hi;
 let whites=0;const wi={};for(let m=lo;m<=hi;m++)if(!isBlack(m))wi[m]=whites++;
 const ww=W/whites,kh=LAND()?Math.max(70,Math.min(150,H*.3)):Math.max(54,Math.min(110,H*.2)),fa=H-kh;
 const keyX=m=>{if(!isBlack(m))return [wi[m]*ww,ww];const bw=ww*.6;return [(wi[m-1]+1)*ww-bw/2,bw]};
 const look=Math.max(3.4,10*60/song.bpm),pps=fa/look;
 const Y=t=>fa-(t-pos)*pps;
 // bar lines
 g.font='600 11px "Schibsted Grotesk",system-ui,sans-serif';g.textBaseline='top';
 for(let i=0;i<song.bars.length;i++){const y=Y(song.bars[i].t);if(y<0||y>fa+1){if(y<0)break;continue}g.fillStyle='rgba(255,255,255,.12)';g.fillRect(0,y,W,1);g.fillStyle='rgba(255,255,255,.4)';g.fillText(song.bars[i].label,6,y-14<0?y+3:y-14)}
 // loop band
 if(S.loop.on){const [a,b]=loopT(),y1=Y(b),y2=Math.min(fa,Y(a));g.fillStyle='rgba(255,255,255,.05)';g.fillRect(0,Math.max(0,y1),W,Math.max(0,y2-Math.max(0,y1)))}
 if(song.caps){const c=song.caps.find(c=>pos>=c.a&&pos<c.b);if(c){g.fillStyle='rgba(255,255,255,.92)';g.font='800 22px "Schibsted Grotesk",system-ui,sans-serif';g.textAlign='center';g.textBaseline='top';g.fillText(c.text,W/2,Math.max(64,H*.12));g.textAlign='left'}}
 // notes
 const act=new Set();const N=song.notes;
 for(let i=lb(N,pos-song.maxD-.01);i<N.length;i++){const n=N[i];if(n.t>pos+look)break;if(n.t+n.d<pos)continue;
  if(!S.hands[n.h])continue;
  const [x,w]=keyX(n.m),yb=Math.min(fa,Y(n.t)),yt=Math.max(-4,Y(n.t+n.d)),h=Math.max(6,yb-yt);
  const on=n.t<=pos+.001&&n.t+n.d>pos;if(on)act.add(n.m+':'+n.h);
  g.fillStyle=on?COL[n.h]:COLD[n.h];g.beginPath();g.roundRect(x+1,yb-h,w-2,h-1,3);g.fill();
  if(on){g.fillStyle='rgba(255,255,255,.35)';g.fillRect(x+1,yb-h,w-2,2)}
  if(S.names&&w>=11&&h>=13){g.fillStyle='#fff';g.font='700 '+Math.min(13,w-1)+'px "Schibsted Grotesk",system-ui,sans-serif';g.textAlign='center';g.textBaseline='bottom';g.fillText(nameOf(n),x+w/2,yb-3);g.textAlign='left'}
 }
 // keyboard
 g.fillStyle='#000';g.fillRect(0,fa,W,2);
 const pressed={};for(const a of act){const [m,h]=a.split(':');pressed[m]=+h}
 for(let m=lo;m<=hi;m++){if(isBlack(m))continue;const [x,w]=keyX(m);g.fillStyle=pressed[m]!==undefined?COL[pressed[m]]:'#f2f2ee';g.fillRect(x+.5,fa+2,w-1,kh-2);
  if(S.names&&w>=11){g.fillStyle=pressed[m]!==undefined?'#fff':'#555';g.font='600 '+Math.min(12,w-2)+'px "Schibsted Grotesk",system-ui,sans-serif';g.textAlign='center';g.textBaseline='bottom';g.fillText(PC[m%12],x+w/2,H-4);g.textAlign='left'}else if(m%12===0&&w>12){g.fillStyle='#777';g.textBaseline='bottom';g.fillText('C'+(m/12-1),x+3,H-3)}}
 for(let m=lo;m<=hi;m++){if(!isBlack(m))continue;const [x,w]=keyX(m);g.fillStyle=pressed[m]!==undefined?COLD[pressed[m]]:'#16171b';g.fillRect(x,fa+2,w,(kh-2)*.62)}
}
let lastF=0;
function frame(now){const dt=Math.min(.1,Math.max(0,(now-lastF)/1000));lastF=now;requestAnimationFrame(frame); // first, so an error in one frame cannot stop the rest
 if(AS.on&&AS.run)asStep(dt);
 if(S.song&&S.playing){S.pos=curPos();S.dirty=true;syncCursor(S.pos);followSheet(false);updateUI(true)}
 if(S.dirty){S.dirty=false;draw()}
}

/* ---------- ui ---------- */
function setIcon(){if(!S.playing&&typeof B!=='undefined')B.classList.remove('idle');$('ic').innerHTML=S.playing||waiting?'<path d="M7 5h4v14H7zM13 5h4v14h-4z"/>':'<path d="M8 5v14l11-7z"/>';$('play').setAttribute('aria-label',waiting?'Cancel':S.playing?'Pause':'Play')}
let lastBar=-1,scrubbing=false;
const setT=(id,v,h)=>{const e=$(id);if(e._v!==v){e._v=v;if(h)e.innerHTML=v;else e.textContent=v}};
function updateUI(light){
 const s=S.song;if(!s)return;
 const p=S.pos,e=Math.max(s.end,.001);
 if(!scrubbing){const sc=$('scrub'),v=Math.round(p/e*1000);if(sc._v!==v){sc._v=v;sc.value=v}}
 setT('t0',fmt(p/S.rate));setT('t1',fmt(s.end/S.rate));
 const b=barAt(p);setT('barlab',s.bars.length&&s.notes.length?'Bar '+s.bars[b].label:'');
 if(light)return;
 if(S.loop.on){$('av').textContent=s.bars[S.loop.a].label;$('bv').textContent=s.bars[S.loop.b].label;const [a,z]=loopT();const bd=$('band');bd.style.display='block';bd.style.left=(a/e*100)+'%';bd.style.width=((z-a)/e*100)+'%'}else $('band').style.display='none';
}
function loopSet(a,b){const n=S.song.bars.length-1;a=Math.max(0,Math.min(n,a));b=Math.max(a,Math.min(n,b));S.loop.a=a;S.loop.b=b;if(S.playing&&inLoop(curPos())!==curPos())seek(curPos());updateUI();S.dirty=true}
let skipClick=false;
$('play').addEventListener('pointerdown',()=>{skipClick=false;if(S.playing&&S.song){skipClick=true;stop();updateUI();S.dirty=true;setTimeout(()=>bump(true),0)}});
$('play').onclick=()=>{if(skipClick){skipClick=false;return}if(!S.song)return;S.playing||waiting?stop():play();updateUI();S.dirty=true};
$('next').onclick=()=>{if(!S.song)return;const b=barAt(curPos()),bs=S.song.bars;if(b+1<bs.length)seek(bs[b+1].t)};
$('prev').onclick=()=>{if(!S.song)return;const b=barAt(S.pos),cur=S.song.bars[b].t;seek(S.pos-cur>.4?cur:S.song.bars[Math.max(0,b-1)].t)};
['pointerdown','touchstart'].forEach(ev=>$('scrub').addEventListener(ev,()=>{scrubbing=true},{passive:true}));['pointerup','pointercancel','touchend','touchcancel'].forEach(ev=>addEventListener(ev,()=>{if(scrubbing){scrubbing=false;if(S.playing)seek(curPos())}},{passive:true}));
$('scrub').oninput=e=>{e.target._v=null;if(S.song)seek(e.target.value/1000*S.song.end)};
$('rate').oninput=e=>{const r=e.target.value/100;if(S.playing){const t=ctx.currentTime;S.startPos=curPos();S.startCtx=t;S.prev=null;voices=voices.filter(v=>{if(v.w>t+.005){try{v.g.gain.value=0;v.src.stop()}catch(_){}return false}return true});S.next=lb(S.song.notes,S.startPos+1e-6)}S.rate=r;$('ratelab').textContent=e.target.value+'%';updateUI()};
document.querySelectorAll('#layseg button').forEach(b=>{b.setAttribute('aria-pressed',b.dataset.l===sheetLayout());b.onclick=()=>{localStorage.setItem('pr-layout',b.dataset.l);document.querySelectorAll('#layseg button').forEach(x=>x.setAttribute('aria-pressed',x===b));if(osmd){const p=curPos();renderSheet();syncCursor(p)}}});
$('pdfinfo').onclick=()=>{B.classList.remove('opts');if(S.curRec){S.checkRec=S.curRec;showCheck(S.curRec,false);$('sheet').scrollTo({top:0})}};
document.querySelectorAll('#handseg button').forEach(b=>b.onclick=()=>{const v=b.dataset.h;S.hands=[v!=='l',v!=='r'];document.querySelectorAll('#handseg button').forEach(x=>x.setAttribute('aria-pressed',x===b));S.dirty=true});
$('lp').onclick=()=>{if(!S.song)return;const on=!S.loop.on;S.loop.on=on;$('lp').setAttribute('aria-pressed',on);$('loopbox').style.display=on?'flex':'none';if(on){const b=barAt(S.pos);loopSet(b,b+3)}updateUI();S.dirty=true};
$('a-').onclick=()=>loopSet(S.loop.a-1,S.loop.b);$('a+').onclick=()=>loopSet(S.loop.a+1,S.loop.b);
$('b-').onclick=()=>loopSet(S.loop.a,S.loop.b-1);$('b+').onclick=()=>loopSet(S.loop.a,S.loop.b+1);
$('here').onclick=()=>{const b=barAt(S.pos);loopSet(b,b+3)};
function setMode(m){document.querySelectorAll('.px').forEach(b=>{b.textContent=m==='both'?'×':'+';b.setAttribute('aria-label',m==='both'?'Hide '+b.dataset.p:'Show both')});$('main').dataset.mode=m;document.body.classList.toggle('focused',m!=='both');document.querySelectorAll('#viewseg button').forEach(x=>x.setAttribute('aria-pressed',x.dataset.m===m));setTimeout(()=>{fit();if(osmd){const c=osmd.cursor;c.reset();S.curIdx=0;c.show();syncCursor(curPos())}},40);if(m!=='both'&&S.playing)bump(true)}
document.querySelectorAll('#viewseg button').forEach(b=>b.onclick=()=>setMode(b.dataset.m));
document.querySelectorAll('.px').forEach(b=>b.onclick=e=>{e.stopPropagation();const m=$('main').dataset.mode;setMode(m==='both'?(b.dataset.p==='notes'?'sheet':'fall'):'both')});
document.querySelectorAll('[data-r]').forEach(b=>b.onclick=()=>{$('rate').value=b.dataset.r;$('rate').dispatchEvent(new Event('input'))});
/* options sheet + auto-hide controls */
const B=document.body;let idleT=null;
function bump(hideSoon){B.classList.remove('idle');clearTimeout(idleT);if(S.playing&&!B.classList.contains('opts')&&!$('find').classList.contains('on'))idleT=setTimeout(()=>B.classList.add('idle'),hideSoon?1500:3500)}
$('more').onclick=()=>{B.classList.add('opts');showPracticeMenu();bump()};
(function(){let y0=null,x0=0,on=false;const h=$('hud');
 h.addEventListener('touchstart',e=>{if(e.target.closest('input')||B.classList.contains('opts')){y0=null;return}const t=e.touches[0];if(t.clientY>innerHeight-40){y0=null;return}y0=t.clientY;x0=t.clientX},{passive:true});
 h.addEventListener('touchend',e=>{if(y0==null)return;const t=e.changedTouches[0],dy=t.clientY-y0,dx=t.clientX-x0;y0=null;if(dy<-36&&Math.abs(dx)<Math.abs(dy)){B.classList.add('opts');showPracticeMenu();bump()}},{passive:true});
 const o=$('opts');let oy=null;
 o.addEventListener('touchstart',e=>{if(e.target.closest('input')||o.scrollTop>0&&!e.target.closest('.grab')){oy=null;return}oy=e.touches[0].clientY},{passive:true});
 o.addEventListener('touchend',e=>{if(oy==null)return;const dy=e.changedTouches[0].clientY-oy;oy=null;if(dy>60&&o.scrollTop<=0){B.classList.remove('opts');bump()}},{passive:true});
})();
$('scrim').onclick=()=>{B.classList.remove('opts');bump()};
let tapT=null,lastTap=0,lastX=0;
function toast(t,x){const el=$('toast');el.textContent=t;el.style.left=x+'px';el.classList.remove('on');void el.offsetWidth;el.classList.add('on')}
const ICP='<path d="M8 5v14l11-7z"/>',ICZ='<path d="M7 5h4v14H7zM13 5h4v14h-4z"/>';
let pd=null;$('main').addEventListener('pointerdown',e=>{pd={x:e.clientX,y:e.clientY,t:performance.now()}},{passive:true});
$('main').addEventListener('click',e=>{
 if(e.target.closest('button,a,input,#chk,#split')||performance.now()-(S.dragAt||0)<500)return;
 if(S.song&&S.song.kind==='map'&&KB&&e.clientY-cv.getBoundingClientRect().top>=KB.ky)return; // playing the key map
 if(pd&&(Math.hypot(e.clientX-pd.x,e.clientY-pd.y)>12||performance.now()-pd.t>700))return;
 const hit=!S.playing&&!AS.on&&noteHit(e);if(hit){clearTimeout(tapT);lastTap=0;seek(hit);bump();return}
 const now=performance.now(),dbl=now-lastTap<320&&Math.abs(e.clientX-lastX)<80;lastTap=now;lastX=e.clientX;
 if(AS.on)return; // auto-scroll has its own buttons
 if(dbl&&S.song&&S.song.notes.length){clearTimeout(tapT);lastTap=0;const w=innerWidth,back=e.clientX<w/2;seek(curPos()+(back?-10:10)*S.rate);toast(back?'−10 s':'+10 s',back?w*.25:w*.75);bump(true);return}
 clearTimeout(tapT);
 tapT=setTimeout(()=>{if(B.classList.contains('idle'))bump();else B.classList.add('idle')},300);
});
['pointerdown','keydown'].forEach(ev=>addEventListener(ev,()=>{if(!B.classList.contains('idle'))bump()}));
$('play').addEventListener('click',()=>setTimeout(()=>bump(true),0));
addEventListener('keydown',e=>{
 const tg=e.target;if((tg.tagName==='INPUT'&&tg.type!=='range')||tg.tagName==='SELECT'||tg.tagName==='TEXTAREA'||e.metaKey||e.ctrlKey||e.altKey)return;
 const k=e.key,lib=$('find').classList.contains('on'),kh=$('keys');
 if(k==='Escape'){if(!kh.hidden)kh.hidden=true;else if(B.classList.contains('opts')){B.classList.remove('opts');bump()}else if(lib){$('find').classList.remove('on');bump()}else if(AS.on)asStop();return}
 if(k==='?'){kh.hidden=!kh.hidden;return}
 if(k==='l'||k==='L'){e.preventDefault();lib?$('close').click():$('open').click();return}
 if(lib)return;
 if(e.repeat&&!/^(Arrow.*|[-+=])$/.test(k))return;
 const song=S.song,act={
  ' ':()=>{if(AS.on){$('asr').click()}else{skipClick=false;$('play').click()}},
  ArrowLeft:()=>{if(!song)return;if(e.shiftKey)seek(song.bars[Math.max(0,barAt(curPos())-(curPos()-song.bars[barAt(curPos())].t>.4?0:1))].t);else seek(curPos()-10*S.rate)},
  ArrowRight:()=>{if(!song)return;if(e.shiftKey)seek(song.bars[Math.min(song.bars.length-1,barAt(curPos())+1)].t);else seek(curPos()+10*S.rate)},
  o:()=>{if(B.classList.contains('opts')){B.classList.remove('opts');bump()}else $('more').click()},
  n:()=>setMode('fall'),s:()=>setMode('sheet'),b:()=>setMode('both'),
  a:()=>AS.on?asStop():asStart(),
  h:()=>{if(B.classList.contains('idle'))bump();else B.classList.add('idle')},
  '-':()=>AS.on?asV(1/1.25):rateBy(-10),'+':()=>AS.on?asV(1.25):rateBy(10),'=':()=>AS.on?asV(1.25):rateBy(10)
 }[k.length===1?k.toLowerCase():k];
 if(act){e.preventDefault();act()}
});
function rateBy(d){const r=$('rate');r.value=Math.max(+r.min,Math.min(+r.max,+r.value+d));r.dispatchEvent(new Event('input'));toast2('Speed '+r.value+'%')}
$('keys').onclick=()=>{$('keys').hidden=true};
let rz;new ResizeObserver(()=>{fit()}).observe($('fall'));
const setHud=()=>document.documentElement.style.setProperty('--hud',($('hud').offsetHeight||200)+'px');setHud();new ResizeObserver(setHud).observe($('hud'));
let sw0=$('sheet').clientWidth;new ResizeObserver(()=>{clearTimeout(rz);rz=setTimeout(()=>{const w=$('sheet').clientWidth;if(!osmd||!S.song||w<60)return;if(Math.abs(w-sw0)>8){sw0=w;renderSheet();syncCursor(curPos())}else if(!S.playing)followSheet(true)},250)}).observe($('sheet'));

/* ---------- auto-scroll (read without playing) ---------- */
const AS={on:false,run:false,v:+localStorage.getItem('pr-as')||24,y:null,last:0};
function asUI(){$('asp').hidden=!AS.on;$('asr').innerHTML='<svg viewBox="0 0 24 24">'+(AS.run?ICZ:ICP)+'</svg>';$('asr').setAttribute('aria-label',AS.run?'Pause scrolling':'Scroll');$('asv').textContent=(AS.v/24).toFixed(1).replace(/\.0$/,'')+'×'}
function asStart(){stop();if($('main').dataset.mode==='fall')setMode('sheet');AS.on=true;AS.run=true;AS.y=null;B.classList.remove('opts');asUI();B.classList.add('idle')}
function asStop(){AS.on=false;AS.run=false;asUI();B.classList.remove('idle')}
function asStep(dt){const sh=$('sheet'),line=sh.classList.contains('line'),cur=line?sh.scrollLeft:sh.scrollTop;
 if(AS.y==null||Math.abs(cur-AS.last)>3)AS.y=cur;AS.y+=AS.v*dt;
 if(line)sh.scrollLeft=AS.y;else sh.scrollTop=AS.y;AS.last=line?sh.scrollLeft:sh.scrollTop;
 if(AS.last>=(line?sh.scrollWidth-sh.clientWidth:sh.scrollHeight-sh.clientHeight)-1){AS.run=false;asUI()}}
$('asgo').onclick=asStart;$('asx').onclick=asStop;$('asr').onclick=()=>{AS.run=!AS.run;AS.y=null;asUI()};
const asV=f=>{AS.v=Math.max(6,Math.min(200,AS.v*f));try{localStorage.setItem('pr-as',AS.v)}catch(e){}asUI()};
$('as-').onclick=()=>asV(1/1.25);$('as+').onclick=()=>asV(1.25);

/* ---------- find panel ---------- */
const kindName={xml:'Notes and sheet',midi:'Notes only',pdf:'PDF',score:'Converted from PDF'};
async function renderFind(){
 const q=$('q').value.trim().toLowerCase(),eq=encodeURIComponent($('q').value.trim());
 let saved=[];try{saved=await Store.list()}catch(e){}
 for(const r of saved)if(!r.tidied){ // older saves used the file name as the title; a name F chose is left alone
  r.tidied=1;if(r.fname&&r.title===rawBase(r.fname)){const inf=r.buf&&r.kind==='xml'?xmlInfo(r.buf):{};r.title=inf.t||tidyName(r.title);if(inf.c&&!r.composer)r.composer=inf.c}
  try{await Store.put(r)}catch(e){}}
 const off=!!(navigator.serviceWorker&&navigator.serviceWorker.controller);
 let cached={};try{for(const c of CATALOG)cached[c.id]=!!(await caches.match(c.f,{ignoreSearch:true}))}catch(e){}

 const sn=c=>{c=String(c||'').split(',')[0].replace(/\(.*?\)/g,'').trim();return c?c.split(/\s+/).pop():'Unknown'};
 const RT=(()=>{try{return JSON.parse(localStorage.getItem('pr-rate')||'{}')}catch(e){return{}}})(),rate=i=>RT[i.id]||0;
 let items=saved.map(r=>({id:r.id,mine:1,t:r.title,c:r.composer||(r.meta&&r.meta.c)||'',lv:0,added:r.added||0,sub:'',tag:(r.xml||r.kind==='score'?'XML':{pdf:'PDF',xml:'XML',midi:'MIDI'}[r.kind])||'',off}))
  .concat(CATALOG.map(c=>({id:c.id,mine:0,t:c.t,c:c.c,lv:0,added:0,sub:'',tag:'XML',off:!!cached[c.id]})));
 items.forEach(i=>i.r=rate(i));items=items.filter(i=>!q||(i.t+' '+i.c).toLowerCase().includes(q));
 const by=localStorage.getItem('pr-sort')||'composer';
 $('sortsel').value=by;$('sortlab').textContent=$('sortsel').selectedOptions[0].textContent;$('cnt').textContent=items.length+(items.length===1?' piece':' pieces');
 const cmp=(x,y)=>x.localeCompare(y,undefined,{sensitivity:'base'});
 let groups=[];
 const put=(h,i)=>{let g=groups.find(g=>g.h===h);if(!g)groups.push(g={h,l:[]});g.l.push(i)};
 if(by==='composer'){items.forEach(i=>put(sn(i.c),i));groups.sort((x,y)=>cmp(x.h,y.h));groups.forEach(g=>g.l.sort((x,y)=>cmp(x.t,y.t)))}
 else if(by==='level'){items.forEach(i=>put(i.r?'★'.repeat(i.r):'Not rated',i));groups.sort((x,y)=>(y.h[0]==='N'?0:y.h.length)-(x.h[0]==='N'?0:x.h.length));groups.forEach(g=>g.l.sort((x,y)=>cmp(x.t,y.t)))}
 else if(by==='added'){groups=[{h:'',l:items.slice().sort((x,y)=>y.added-x.added||cmp(x.t,y.t))}]}
 else groups=[{h:'',l:items.slice().sort((x,y)=>cmp(x.t,y.t))}];
 const stars=i=>`<span class="stars" role="group" aria-label="Difficulty">${[1,2,3,4,5].map(n=>`<button data-rate="${esc(i.id)}" data-n="${n}" aria-label="${n} of 5" class="${n<=i.r?'on':''}">★</button>`).join('')}</span>`;
 const row=i=>`<div class="item${i.mine?' own':''}"><button class="open" data-${i.mine?'id':'cat'}="${esc(i.id)}"><b>${esc(i.t)}</b><small>${by!=='composer'?esc(i.c):''}${i.tag?`<span class="pill${i.off?' off':''}${by==='composer'?' nc':''}"${i.off?' title="Works offline"':''}>${i.tag}</span>`:''}</small></button>${stars(i)}${i.mine?`<button class="more" data-more aria-label="More">⋯</button><span class="acts"><button data-dl="${esc(i.id)}">Export</button><button data-rm="${esc(i.id)}">Delete</button></span>`:''}</div>`;
 $('mine').innerHTML=groups.map(g=>(g.h?`<h3 class="gh">${esc(g.h)}</h3>`:'')+g.l.map(row).join('')).join('')||'<p class="note" style="padding:12px 0">Nothing matches. Try the sources below.</p>';
 $('mine').querySelectorAll('[data-rate]').forEach(b=>b.onclick=()=>{const id=b.dataset.rate,n=+b.dataset.n,cur=RT[id]||0;RT[id]=cur===n?0:n;try{localStorage.setItem('pr-rate',JSON.stringify(RT))}catch(e){}renderFind()});
 $('mine').querySelectorAll('[data-more]').forEach(b=>b.onclick=()=>b.closest('.item').classList.toggle('x'));
 $('mine').querySelectorAll('[data-cat]').forEach(b=>b.onclick=()=>pickCatalog(CATALOG.find(c=>c.id===b.dataset.cat)).catch(e=>alert_('Could not load that piece.')));
 $('mine').querySelectorAll('.open[data-id]').forEach(b=>b.onclick=async()=>{try{if(S.src&&S.src.id===b.dataset.id&&S.song&&S.song.kind!=='practice'&&S.song.kind!=='map'){$('find').classList.remove('on');bump();return}const r=(await Store.list()).find(x=>x.id===b.dataset.id);opening(r.title);try{await openRec(r)}finally{opened()}$('find').classList.remove('on');bump()}catch(e){alert_('Could not open that file.')}});
 $('mine').querySelectorAll('[data-rm]').forEach(b=>b.onclick=async()=>{if(b.dataset.armed!=='1'){b.dataset.armed='1';b.textContent='Tap to confirm';b.classList.add('danger');setTimeout(()=>{b.dataset.armed='';b.textContent='Delete';b.classList.remove('danger')},3000);return}await Store.del(b.dataset.rm);renderFind()});
 $('mine').querySelectorAll('[data-dl]').forEach(b=>b.onclick=async()=>{const r=(await Store.list()).find(x=>x.id===b.dataset.dl);const url=URL.createObjectURL(new Blob([r.buf]));const a=document.createElement('a');a.href=url;a.download=r.fname||r.title;document.body.appendChild(a);a.click();a.remove();toast2('If nothing downloaded, this viewer blocks downloads')});
}
const esc=s=>String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
$('open').onclick=()=>{$('find').classList.add('on');$('notice').innerHTML='';renderFind();B.classList.remove('idle')};
Store.list().catch(()=>{$('lib-warn').hidden=false});
$('close').onclick=()=>{$('find').classList.remove('on');bump()};
$('sortsel').onchange=e=>{localStorage.setItem('pr-sort',e.target.value);renderFind()};
function renderWeb(){
 const q=$('wq').value.trim(),u=encodeURIComponent(q);
 $('web').innerHTML=!q?'':SRC.map(s=>`<a class="item" target="_blank" rel="noopener" href="${esc(s[2](u))}"><span><b>Search ${s[0]} for “${esc(q)}”</b><small>${s[1]}</small></span><span class="tag">Open</span></a>`).join('');
}
$('wq').oninput=renderWeb;
$('wgo').onclick=()=>{renderWeb();if(!$('wq').value.trim()){$('wq').focus();return}$('wq').blur();setTimeout(()=>$('wh').scrollIntoView({behavior:'smooth'}),300)}; // after the keyboard has gone
$('wq').onkeydown=e=>{if(e.key==='Enter')$('wgo').click()};
$('q').oninput=()=>{$('notice').innerHTML='';renderFind()};
$('pick').onclick=()=>$('file').click();
$('file').onchange=e=>{const f=e.target.files[0];if(f)importFile(f);e.target.value=''};
addEventListener('dragover',e=>e.preventDefault());addEventListener('drop',e=>{e.preventDefault();const f=e.dataTransfer.files[0];if(f)importFile(f)});

/* ---------- keep screen awake ---------- */
let wl=null;
async function awake(){try{if('wakeLock' in navigator&&document.visibilityState==='visible'&&!wl){wl=await navigator.wakeLock.request('screen');wl.addEventListener('release',()=>{wl=null})}}catch(e){wl=null}}
document.addEventListener('visibilitychange',awake);addEventListener('pointerdown',awake);awake();
$('nm').onclick=()=>{S.names=!S.names;$('nm').setAttribute('aria-pressed',S.names);S.dirty=true};

/* ---------- practice: scale, chords and key map built from the open piece ---------- */
const MAJ=[0,2,4,5,7,9,11],MIN=[0,2,3,5,7,8,10];
const KSM=[6.35,2.23,3.48,2.33,4.38,4.09,2.52,5.19,2.39,3.66,2.29,2.88],KSN=[6.33,2.68,3.52,5.38,2.60,3.53,2.54,4.75,3.98,2.69,3.34,3.17];
function nameFn(f){ // pitch class -> note name spelled for key signature f (sharps +, flats -)
 const m={};for(let p=f-1;p<=f+5;p++){const i=p+1,L='FCGDAEB'[((i%7)+7)%7],a=Math.floor(i/7);m[((p*7)%12+12)%12]=L+(a>0?'♯'.repeat(a):a<0?'♭'.repeat(-a):'')}
 const sh=['C','C♯','D','D♯','E','F','F♯','G','G♯','A','A♯','B'],fl=['C','D♭','D','E♭','E','F','G♭','G','A♭','A','B♭','B'];
 return pc=>m[pc]||(f>=0?sh[pc]:fl[pc]);
}
function analyse(song){
 const w=new Array(12).fill(0);for(const n of song.notes)w[n.m%12]+=Math.max(.1,Math.min(n.d,4));
 let f=song.fifths;const hasF=typeof f==='number';
 const cands=[];
 if(hasF){const M=((f*7)%12+12)%12;cands.push([M,0],[(M+9)%12,1])}
 else for(let t=0;t<12;t++)cands.push([t,0],[t,1]);
 let best=null;
 for(const [t,mode] of cands){const prof=mode?KSN:KSM;let sx=0,sy=0,sxy=0,sxx=0,syy=0;for(let i=0;i<12;i++){const x=w[(t+i)%12],y=prof[i];sx+=x;sy+=y;sxy+=x*y;sxx+=x*x;syy+=y*y}
  const r=(12*sxy-sx*sy)/Math.sqrt((12*sxx-sx*sx)*(12*syy-sy*sy)||1);if(!best||r>best.r)best={t,mode,r}}
 if(!hasF){f=best.mode?((best.t+3)%12):best.t;const tb=[0,7,2,9,4,11,6,1,8,3,10,5];const mi=(best.mode?(best.t+3)%12:best.t);f=[0,-5,2,-3,4,-1,6,1,-4,3,-2,5][mi]}
 const nm=nameFn(f);
 return{t:best.t,mode:best.mode,f,nm,w,name:nm(best.t)+(best.mode?' minor':' major')};
}
function chordsOf(song,key){
 const bars=song.bars,out=[],cnt={},first=[];
 for(let b=0;b<bars.length;b++){
  const a=bars[b].t,z=b+1<bars.length?bars[b+1].t:song.end,w=new Array(12).fill(0);let tot=0;
  for(const n of song.notes){const o=Math.min(n.t+n.d,z)-Math.max(n.t,a);if(o>0){w[n.m%12]+=o;tot+=o}}
  if(tot<=0)continue;
  let best=null;
  for(let r=0;r<12;r++)for(const q of [0,1]){const th=q?3:4,ch=[r,(r+th)%12,(r+7)%12];let inn=0;for(const p of ch)inn+=w[p];const sc=inn-.6*(tot-inn)+(w[r]>0?.2*tot:0);if(!best||sc>best.sc)best={r,q,sc,inn}}
  if(best&&best.inn/tot>.6){const k=best.r+':'+best.q;cnt[k]=(cnt[k]||0)+1;if(!(k in first))first.push(k)}
 }
 const ks=Object.keys(cnt).sort((x,y)=>cnt[y]-cnt[x]).slice(0,4).sort((x,y)=>first.indexOf(x)-first.indexOf(y));
 return ks.map(k=>{const [r,q]=k.split(':').map(Number);return{r,q,n:cnt[k],name:key.nm(r)+(q?' minor':' major'),short:key.nm(r)+(q?'m':'')}});
}
function mkSong(title,bpm){return{title,composer:'',kind:'practice',notes:[],bars:[],steps:[],caps:[],bpm,end:0}}
function addBars(sp,total,per){for(let b=0;b*per<total;b++)sp.bars.push({t:b*per*60/sp.bpm,label:String(b+1)})}
function buildScale(key,which){
 const sp=mkSong(key.name+' scale',80),q=60/sp.bpm,deg=key.mode?MIN:MAJ;
 const tm=60+((key.t%12)+12)%12,up=[...deg,12],seq=[...up,...up.slice(0,-1).reverse()];
 const hands=which==='r'?[[0,tm]]:which==='l'?[[1,tm-12]]:[[0,tm],[1,tm-12]];
 let t=0;
 seq.forEach((st,i)=>{const last=i===seq.length-1||i===up.length-1;for(const [h,base] of hands)sp.notes.push({t:t*q,d:(last?1.6:.9)*q,m:base+st,h,nm:key.nm((base+st)%12)});t+=last?2:1});
 sp.caps=[{a:0,b:1e9,text:{r:'Right hand',l:'Left hand',b:'Both hands, an octave apart'}[which]}];
 sp.title=key.name+' scale';sp.sub='Practice · '+{r:'right hand',l:'left hand',b:'both hands'}[which];
 addBars(sp,t,4);return finish(sp);
}
function buildChords(key,chs,broken){
 const sp=mkSong(key.name+(broken?' broken chords':' chords'),broken?90:60),q=60/sp.bpm;
 let t=0;
 chs.forEach(c=>{
  const rm=60+c.r,tri=[0,c.q?3:4,7],ladder=[0,1,2,3,4];const tone=i=>rm-24+tri[i%3]+12*Math.floor(i/3);
  const cap={a:t*q,b:(t+4)*q,text:c.name};sp.caps.push(cap);
  if(!broken){for(const st of tri)sp.notes.push({t:t*q,d:3.8*q,m:rm+st,h:0,nm:key.nm((rm+st)%12)});
   for(const st of [0,7])sp.notes.push({t:t*q,d:3.8*q,m:rm-24+st,h:1,nm:key.nm((rm+st)%12)});t+=4}
  else{const pat=[0,1,2,3,4,3,2,1];pat.forEach((li,i)=>{const m=tone(li);sp.notes.push({t:(t+i/2)*q,d:.5*q,m,h:1,nm:key.nm(m%12)})});
   for(const st of tri)sp.notes.push({t:t*q,d:3.8*q,m:rm+st,h:0,nm:key.nm((rm+st)%12)});t+=4}
 });
 sp.sub='Practice · '+(broken?'left hand pattern, right hand chord':'right hand chord, left hand root and fifth');
 addBars(sp,t,4);return finish(sp);
}
function buildMap(key,song){
 const cnt=new Array(12).fill(0);for(const n of song.notes)cnt[n.m%12]++;
 const inKey=new Set((key.mode?MIN:MAJ).map(x=>(key.t+x)%12));
 return{title:'Notes in this piece',composer:'',kind:'map',sub:'Practice · '+key.name,notes:[],bars:[{t:0,label:'1'}],steps:[],end:0,map:{cnt,inKey,key,lo:song.lo,hi:song.hi}};
}
let KB=null;
function drawMap(song){
 const M=song.map,key=M.key,max=Math.max(1,...M.cnt);
 g.setTransform(dpr,0,0,dpr,0,0);g.fillStyle='#0f1013';g.fillRect(0,0,W,H);
 g.textBaseline='top';g.textAlign='left';
 const top=64,pad=16;g.fillStyle='#fff';g.font='800 22px "Schibsted Grotesk",system-ui,sans-serif';g.fillText(key.name,pad,top);
 g.font='400 14px "Schibsted Grotesk",system-ui,sans-serif';g.fillStyle='#9aa0ac';
 const sig=key.f===0?'no sharps or flats':Math.abs(key.f)+' '+(key.f<0?'flat':'sharp')+(Math.abs(key.f)>1?'s':'');g.fillText(sig+' · tap a key to hear it',pad,top+30);
 // bars per pitch class ordered from the tonic
 const order=[...Array(12).keys()].map(i=>(key.t+i)%12).filter(pc=>M.cnt[pc]>0);
 const rowH=Math.min(34,Math.max(16,(H-top-70-150)/Math.max(order.length,1)));let y=top+62;
 const bx=pad+54,bw=W-bx-pad-30;
 for(const pc of order){const c=M.cnt[pc],ik=M.inKey.has(pc);
  g.fillStyle=ik?'#fff':'#ff6a3d';g.font='700 15px "Schibsted Grotesk",system-ui,sans-serif';g.textBaseline='middle';g.fillText(key.nm(pc),pad,y+rowH/2);
  g.fillStyle=ik?'#7fb2ff':'#ff6a3d';g.beginPath();g.roundRect(bx,y+3,Math.max(4,bw*c/max),rowH-6,3);g.fill();
  g.fillStyle='#9aa0ac';g.font='400 12px "Schibsted Grotesk",system-ui,sans-serif';g.fillText(String(c),bx+Math.max(4,bw*c/max)+6,y+rowH/2);y+=rowH}
 g.textBaseline='top';g.fillStyle='#9aa0ac';g.font='400 12px "Schibsted Grotesk",system-ui,sans-serif';
 g.fillText('Blue: in the key. Orange: outside it.',pad,y+6);
 // keyboard
 const lo=M.lo,hi=M.hi;let whites=0;const wi={};for(let m=lo;m<=hi;m++)if(!isBlack(m))wi[m]=whites++;
 const ww=W/whites,kh=Math.min(150,H*.22),ky=H-kh-Math.max(0,parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--hud'))||0)*0;
 const keyX=m=>!isBlack(m)?[wi[m]*ww,ww]:[(wi[m-1]+1)*ww-ww*.3,ww*.6];
 KB={ky,kh,lo,hi,keyX};
 for(let m=lo;m<=hi;m++){if(isBlack(m))continue;const [x,w]=keyX(m),c=M.cnt[m%12];g.fillStyle=c?(M.inKey.has(m%12)?'#7fb2ff':'#ff6a3d'):'#f2f2ee';g.fillRect(x+.5,ky,w-1,kh);
  g.fillStyle=c?'#0f1013':'#999';g.font='600 '+Math.min(12,w-2)+'px "Schibsted Grotesk",system-ui,sans-serif';g.textAlign='center';g.textBaseline='bottom';g.fillText(key.nm(m%12),x+w/2,ky+kh-4)}
 for(let m=lo;m<=hi;m++){if(!isBlack(m))continue;const [x,w]=keyX(m),c=M.cnt[m%12];g.fillStyle=c?(M.inKey.has(m%12)?'#4d7fcf':'#c4482a'):'#16171b';g.fillRect(x,ky,w,kh*.62);
  if(c&&w>=10){g.fillStyle='#fff';g.font='700 '+Math.min(11,w-1)+'px "Schibsted Grotesk",system-ui,sans-serif';g.textBaseline='bottom';g.fillText(key.nm(m%12),x+w/2,ky+kh*.62-3)}}
 g.textAlign='left';
}
cv.addEventListener('pointerdown',e=>{
 if(!S.song||S.song.kind!=='map'||!KB)return;audio();if(ctx.state!=='running')ctx.resume();
 const r=cv.getBoundingClientRect(),x=e.clientX-r.left,y=e.clientY-r.top;if(y<KB.ky)return;
 let hit=null;for(let m=KB.lo;m<=KB.hi;m++){if(!isBlack(m))continue;const [kx,w]=KB.keyX(m);if(x>=kx&&x<=kx+w&&y<=KB.ky+KB.kh*.62)hit=m}
 if(hit===null)for(let m=KB.lo;m<=KB.hi;m++){if(isBlack(m))continue;const [kx,w]=KB.keyX(m);if(x>=kx&&x<kx+w)hit=m}
 if(hit!==null)playNote(hit,ctx.currentTime+.01,.9,.7);
});
let PR=null; // {song, osmd, mode, key, chords}
function ensurePractice(){
 if(PR)return PR;
 const p=S.song;if(!p||!p.notes.length||p.kind==='practice'||p.kind==='map')return null;
 const key=analyse(p);PR={song:p,osmd,mode:$('main').dataset.mode,key,chords:chordsOf(p,key)};return PR;
}
function showPracticeMenu(){
 const p=ensurePractice(),box=$('prac');
 if(!p){box.innerHTML='<p class="note">Open a piece first and its key and notes appear here.</p>';return}
 const k=p.key;
 box.innerHTML=`<p class="note" style="margin:0 0 10px">${esc(p.song.title)} reads as <b>${esc(k.name)}</b>${p.chords.length?'. Main chords: '+p.chords.map(c=>esc(c.name)).join(', '):''}.</p>
 <div class="seg wrap"><button data-p="r">Scale, right</button><button data-p="l">Scale, left</button><button data-p="b">Scale, both</button></div>
 <div class="seg wrap" style="margin-top:6px"><button data-p="c">Chords</button><button data-p="a">Broken chords</button><button data-p="m">Key map</button></div>
 <button class="wide alt" data-p="rel">Use ${esc(relKey(k).name)} instead</button>
 ${S.song.kind==='practice'||S.song.kind==='map'?'<button class="solid wide" data-p="back">Back to the piece</button>':''}`;
 box.querySelectorAll('button').forEach(b=>b.onclick=()=>startPractice(b.dataset.p));
}
function relKey(k){const t=(k.t+(k.mode?3:9))%12,mode=1-k.mode;return{t,mode,f:k.f,nm:k.nm,w:k.w,name:k.nm(t)+(mode?' minor':' major')}}
function startPractice(w){
 const p=ensurePractice();if(!p)return;
 if(w==='back'){stop();osmd=p.osmd;setSong(p.song);seek(p.pos||0);setMode(p.mode);PR=null;B.classList.remove('opts');showPracticeMenu();return}

 if(w==='rel'){p.key=relKey(p.key);p.chords=chordsOf(p.song,p.key);showPracticeMenu();return}
 stop();if(S.song===p.song){p.pos=S.pos;p.mode=$('main').dataset.mode}
 let sp;
 if(w==='r'||w==='l'||w==='b')sp=buildScale(p.key,w);
 else if(w==='c')sp=buildChords(p.key,p.chords,false);
 else if(w==='a')sp=buildChords(p.key,p.chords,true);
 else sp=buildMap(p.key,p.song);
 if(sp.kind!=='map'&&!sp.notes.length){toast2('No chords found in this piece');return}
 sp.composer=sp.sub||'';
 osmd=null;S.hands=[true,true];document.querySelectorAll('#handseg button').forEach(x=>x.setAttribute('aria-pressed',x.dataset.h==='both'));
 if(sp.kind==='practice'||sp.kind==='map'){sp.lo=sp.lo;}
 if(sp.kind==='practice'){let lo=127,hi=0;for(const n of sp.notes){lo=Math.min(lo,n.m);hi=Math.max(hi,n.m)}sp.lo=Math.max(21,lo-3-(lo-3)%12*0);sp.hi=Math.min(108,hi+3)}
 setSong(sp);setMode('fall');B.classList.remove('opts');setTimeout(showPracticeMenu,50);bump();
}

/* ---------- start ---------- */
fit();requestAnimationFrame(frame);
let started=false; // until the first piece is up, a reload should still land on the library
const saveWhere=()=>{try{if(S.src&&S.song)sessionStorage.setItem('pr-last',JSON.stringify({src:S.src,pos:PR&&S.song!==PR.song?PR.pos:curPos(),lib:!started||$('find').classList.contains('on')}))}catch(e){}};
addEventListener('pagehide',saveWhere);document.addEventListener('visibilitychange',()=>{if(document.hidden){saveWhere();if(S.playing||waiting){stop();updateUI();S.dirty=true;B.classList.remove('idle')}}});
(async()=>{
 let last=null;try{last=JSON.parse(sessionStorage.getItem('pr-last')||'null')}catch(e){}
 try{
  if(last&&last.src){
   if(last.src.cat)await pickCatalog(CATALOG.find(c=>c.id===last.src.cat));
   else{const r=(await Store.list()).find(x=>x.id===last.src.id);if(!r)throw 0;await openRec(r)}
   if(last.pos>0&&S.song.notes.length)seek(last.pos);if(last.lib)$('open').click();
   return;
  }
 }catch(e){}
 await pickCatalog(CATALOG[0]).catch(e=>alert_('Could not load the first piece.'));
 $('find').classList.add('on');$('notice').innerHTML='';await renderFind();
})().finally(()=>{started=true;const s=$('splash');if(s){s.classList.add('off');setTimeout(()=>s.remove(),200)}setTimeout(audio,300);});
window.__app={S,importFile,loadFromText,setSong,dbg:()=>({fits,W,H,dpr,cw:cv.width,ch:cv.height,t:ctx&&ctx.currentTime,st:ctx&&ctx.state})};

/* ---------- split divider ---------- */
(function(){const m=$('main'),fw=$('fallwrap'),sp=$('split');
 const apply=p=>{fw.style.flexBasis=p+'%'};
 const row=()=>LAND();
 const key=()=>'pr-split-'+(row()?'l':'p');
 const go=()=>{const saved=+localStorage.getItem(key());if(m.dataset.mode==='both'&&saved)apply(saved);else fw.style.flexBasis=''};
 new MutationObserver(go).observe(m,{attributes:true,attributeFilter:['data-mode']});go();matchMedia('(min-width:1000px),(orientation:landscape) and (max-height:600px)').addEventListener('change',go);
 let on=false;
 const pt=e=>(e.touches&&e.touches[0])||(e.changedTouches&&e.changedTouches[0])||e;
 const mv=e=>{if(!on)return;if(e.cancelable)e.preventDefault();const t=pt(e),r=m.getBoundingClientRect();const p=row()?(t.clientX-r.left)/r.width*100:(t.clientY-r.top)/r.height*100;const c=Math.max(15,Math.min(80,p));apply(c);try{localStorage.setItem(key(),c.toFixed(1))}catch(_){}S.dirty=false;fit();draw()};
 const end=()=>{if(!on)return;on=false;S.dragAt=performance.now();m.classList.remove('drag');for(const [n,f] of [['touchmove',mv],['touchend',end],['touchcancel',end],['pointermove',mv],['pointerup',end],['pointercancel',end]])removeEventListener(n,f);fit();draw();if(osmd)setTimeout(()=>syncCursor(curPos()),50)};
 const st=e=>{if(on)return;on=true;if(e.cancelable)e.preventDefault();e.stopPropagation();m.classList.add('drag');
  if(e.type==='touchstart'){addEventListener('touchmove',mv,{passive:false});addEventListener('touchend',end);addEventListener('touchcancel',end)}
  else{addEventListener('pointermove',mv);addEventListener('pointerup',end);addEventListener('pointercancel',end)}};
 sp.addEventListener('touchstart',st,{passive:false});
 sp.addEventListener('pointerdown',e=>{if(e.pointerType==='touch')return;st(e)});
})();
}
