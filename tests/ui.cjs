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
  for(let n=0;!fs.existsSync(active)&&n<450;n++){assert.equal(child.exitCode,null,'Chrome exited before starting: '+errors.slice(-1500));await delay(100);}
  assert.ok(fs.existsSync(active),'Chrome did not start: '+errors.slice(-1500));
  const port=fs.readFileSync(active,'utf8').split('\n')[0];
  const target=await (await fetch('http://127.0.0.1:'+port+'/json/new?about:blank',{method:'PUT'})).json();
  socket=new WebSocket(target.webSocketDebuggerUrl);await new Promise((resolve,reject)=>{socket.onopen=resolve;socket.onerror=reject;});
  let id=0;const pending=new Map(),exceptions=[];
  socket.onmessage=event=>{const m=JSON.parse(event.data);if(m.id){const p=pending.get(m.id);pending.delete(m.id);if(m.error)p.reject(Error(JSON.stringify(m.error)));else p.resolve(m.result);}if(m.method==='Runtime.exceptionThrown')exceptions.push(m.params.exceptionDetails);};
  const cdp=(method,params={})=>new Promise((resolve,reject)=>{const n=++id;pending.set(n,{resolve,reject});socket.send(JSON.stringify({id:n,method,params}));});
  const evaluate=async expression=>{const r=await cdp('Runtime.evaluate',{expression,returnByValue:true,awaitPromise:true});if(r.exceptionDetails)throw Error(JSON.stringify(r.exceptionDetails));return r.result.value;};
  const viewport=async(width,height)=>{await cdp('Emulation.setDeviceMetricsOverride',{width,height,screenWidth:width,screenHeight:height,deviceScaleFactor:width<760?2:1,mobile:width<760});await cdp('Emulation.setTouchEmulationEnabled',{enabled:width<760,maxTouchPoints:5});await delay(160);};
  const tap=async selector=>{const p=await evaluate(`(()=>{const e=document.querySelector(${JSON.stringify(selector)}),r=e.getBoundingClientRect();return {x:r.x+r.width/2,y:r.y+r.height/2,w:r.width,h:r.height,vw:innerWidth,vh:innerHeight};})()`);assert.ok(p.w>0&&p.h>0&&p.x>=0&&p.x<=p.vw&&p.y>=0&&p.y<=p.vh,'Invisible tap target '+selector+' '+JSON.stringify(p));await cdp('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x:p.x,y:p.y}]});await cdp('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});await delay(60);};
  await cdp('Runtime.enable');await cdp('Page.enable');
  await viewport(390,844);
  await cdp('Page.navigate',{url:'http://127.0.0.1:'+server.address().port});
  for(let i=0;i<100;i++){if(await evaluate("document.readyState==='complete'&&typeof doc!=='undefined'"))break;await delay(50);}
  await tap('#newProject');await tap('#editorAdd');await tap('[data-add=text]');await delay(180);
  const screenshot=async name=>{if(!process.env.LABELPRINT_SCREENSHOT_DIR)return;fs.mkdirSync(process.env.LABELPRINT_SCREENSHOT_DIR,{recursive:true});const r=await cdp('Page.captureScreenshot',{format:'png'});fs.writeFileSync(path.join(process.env.LABELPRINT_SCREENSHOT_DIR,name+'.png'),Buffer.from(r.data,'base64'));};
  const layout=()=>evaluate(`(()=>{const rect=id=>{const r=document.getElementById(id).getBoundingClientRect();return {x:r.x,y:r.y,w:r.width,h:r.height,b:r.bottom};};return {height:innerHeight,width:innerWidth,scroll:document.documentElement.scrollHeight,horizontal:document.documentElement.scrollWidth,preview:rect('paperScroll'),properties:rect('properties'),inspector:rect('inspectorScroll'),footerVisible:document.querySelector('footer').getClientRects().length>0,theme:document.documentElement.getAttribute('data-theme')};})()`);
  const visibleField=async key=>evaluate(`(()=>{const e=document.querySelector('[data-field='+${JSON.stringify(key)}+']'),r=e.getBoundingClientRect(),p=document.getElementById('inspectorScroll').getBoundingClientRect();return {visible:r.top>=p.top-1&&r.bottom<=p.bottom+1&&r.left>=p.left-1&&r.right<=p.right+1&&r.bottom<=innerHeight+1,h:r.height,w:r.width};})()`);
  for(const [w,h] of [[390,844],[360,800],[360,640],[320,568],[390,480],[844,390],[1280,800]]){
    await viewport(w,h);await evaluate("document.getElementById('inspectorScroll').scrollTop=0");
    const r=await layout();assert.ok(r.preview.h>=32,JSON.stringify(r));assert.ok(r.inspector.h>=(h>560?210:180),JSON.stringify(r));assert.ok(r.properties.b<=h+1,JSON.stringify(r));assert.equal(r.footerVisible,false);assert.ok(r.scroll<=h+2,JSON.stringify(r));assert.ok(r.horizontal<=w+2,JSON.stringify(r));
    const labelHeight=await evaluate('stage.getBoundingClientRect().height');assert.ok(labelHeight<=r.preview.h+1,JSON.stringify({w,h,labelHeight,r}));assert.ok(r.preview.h-labelHeight<=16,JSON.stringify({w,h,labelHeight,r}));
    assert.equal(await evaluate("document.querySelector('header').getClientRects().length"),0);assert.equal(await evaluate("document.getElementById('projectTabs').getClientRects().length"),0);
    const text=await visibleField('text');assert.equal(text.visible,true,JSON.stringify({w,h,text,r}));assert.ok(text.h>=52&&text.w>=160,JSON.stringify(text));
    if(h>560&&w<760)for(const key of ['x','y','w','h'])assert.equal((await visibleField(key)).visible,true,`${key} not visible at ${w}x${h}`);
    await screenshot('editor-'+w+'x'+h);
    await evaluate("document.getElementById('inspectorScroll').scrollTop=10000");const after=await layout();assert.equal(after.preview.y,r.preview.y);assert.equal(after.preview.h,r.preview.h);
  }
  // Fixed-size media hugs the actual label instead of reserving a tall empty
  // canvas. Smaller labels return space to properties; tall labels stay bounded.
  await viewport(390,844);await evaluate("doc.viewZoom=1;doc.width=50;doc.height=20;doc.landscape=false;refresh()");const normalLabel=await layout();await screenshot('fixed-label-50x20');
  await evaluate('doc.height=10;refresh()');const shortLabel=await layout();assert.ok(shortLabel.preview.h<normalLabel.preview.h-40);assert.ok(shortLabel.inspector.h>normalLabel.inspector.h+40);await screenshot('fixed-label-50x10');
  for(const [width,height,landscape] of [[50,3,false],[20,20,false],[50,80,false],[50,150,false],[50,20,true]]){
    await evaluate(`doc.width=${width};doc.height=${height};doc.landscape=${landscape};refresh()`);const r=await layout(),labelHeight=await evaluate('stage.getBoundingClientRect().height');
    assert.ok(labelHeight<=r.preview.h+1);assert.ok(r.preview.h-labelHeight<=16,JSON.stringify({width,height,landscape,r,labelHeight}));assert.ok(r.inspector.h>=210);assert.ok(r.scroll<=r.height+2);
  }
  await evaluate('doc.width=50;doc.height=20;doc.landscape=false;refresh()');
  // Focus the actual textarea by touch, type through Chrome input, then shrink
  // the visual viewport as an Android keyboard does. The focused field must
  // remain fully visible, not merely somewhere inside a scrollable panel.
  await viewport(390,844);await evaluate("document.getElementById('inspectorScroll').scrollTop=0");await tap('[data-field=text]');
  assert.equal(await evaluate('document.activeElement.dataset.field'),'text');await cdp('Input.insertText',{text:' Widoczne pole'});
  assert.ok(await evaluate("doc.elements.find(e=>e.id===selected).text.includes('Widoczne pole')"));
  await viewport(390,460);assert.equal((await visibleField('text')).visible,true);assert.ok((await layout()).preview.h>=32);await screenshot('keyboard-text');
  await evaluate("document.querySelector('[data-field=w]').focus()");await delay(150);assert.equal((await visibleField('w')).visible,true);await screenshot('keyboard-size');
  await evaluate('document.activeElement.blur()');await viewport(390,844);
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
  // Locking is stored with the object and blocks both movement and resizing.
  await evaluate("document.querySelector('[data-control=position-lock]').click()");
  const lockedGeometry=await evaluate('({x:doc.elements.at(-1).x,y:doc.elements.at(-1).y,w:doc.elements.at(-1).w,h:doc.elements.at(-1).h})');
  assert.equal(await evaluate('doc.elements.at(-1).positionLocked'),true);assert.equal(await evaluate("document.querySelector('[data-field=w]').disabled"),true);
  const center=await evaluate('(()=>{const e=doc.elements.at(-1),r=stage.getBoundingClientRect();return {x:r.x+(e.x+e.w/2)*8*viewScale,y:r.y+(e.y+e.h/2)*8*viewScale};})()');
  await cdp('Input.dispatchMouseEvent',{type:'mousePressed',x:center.x,y:center.y,button:'left',clickCount:1});
  await cdp('Input.dispatchMouseEvent',{type:'mouseMoved',x:center.x+18,y:center.y+14,button:'left',buttons:1});
  await cdp('Input.dispatchMouseEvent',{type:'mouseReleased',x:center.x+18,y:center.y+14,button:'left',clickCount:1});
  assert.deepEqual(await evaluate('({x:doc.elements.at(-1).x,y:doc.elements.at(-1).y,w:doc.elements.at(-1).w,h:doc.elements.at(-1).h})'),lockedGeometry);
  await evaluate('(()=>{const id=activeProject;saveCurrent();document.getElementById("homeBack").click();openProject(id);})()');
  assert.equal(await evaluate('doc.elements.at(-1).positionLocked'),true);await screenshot('element-locked');
  assert.equal(await evaluate("JSON.parse(localStorage.getItem('lp-project-library'))[activeProject].doc.elements.at(-1).positionLocked"),true);
  await evaluate("document.querySelector('[data-control=position-lock]').click()");
  const unlockedCenter=await evaluate('(()=>{const e=doc.elements.at(-1),r=stage.getBoundingClientRect();return {x:r.x+(e.x+e.w/2)*8*viewScale,y:r.y+(e.y+e.h/2)*8*viewScale};})()');
  await cdp('Input.dispatchMouseEvent',{type:'mousePressed',x:unlockedCenter.x,y:unlockedCenter.y,button:'left',clickCount:1});
  await cdp('Input.dispatchMouseEvent',{type:'mouseMoved',x:unlockedCenter.x+15,y:unlockedCenter.y+10,button:'left',buttons:1});
  await cdp('Input.dispatchMouseEvent',{type:'mouseReleased',x:unlockedCenter.x+15,y:unlockedCenter.y+10,button:'left',clickCount:1});
  assert.ok(await evaluate('doc.elements.at(-1).x>'+lockedGeometry.x));
  // Long rolls keep the selected object in the viewport after editing its position.
  await evaluate("doc.mode='continuous';doc.elements.at(-1).y=150;refresh();nearSelection(doc.elements.at(-1))");await delay(100);
  assert.ok(await evaluate('paperScroll.scrollTop>0'));
  await evaluate("orientProject(doc,true);doc.elements.at(-1).x=400;refresh();nearSelection(doc.elements.at(-1))");await delay(100);
  assert.ok(await evaluate('paperScroll.scrollLeft>0'),await evaluate('JSON.stringify({left:scroller.scrollLeft,width:scroller.clientWidth,total:scroller.scrollWidth,scale:viewScale,dim:dims(),element:doc.elements.at(-1),landscape:doc.landscape})'));
  const continuous=await layout();assert.ok(continuous.preview.h>280,JSON.stringify(continuous));
  const scale=await evaluate('viewScale');assert.ok(await evaluate('viewScale*384>=scroller.clientWidth*.8'));
  await evaluate('doc.elements.at(-1).x=1600;refresh();nearSelection(doc.elements.at(-1))');await delay(100);assert.equal(await evaluate('viewScale'),scale);
  await screenshot('continuous-large');await evaluate("document.getElementById('zoomIn').click()");assert.ok(Math.abs((await evaluate('viewScale'))/scale-1.25)<1e-8);
  await evaluate("document.getElementById('zoomFit').click()");assert.equal(await evaluate('viewScale'),scale);
  await evaluate("document.getElementById('expandPreview').click()");await delay(100);const expanded=await layout();assert.equal(expanded.properties.h,0);assert.ok(expanded.preview.h>continuous.preview.h+100);
  await screenshot('continuous-full');await tap('#showProperties');await delay(100);assert.ok((await layout()).inspector.h>210);
  assert.ok(await evaluate("['printOne','printAll','printCopies','sameCopies','copies','printTone','density','grayTest'].every(id=>document.getElementById(id).closest('#print'))"));
  assert.equal(await evaluate("document.getElementById('edit').querySelector('[id=printOne],[id=sameCopies],[id=printTone],[id=density]')===null"),true);
  await tap('#editorMenu');await tap('[data-editor-route=paper]');assert.ok(await evaluate("document.querySelector('header').getClientRects().length>0"));await tap('[data-tab=edit]');
  await tap('#editorBack');assert.equal((await layout()).footerVisible,true);
  await screenshot('print-tab');await evaluate("document.querySelector('[data-tab=edit]').click()");assert.equal((await layout()).footerVisible,false);
  await evaluate("showTab('diag');progressValue(37);setBusy(true);document.getElementById('diagStop').click();setBusy(false)");assert.equal(await evaluate('cancel'),true);assert.equal(await evaluate("document.getElementById('diagProgress').value"),37);
  await evaluate("showTab('edit')");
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
  await viewport(320,568);await evaluate("document.getElementById('inspectorScroll').scrollTop=0");assert.equal((await visibleField('text')).visible,true);await screenshot('phone-qr-properties');await viewport(390,844);
  // Selecting an object in full preview must restore its properties, with no
  // accidental movement caused by changing the canvas scale mid-gesture.
  await evaluate("doc.mode='gap';doc.landscape=false;doc.height=20;doc.elements=[];addElement('text');doc.elements.at(-1).x=3;doc.elements.at(-1).w=20;refresh();document.getElementById('expandPreview').click()");await delay(120);
  const selection=await evaluate('(()=>{const e=doc.elements.at(-1),r=stage.getBoundingClientRect();return {x:r.x+(e.x+e.w/2)*8*viewScale,y:r.y+(e.y+e.h/2)*8*viewScale,before:e.x};})()');
  await cdp('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x:selection.x,y:selection.y}]});await cdp('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});await delay(120);
  assert.ok((await layout()).inspector.h>210);assert.equal(await evaluate('doc.elements.at(-1).x'),selection.before);assert.equal((await visibleField('text')).visible,true);
  await evaluate("document.getElementById('themeToggle').click()");assert.equal((await layout()).theme,'light');await screenshot('editor-light');
  await cdp('Page.reload');await delay(350);assert.equal(await evaluate("document.documentElement.getAttribute('data-theme')"),'light');
  // A native bridge stub lets the real page consume production progress events
  // without a physical printer. Assert text actually drawn on the Print canvas.
  await cdp('Page.addScriptToEvaluateOnNewDocument',{source:`window.sentJobs=[];window.printTexts=[];window.AndroidBLE={configure(){},cancel(){},sendJob(data,delay,boundaries){window.sentJobs.push({data,delay,boundaries});}};const originalFill=CanvasRenderingContext2D.prototype.fillText;CanvasRenderingContext2D.prototype.fillText=function(text,...args){if(this.canvas.id==='printCanvas')window.printTexts.push(String(text));return originalFill.call(this,text,...args);};`});
  await cdp('Page.reload');await delay(350);
  await evaluate("document.getElementById('newProject').click();addElement('text');const e=doc.elements.at(-1);e.text='{1} / {licznik} / {wydrukowano}';e.x=1;e.y=2;e.w=46;e.h=12;e.size=3.5;doc.printedCopies=9;document.getElementById('names').value='Alpha\\nBeta';document.getElementById('names').oninput();document.getElementById('sameCopies').value=3;document.getElementById('sameCopies').onchange();document.getElementById('copies').value=2;document.getElementById('serialStart').value=100;document.getElementById('serialStart').onchange();showTab('print');update();");
  const drawn=()=>evaluate('window.printTexts.at(-1)');assert.equal(await drawn(),'Alpha / 100 / 10');const firstImage=await evaluate("document.getElementById('printCanvas').toDataURL()");
  await evaluate("document.getElementById('printViewNext').click()");assert.equal(await drawn(),'Alpha / 101 / 11');assert.notEqual(await evaluate("document.getElementById('printCanvas').toDataURL()"),firstImage);
  await evaluate("document.getElementById('printViewMode').value='series';document.getElementById('printViewMode').onchange();document.getElementById('printViewNext').click();document.getElementById('printViewNext').click()");assert.equal(await drawn(),'Beta / 102 / 12');await screenshot('print-series-planned');
  // Confirm dialogs are accepted only in this test page.
  await evaluate("window.confirm=()=>true;window.bleProfile('MX01-test','test');window.bleState('Connected',true);document.getElementById('printAll').click()");await delay(100);
  assert.equal(await evaluate('window.sentJobs.length'),1);assert.equal(await drawn(),'Alpha / 100 / 10');assert.equal(await evaluate("document.getElementById('printViewNext').disabled"),true);
  await evaluate('window.bleProgress(printBoundaries[1].end+1,printBoundaries.at(-1).end)');assert.equal(await drawn(),'Beta / 102 / 12');assert.ok(await evaluate("document.getElementById('printViewLabel').textContent.includes('sztuka 3 / 4')"));await screenshot('print-series-live');
  await evaluate("window.bleProgress(printBoundaries.at(-1).end,printBoundaries.at(-1).end);window.bleDone(true,'Sent')");assert.equal(await drawn(),'Beta / 103 / 13');assert.equal(await evaluate('doc.printedCopies'),13);assert.ok(await evaluate("document.getElementById('printViewLabel').textContent.includes('Wysłane zadanie')"));
  await evaluate("document.getElementById('printViewPrev').click()");assert.equal(await drawn(),'Beta / 102 / 12');await evaluate("document.getElementById('printViewUpcoming').click()");assert.equal(await drawn(),'Alpha / 100 / 14');
  await evaluate("document.getElementById('printCopies').click()");await delay(80);await evaluate("window.bleProgress(printBoundaries[0].end+1,printBoundaries.at(-1).end);window.bleDone(false,'Stopped')");assert.equal(await drawn(),'Alpha / 101 / 15');assert.equal(await evaluate('doc.printedCopies'),14);assert.ok(await evaluate("document.getElementById('printViewLabel').textContent.includes('Przerwane zadanie')"));
  await evaluate("document.getElementById('printOne').click()");await delay(80);await evaluate("window.bleDone(true,'Sent')");assert.equal(await drawn(),'Alpha / 100 / 15');assert.equal(await evaluate('doc.printedCopies'),15);
  await evaluate("doc.mode='continuous';doc.height=300;update()");assert.ok(await evaluate("document.getElementById('printCanvas').height<800"));await evaluate("document.getElementById('printScroll').scrollTop=1000");await delay(80);assert.ok(await evaluate("parseFloat(document.getElementById('printCanvas').style.top)>0"));assert.ok(await evaluate("document.getElementById('printCanvas').height<800"));
  assert.deepEqual(exceptions,[]);
  console.log('PASS: real Print canvas changes per copy and TXT record, live native progress, frozen completed/interrupted snapshots, future counter values and tiled continuous preview');
  console.log('PASS: fixed-label viewport follows label aspect ratio with no empty vertical canvas, smaller labels free inspector space, tall/rotated labels stay bounded and continuous-roll layout is retained');
  console.log('PASS: touch-driven mobile editor at 320/360/390 CSS px, visible text and geometry inputs, hidden connection/navigation chrome, keyboard viewport focus, add/menu navigation and automatic property restoration');
  console.log('PASS: large continuous-paper viewport, length-independent scale, view-only zoom, full preview, separate Print controls, diagnostic Stop and persistent position locks');
  console.log('PASS: real Chrome layouts, fixed preview, scaling, themes and live barcode/QR guidance for content, size, checksum, placement and batch errors');
})().catch(e=>{console.error(e);process.exitCode=1;}).finally(async()=>{
  socket?.close();server?.close();if(child){child.kill();await delay(500);}try{fs.rmSync(profile,{recursive:true,force:true});}catch{}
});
