// Real Chromium layout checks, using its DevTools protocol with no npm packages.
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),http=require('node:http'),cp=require('node:child_process'),assert=require('node:assert/strict');
const delay=ms=>new Promise(r=>setTimeout(r,ms));
const profile=fs.mkdtempSync(path.join(os.tmpdir(),'labelprint-chrome-'));
const chrome=process.env.CHROME_BIN||(process.platform==='win32'?'C:/Program Files/Google/Chrome/Application/chrome.exe':'/usr/bin/google-chrome');
let child,socket,server;
(async()=>{
  server=http.createServer((req,res)=>{res.setHeader('Content-Type','text/html; charset=utf-8');res.end(fs.readFileSync('app/src/main/assets/index.html'));});
  await new Promise(r=>server.listen(0,'127.0.0.1',r));
  child=cp.spawn(chrome,['--headless=new','--no-sandbox','--disable-gpu','--disable-dev-shm-usage','--no-first-run','--no-default-browser-check','--remote-debugging-port=0','--user-data-dir='+profile,'about:blank'],{windowsHide:true,stdio:['ignore','ignore','pipe']});
  let errors='';child.stderr.on('data',d=>errors+=d.toString());child.on('error',e=>errors+=e.message);
  const active=path.join(profile,'DevToolsActivePort');
  for(let n=0;!fs.existsSync(active)&&n<150;n++)await delay(100);
  assert.ok(fs.existsSync(active),'Chrome did not start: '+errors.slice(-1500));
  const port=fs.readFileSync(active,'utf8').split('\n')[0];
  const target=await (await fetch('http://127.0.0.1:'+port+'/json/new?about:blank',{method:'PUT'})).json();
  socket=new WebSocket(target.webSocketDebuggerUrl);await new Promise((resolve,reject)=>{socket.onopen=resolve;socket.onerror=reject;});
  let id=0;const pending=new Map(),exceptions=[];
  socket.onmessage=event=>{const m=JSON.parse(event.data);if(m.id){const p=pending.get(m.id);pending.delete(m.id);if(m.error)p.reject(Error(JSON.stringify(m.error)));else p.resolve(m.result);}if(m.method==='Runtime.exceptionThrown')exceptions.push(m.params.exceptionDetails);};
  const cdp=(method,params={})=>new Promise((resolve,reject)=>{const n=++id;pending.set(n,{resolve,reject});socket.send(JSON.stringify({id:n,method,params}));});
  const evaluate=async expression=>{const r=await cdp('Runtime.evaluate',{expression,returnByValue:true,awaitPromise:true});if(r.exceptionDetails)throw Error(JSON.stringify(r.exceptionDetails));return r.result.value;};
  await cdp('Runtime.enable');await cdp('Page.enable');
  await cdp('Emulation.setDeviceMetricsOverride',{width:390,height:844,deviceScaleFactor:1,mobile:false});
  await cdp('Page.navigate',{url:'http://127.0.0.1:'+server.address().port});
  for(let i=0;i<100;i++){if(await evaluate("document.readyState==='complete'&&typeof doc!=='undefined'"))break;await delay(50);}
  await evaluate("document.getElementById('newProject').click();document.querySelector('[data-add=text]').click()");await delay(250);
  const screenshot=async name=>{if(!process.env.LABELPRINT_SCREENSHOT_DIR)return;fs.mkdirSync(process.env.LABELPRINT_SCREENSHOT_DIR,{recursive:true});const r=await cdp('Page.captureScreenshot',{format:'png'});fs.writeFileSync(path.join(process.env.LABELPRINT_SCREENSHOT_DIR,name+'.png'),Buffer.from(r.data,'base64'));};
  const layout=()=>evaluate(`(()=>{const rect=id=>{const r=document.getElementById(id).getBoundingClientRect();return {x:r.x,y:r.y,w:r.width,h:r.height,b:r.bottom};};return {height:innerHeight,width:innerWidth,scroll:document.documentElement.scrollHeight,horizontal:document.documentElement.scrollWidth,preview:rect('paperScroll'),properties:rect('properties'),inspector:rect('inspectorScroll'),footer:document.querySelector('footer').getBoundingClientRect().top,theme:document.documentElement.getAttribute('data-theme')};})()`);
  for(const [w,h] of [[390,844],[360,640],[320,568],[390,480],[844,390],[1280,800]]){
    await cdp('Emulation.setDeviceMetricsOverride',{width:w,height:h,deviceScaleFactor:1,mobile:false});await delay(150);
    const r=await layout();assert.ok(r.preview.h>=50,JSON.stringify(r));assert.ok(r.inspector.h>=40,JSON.stringify(r));assert.ok(r.properties.b<=r.footer+1,JSON.stringify(r));assert.ok(r.scroll<=h+2,JSON.stringify(r));assert.ok(r.horizontal<=w+2,JSON.stringify(r));
    await evaluate("document.getElementById('inspectorScroll').scrollTop=10000");const after=await layout();assert.equal(after.preview.y,r.preview.y);assert.equal(after.preview.h,r.preview.h);
    await screenshot('editor-'+w+'x'+h);
  }
  await cdp('Emulation.setDeviceMetricsOverride',{width:390,height:844,deviceScaleFactor:1,mobile:false});await delay(150);
  await evaluate("document.getElementById('inspectorScroll').scrollTop=0");await screenshot('editor-dark');
  const before=await evaluate("(()=>{const e=doc.elements.find(e=>e.id===selected);return {w:e.w,h:e.h,size:e.size};})()");
  const resized=await evaluate("(()=>{const input=document.querySelector('[data-field=w]');input.value=Number(input.value)*.75;input.dispatchEvent(new Event('input'));const e=doc.elements.find(e=>e.id===selected);return {w:e.w,h:e.h,size:e.size};})()");
  assert.ok(Math.abs(before.w/before.h-resized.w/resized.h)<1e-8);assert.ok(Math.abs(resized.size/before.size-.75)<1e-8);
  await evaluate("document.querySelector('[data-control=ratio]').click()");
  const unlocked=await evaluate("(()=>{const input=document.querySelector('[data-field=w]');input.value=Number(input.value)*.8;input.dispatchEvent(new Event('input'));const e=doc.elements.find(e=>e.id===selected);return {w:e.w,h:e.h};})()");assert.equal(unlocked.h,resized.h);
  // Resize a rotated object using a real pointer on its corner handle.
  await evaluate("addElement('icon','star');doc.elements.at(-1).rotation=30;refresh()");
  const corner=await evaluate(`(()=>{const e=doc.elements.at(-1),r=stage.getBoundingClientRect(),a=e.rotation*Math.PI/180;return {x:r.x+(e.x+e.w/2+(e.w*Math.cos(a)-e.h*Math.sin(a))/2)*8*viewScale,y:r.y+(e.y+e.h/2+(e.w*Math.sin(a)+e.h*Math.cos(a))/2)*8*viewScale,w:e.w,h:e.h};})()`);
  await cdp('Input.dispatchMouseEvent',{type:'mousePressed',x:corner.x,y:corner.y,button:'left',clickCount:1});
  await cdp('Input.dispatchMouseEvent',{type:'mouseMoved',x:corner.x+12,y:corner.y+18,button:'left',buttons:1});
  await cdp('Input.dispatchMouseEvent',{type:'mouseReleased',x:corner.x+12,y:corner.y+18,button:'left',clickCount:1});
  const dragged=await evaluate('({w:doc.elements.at(-1).w,h:doc.elements.at(-1).h})');assert.ok(dragged.w>corner.w);assert.ok(Math.abs(dragged.w/dragged.h-corner.w/corner.h)<1e-8);
  // Long rolls keep the selected object in the viewport after editing its position.
  await evaluate("doc.mode='continuous';doc.elements.at(-1).y=150;refresh();nearSelection(doc.elements.at(-1))");await delay(100);
  assert.ok(await evaluate('paperScroll.scrollTop>0'));
  await evaluate("orientProject(doc,true);doc.elements.at(-1).x=400;refresh();nearSelection(doc.elements.at(-1))");await delay(100);
  assert.ok(await evaluate('paperScroll.scrollLeft>0'),await evaluate('JSON.stringify({left:scroller.scrollLeft,width:scroller.clientWidth,total:scroller.scrollWidth,scale:viewScale,dim:dims(),element:doc.elements.at(-1),landscape:doc.landscape})'));
  await evaluate("doc.mode='gap';doc.landscape=false;doc.height=30;doc.elements=[];addElement('barcode');document.getElementById('inspectorScroll').scrollTop=0");
  const help=()=>evaluate("({text:document.getElementById('codeFeedback').textContent,invalid:document.getElementById('codeFeedback').classList.contains('invalid')})");
  const editField=(key,value)=>evaluate("(()=>{const input=document.querySelector('[data-field='+"+JSON.stringify(key)+"+']');input.value="+JSON.stringify(value)+";input.dispatchEvent(new Event('input'));})()");
  assert.match((await help()).text,/pusta/);await editField('text','Zażółć');assert.match((await help()).text,/ASCII/);assert.equal((await help()).invalid,true);
  await editField('text','ABC123');assert.equal((await help()).invalid,false);
  await editField('w','5');assert.match((await help()).text,/Za mała szerokość/);assert.match((await help()).text,/Minimum dla tej treści/);
  assert.ok(await evaluate("!document.getElementById('codeStatus').classList.contains('hidden')&&document.getElementById('codeStatus').textContent.includes('Za mała szerokość')"));
  await screenshot('barcode-error');await editField('w','40');assert.equal((await help()).invalid,false);
  await editField('barcodeKind','ean13');assert.match((await help()).text,/12 cyfr/);
  await editField('text','5901234123458');assert.match((await help()).text,/oczekiwano 7/);
  await editField('text','590123412345');assert.equal((await help()).invalid,false);assert.match((await help()).text,/5901234123457/);
  await evaluate('doc.elements.at(-1).x=100;update()');assert.match((await help()).text,/poza pole/);
  await evaluate("doc.elements.at(-1).x=1;doc.elements.at(-1).text='{1}';document.getElementById('names').value='590123412345\\nbad';document.getElementById('names').oninput();update()");
  const batchError=await evaluate("(()=>{try{job(makePrintList(records(),'series',0,1,1,1));return '';}catch(error){return error.message;}})()");assert.match(batchError,/Wpis 2/);assert.match(batchError,/EAN-13/);
  await evaluate("addElement('qr');document.getElementById('inspectorScroll').scrollTop=0");
  await editField('text','ą'.repeat(53));assert.match((await help()).text,/106 bajtów/);
  await editField('text','ą'.repeat(52));assert.equal((await help()).invalid,false);
  await editField('w','7');assert.match((await help()).text,/11,25 mm/);await screenshot('qr-error');
  await editField('w','18');assert.equal((await help()).invalid,false);
  await evaluate("document.getElementById('themeToggle').click()");assert.equal((await layout()).theme,'light');await screenshot('editor-light');
  await cdp('Page.reload');await delay(350);assert.equal(await evaluate("document.documentElement.getAttribute('data-theme')"),'light');
  assert.deepEqual(exceptions,[]);
  console.log('PASS: real Chrome layouts, fixed preview, scaling, themes and live barcode/QR guidance for content, size, checksum, placement and batch errors');
})().catch(e=>{console.error(e);process.exitCode=1;}).finally(async()=>{
  socket?.close();server?.close();if(child){child.kill();await delay(500);}try{fs.rmSync(profile,{recursive:true,force:true});}catch{}
});
