const puppeteer = require('/tmp/ui-browser/node_modules/puppeteer-core');
(async()=>{
const sleep=(ms)=>new Promise(r=>setTimeout(r,ms));
const b=await puppeteer.launch({executablePath:'/usr/bin/google-chrome',headless:'new',args:['--no-sandbox','--disable-dev-shm-usage']});
const p=await b.newPage(); await p.setViewport({width:1280,height:800});
// intercept: seed mock traces + companion list w/ pending approval + provider no_credential
await p.setRequestInterception(true);
p.on('request',(req)=>{const u=req.url();
  if(u.includes('/api/companion?action=list')) return req.respond({contentType:'application/json',body:JSON.stringify({approvals:[{id:'ap1',action:'drive',status:'pending',summary:'Drive access approval pending'}]})});
  if(u.includes('/api/companion?action=trace_list')) return req.respond({contentType:'application/json',body:JSON.stringify({traces:[{traceId:'t1',tool:'chat',label:'chat',status:'ok',startedAt:new Date().toISOString(),durationMs:1800}]})});
  if(u.includes('/api/companion?action=trace_tool')) return req.respond({contentType:'application/json',body:JSON.stringify({events:[{step:'intake',status:'ok'},{step:'brain_selected',status:'ok',provider:'gemini'},{step:'reply_sent',status:'ok',durationMs:1800}]})});
  if(u.includes('/api/setup')) return req.respond({contentType:'application/json',body:JSON.stringify({needsSetup:false})});
  if(u.includes('/api/settings')) return req.respond({contentType:'application/json',body:JSON.stringify({settings:{providers:[{name:'gemini',status:'active'},{name:'groq',status:'no_credential'}]}})});
  return req.continue();});
await p.goto('http://127.0.0.1:4174/?hud=1#cosmos',{waitUntil:'networkidle0'});
await sleep(1500);
// inject mock pending approvals + no_credential provider into store so dots render
await p.evaluate(()=>{const s=window.__JARVIS_STORE__; if(s){}}); // store hook may not exist; rely on fetch mocks
await sleep(2500);
// 1) simulate drag on the cosmos canvas -> 3D rotation view
const box=await p.evaluate(()=>{const c=document.querySelector('#cosmos canvas')||[...document.querySelectorAll('canvas')].pop();const r=c.getBoundingClientRect();return {x:r.x,y:r.y,w:r.width,h:r.height};});
await p.mouse.move(box.x+box.w*0.5, box.y+box.h*0.5);
await p.mouse.down();
for(let i=1;i<=12;i++){ await p.mouse.move(box.x+box.w*0.5+i*18, box.y+box.h*0.5-i*6); await sleep(40);}
await p.mouse.up(); await sleep(400);
await p.screenshot({path:'/downloads/jarvis-3d-rotated.png'});
// 2) approval amber dot: click system node (drive) — find details panel
await p.mouse.move(box.x+box.w*0.62, box.y+box.h*0.5); await p.mouse.click(box.x+box.w*0.62, box.y+box.h*0.5); await sleep(600);
await p.screenshot({path:'/downloads/jarvis-interact-detail.png'});
await b.close();

})().catch(e=>{console.error(e);process.exit(1)});
