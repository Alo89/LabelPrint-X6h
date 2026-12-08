const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const html=fs.readFileSync('app/src/main/assets/index.html','utf8');
const scripts=[...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map(x=>x[1]);
assert.equal(scripts.length,2);
for(const s of scripts)new vm.Script(s);
const editor=scripts[1],lines=editor.split('\n');
const funcs=lines.filter(x=>/^function (columns|fieldIndex|textFor|contentBottom|dims)\(/.test(x)).join('\n');
const f=new Function(funcs+'\nreturn {columns,fieldIndex,textFor,dims};')();
assert.deepEqual(f.columns('Jan;;00123;'),['Jan','','00123','']);
const field=n=>({type:'variable',fieldNo:n,text:'{tekst}'});
assert.equal(f.textFor(field(1),'Jan;Kowalski;6077555322',1),'Jan');
assert.equal(f.textFor(field(2),'Jan;Kowalski;6077555322',1),'Kowalski');
assert.equal(f.textFor(field(3),'Jan;Kowalski;6077555322',1),'6077555322');
assert.equal(f.textFor(field(2),'Jan;;123',1),'');
assert.equal(f.textFor(field(3),'Jan;Kowalski',1),'');
assert.equal(f.textFor(field(3),'Jan;Kowalski;00123',1),'00123');
assert.equal(f.textFor({type:'text',text:'{1}/{2}/{pole3}/{nr}'},'Jan;;3',7),'Jan//3/7');
assert.deepEqual(f.dims({mode:'gap',width:50,height:20,elements:[]}),{w:384,h:160});
assert.deepEqual(f.dims({mode:'continuous',width:50,height:20,elements:[{y:123.5,h:8,stroke:.25}]}),{w:384,h:1069});
const X6=new Function(scripts[0]+'\nreturn X6;')();
const frames=X6.raster(new Uint8Array(384*512*4),384,512);
assert.equal(frames.length,512);
assert.deepEqual([...X6.feed(X6.rows(2))].slice(6,8),[16,0]);
const art=lines.find(x=>x.startsWith('const artwork='));
assert.ok(art);
assert.equal(Object.keys(JSON.parse(art.slice('const artwork='.length,-1))).length,75);
assert.match(html,/<select id="mode">/);assert.match(html,/<option value="gap">/);assert.match(html,/<option value="continuous">/);
console.log('PASS: JS syntax, 8 variable field cases, continuous length, raster and clipart count');

assert.deepEqual([...X6.move(800)], [...X6.frame(0xa1,[0x20,0x03])]);
assert.deepEqual([...X6.move(-8)], [...X6.frame(0xa0,[8,0])]);
assert.deepEqual([...X6.status()], [0x51,0x78,0xa3,0,1,0,0,0,255]);
assert.equal(X6.decodeStatus([1,0x1b,0x25]).paperMissing,true);
assert.equal(X6.decodeStatus([0,0x11,0x25]).paperMissing,false);
assert.equal(X6.decodeStatus([0x8e]).busy,true);
const got=[],bad=[];
const parse=X6.parser(f=>got.push(f),f=>bad.push(f));
const reply=X6.frame(0xa3,[1,0x1b,0x25]);reply[3]=1;
parse(reply.slice(0,5));assert.equal(got.length,0);parse(reply.slice(5));assert.equal(got.length,1);assert.equal(got[0].data[0],1);
const invalid=reply.slice();invalid[invalid.length-2]^=1;parse(invalid);parse(reply);assert.equal(got.length,2);assert.equal(bad.length,1);
assert.match(html,/id="testFeed" value="20" min="-10" max="1000"/);
console.log('PASS: forward/reverse, A3 query, status bits, split frames, invalid CRC and feed limits');

assert.equal(X6.decodeStatus([0,0x16,0x25]).analog,22);
assert.equal(X6.decodeStatus([0]).analog,null);
assert.equal(X6.sensorThreshold(0x11,0x16),19.5);
assert.equal(X6.sensorThreshold(17,17),null);
assert.equal(X6.sensorThreshold(null,22),null);
assert.equal(X6.edgePhase('seekGap',20,19.5),'seekLabel');
assert.equal(X6.edgePhase('seekLabel',17,19.5),'done');
assert.equal(X6.edgePhase('seekGap',17,19.5),'seekGap');
console.log('PASS: analog sensor and optical edge state machine');

const trace=Array.from({length:141},(_,i)=>({mm:i*.5,value:((i*.5+7)%22)>=20?22:17}));
const measurement=X6.analyzeScan(trace);
assert.equal(measurement.reason,null);assert.equal(measurement.length,20);assert.equal(measurement.space,2);assert.equal(measurement.threshold,19.5);
assert.equal(X6.analyzeScan(trace.map(p=>({...p,value:17}))).length,undefined);
const mark=X6.markJob(3,384,0,8);
assert.equal(mark.filter(f=>f[2]===0xa2).length,8);
assert.equal(mark.filter(f=>f[2]===0xa1||f[2]===0xa0).length,0);
assert.equal(mark.find(f=>f[2]===0xbe)[6],0);
assert.equal(mark.filter(f=>f[2]===0xa2&&f.slice(6,54).some(v=>v!==0)).length,2);
console.log('PASS: optical scan dimensions and short eject pattern');

const paper={gap:2,correction:0,scale:100,endFeed:7.5,paperCal:{exit:null}};
const countRows=f=>f?f[6]+256*f[7]:0;
for(const mode of ['gap','continuous']){
  const d={...paper,mode};
  assert.deepEqual(Array.from({length:3},(_,i)=>countRows(X6.spacing(d,i,3))),[16,16,60]);
  assert.equal(countRows(X6.spacing(d,0,1)),60);
  assert.equal(X6.retractStart(d)[2],0xa0);
  assert.equal(countRows(X6.retractStart(d)),countRows(X6.spacing(d,2,3)));
}
const calibrated={...paper,scale:105,correction:.5,paperCal:{exit:12.25}};
assert.equal(countRows(X6.spacing(calibrated,0,3)),21);
assert.equal(countRows(X6.retractStart(calibrated)),countRows(X6.spacing(calibrated,2,3)));
assert.equal(X6.effectiveExit(calibrated),12.25);
assert.equal(X6.spacing({...paper,gap:0},0,3),null);
assert.equal(X6.retractStart({...paper,endFeed:0}),null);
assert.deepEqual(X6.copiesOf({text:'Jan;Kowalski',nr:5},3),Array.from({length:3},()=>({text:'Jan;Kowalski',nr:5})));
console.log('PASS: copy spacing in both modes, matching retract/eject, fixed record repetition');

assert.equal(f.textFor({type:'text',text:'{rok}/{licznik}/{nr}'},'',7,3,new Date(2026,11,7)), '2026/3/7');
assert.match(html,/id="newProject"/);
assert.match(html,/id="printerSettings"/);
assert.match(html,/id="imageFile"/);
console.log('PASS: project UI and system variables');

const storage=new Map();
class Fake{
constructor(id=''){this.id=id;this.value='';this.children=[];this.style={};this.dataset={};this.clientWidth=380;this.clientHeight=300;this.scrollTop=0;this.scrollHeight=1200;this.width=384;this.height=160;this.cls=new Set();this.classList={toggle:(k,on)=>{const enabled=on??!this.cls.has(k);if(enabled)this.cls.add(k);else this.cls.delete(k);return enabled;},add:k=>this.cls.add(k),remove:k=>this.cls.delete(k),contains:k=>this.cls.has(k)};}
append(...x){this.children.push(...x)} replaceChildren(...x){this.children=x} add(x){this.children.push(x)} setAttribute(k,v){this[k]=v} addEventListener(){} get selectedOptions(){return this.children.filter(x=>x.value===this.value)} getBoundingClientRect(){return {left:0,top:0,bottom:300,width:380,height:300}} setPointerCapture(){} scrollBy(o){this.scrollTop+=o.top} click(){this.onclick?.({target:this})}
getContext(){return new Proxy({measureText:s=>({width:String(s).length*8}),getImageData:(x,y,w,h)=>({data:new Uint8Array(w*h*4)})},{get:(o,k)=>k in o?o[k]:(()=>{}),set:(o,k,v)=>(o[k]=v,true)})}
querySelectorAll(selector){const all=this.children.flatMap(x=>x instanceof Fake?[x,...x.querySelectorAll(selector)]:[]);return selector==='[data-field]'?all.filter(x=>x.dataset.field):all;}
}
const ids=Object.fromEntries([...html.matchAll(/\bid="([^"]+)"/g)].map(x=>[x[1],new Fake(x[1])]));
const tabs=['edit','data','paper','print','printer','diag','updates'].map(tab=>{const b=new Fake();b.dataset={tab};return b});
const foot=new Fake();
const dom={documentElement:new Fake(),body:new Fake(),getElementById:id=>ids[id]??(()=>{throw Error('Missing '+id)})(),querySelector:s=>s==='footer'?foot:null,querySelectorAll:s=>s==='[data-tab]'?tabs:s==='.tab'?['home','edit','data','paper','print','printer','diag','updates'].map(x=>ids[x]):[],createElement:()=>new Fake(),createTextNode:t=>t};
function Option(t,v){this.text=t;this.value=v}
const api=new Function('document','window','localStorage','Option','requestAnimationFrame','Path2D','prompt','confirm','AndroidBLE','setInterval',scripts.join('\n')+'\nreturn {getDoc:()=>doc,printer,library,openProject,job,showTab,moveSpeedFrames};')(dom,{addEventListener(){}},{getItem:k=>storage.get(k)??null,setItem:(k,v)=>storage.set(k,v)},Option,fn=>fn(),class{},()=> 'Test',()=>true,undefined,()=>0);
assert.equal(ids.home.cls.has('hidden'),false);
ids.newProject.click();
assert.equal(api.getDoc().gap,3);
ids.names.value='Jan;Kowalski';ids.names.oninput();
ids.endFeed.value='7.5';ids.endFeed.onchange();
ids.backFeed.value='6';ids.backFeed.onchange();
ids.homeBack.click();
const id=Object.keys(api.library)[0];
assert.equal(api.library[id].data,'Jan;Kowalski');
assert.equal(api.library[id].doc.endFeed,undefined);
assert.equal(api.library[id].doc.scale,undefined);
api.openProject(id);
assert.equal(ids.names.value,'Jan;Kowalski');
assert.equal(api.printer.endFeed,7.5);
assert.equal(api.printer.backFeed,6);
assert.deepEqual(api.job([{text:'',nr:1},{text:'',nr:2}]).filter(f=>f[2]===0xa1).map(countRows),[24,60]);
console.log('PASS: startup, project round-trip, independent printer settings and print spacing');

assert.match(html,/\.align-buttons\{[^}]*flex-wrap:nowrap/);
assert.match(editor,/align-lines align-/);
console.log('PASS: compact horizontal alignment controls');

assert.equal(api.printer.reverseSpeed,32);
assert.equal(api.printer.forwardSpeed,16);
assert.deepEqual(api.moveSpeedFrames(X6.move(-60)).map(f=>f[2]),[0xbd,0xa0,0xbd]);
assert.deepEqual(api.moveSpeedFrames(X6.move(-60)).filter(f=>f[2]===0xbd).map(f=>f[6]),[32,16]);
ids.forwardSpeed.value='24';ids.forwardSpeed.onchange();
ids.reverseSpeed.value='99';ids.reverseSpeed.onchange();
assert.equal(api.printer.reverseSpeed,32);
assert.deepEqual(api.moveSpeedFrames(X6.move(60)).filter(f=>f[2]===0xbd).map(f=>f[6]),[24,16]);
assert.equal(api.library[id].doc.reverseSpeed,undefined);
assert.equal(api.library[id].doc.forwardSpeed,undefined);
console.log('PASS: independent movement speeds and print speed restoration');

assert.match(html,/id="paperFlagText"/);
assert.match(html,/id="addSketch"/);
assert.match(html,/solidHeart/);
assert.match(editor,/render\(preview,p\.doc/);
assert.match(html,/id="endFeed"[\s\S]*id="forwardSpeed"[\s\S]*id="backFeed"[\s\S]*id="reverseSpeed"[\s\S]*id="scale"[\s\S]*id="delay"/);
ids.homeBack.click();
assert.ok(ids.projectList.children.length>0);
console.log('PASS: project previews, paper indicator, sketch and movement settings layout');

const atlasLine=editor.split('\n').find(l=>l.startsWith('const generatedAtlases='));
const atlas=JSON.parse(atlasLine.slice('const generatedAtlases='.length,-1));
assert.equal(Object.values(atlas).reduce((n,g)=>n+g.names.length,0),89);
for(const g of Object.values(atlas)){assert.equal(g.names.length,g.columns*g.columns);assert.ok(g.png.startsWith('iVBORw0KGgo'));}
console.log('PASS: embedded generated raster atlases, all 89 icons');

const codeFns=editor.slice(editor.indexOf('function barcode128('),editor.indexOf('function textFor('));
const codes=new Function(codeFns+'\nreturn {barcode128,qrMatrix,codePlan,makePrintList,utf8};')();
assert.deepEqual(codes.makePrintList(['a','b','c'],'series',0,2,2,100),[{text:'b',nr:2,serial:100},{text:'b',nr:2,serial:101},{text:'c',nr:3,serial:102},{text:'c',nr:3,serial:103}]);
assert.equal(codes.barcode128('A').reduce((a,b)=>a+b,0),46);
assert.equal(codes.qrMatrix('abc').length,21);
assert.equal(codes.qrMatrix('x'.repeat(104)).length,37);
assert.deepEqual(codes.utf8('Łódź'),[197,129,195,179,100,197,186]);
assert.ok(codes.qrMatrix('Łódź').every(r=>r.every(b=>b===0||b===1)));
const gray=new Uint8Array(4*4*4).fill(128);for(let i=3;i<gray.length;i+=4)gray[i]=255;
assert.equal(X6.raster(gray,4,4,true).reduce((n,f)=>n+Array.from(f.slice(6,54)).reduce((a,b)=>a+b.toString(2).replace(/0/g,'').length,0),0),8);
const raw=new Uint8Array(192);for(let i=0;i<192;i++)raw[i]=i;
const lzo=X6.lzoRow(raw);assert.equal(lzo[0],209);assert.deepEqual(Array.from(lzo.slice(1,193)),Array.from(raw));assert.deepEqual(Array.from(lzo.slice(193)),[17,0,0]);
const cf=X6.grayFrame(raw);assert.equal(cf[2],207);assert.deepEqual(Array.from(cf.slice(6,10)),[192,0,196,0]);assert.equal(cf[cf.length-2],X6.crc(cf.slice(6,-2)));
assert.deepEqual(Array.from(X6.graySetup(3)[2]),[81,120,190,0,2,0,1,1,18,255]);
assert.equal(X6.grayPack(Uint8Array.from([255,255,255,255,0,0,0,255]),2,0)[95],0); // centered pixels straddle byte boundary
assert.equal(X6.grayPack(Uint8Array.from([255,255,255,255,0,0,0,255]),2,0)[96],15);
assert.equal(X6.grayTest(3).filter(f=>f[2]===207).length,41);
console.log('PASS: independent serial sequence, QR, Code 128, dithering and Gray16 packets');

api.openProject(id);ids.orientation.value='landscape';ids.orientation.onchange();
assert.equal(api.getDoc().landscape,true);
assert.equal(ids.canvas.height,384);
const landscapeJob=api.job([{text:'Test',nr:1}]);assert.equal(landscapeJob.filter(f=>f[2]===0xa2).length,160);
ids.orientation.value='portrait';ids.orientation.onchange();assert.equal(api.getDoc().landscape,false);
const ean=new Function(codeFns+'\nreturn eanData;')();
assert.equal(ean('590123412345','ean13').text,'5901234123457');
assert.equal(ean('5901234123457','ean13').bits.length,95);
assert.equal(ean('1234567','ean8').bits.length,67);
const guidance=new Function(codeFns+'\nreturn {codeMetrics,codePlan,codeRequirements,barcode128,qrMatrix,eanData};')();
const code128={type:'barcode',barcodeKind:'code128',w:46,h:14,caption:true,captionSize:2.5};
assert.equal(guidance.codeRequirements(code128,'AB12').minW,(4*11+55));
assert.equal(guidance.codeRequirements(code128,'AB12').minH,38);
assert.equal(guidance.codeRequirements(code128,'AB12').error,null);
assert.match(guidance.codeRequirements({...code128,w:5},'AB12').error,/co najmniej 12,375 mm/);
assert.match(guidance.codeRequirements({...code128,h:2},'AB12').error,/wyłącz tekst pod kodem/);
assert.equal(guidance.codeRequirements({...code128,h:2,caption:false},'AB12').error,null);
assert.throws(()=>guidance.barcode128('ą'),/polskie litery/);
assert.throws(()=>guidance.barcode128('ABC\n'),/enter/);
assert.throws(()=>guidance.barcode128('A'.repeat(61)),/60 znaków/);
assert.match(guidance.codeRequirements({...code128,w:48},'A'.repeat(30)).error,/48,125 mm/);
assert.equal(guidance.codeRequirements({...code128,w:48},'A'.repeat(29)).error,null);
assert.throws(()=>guidance.eanData('5901234123458','ean13'),/oczekiwano 7/);
assert.throws(()=>guidance.eanData('123X567','ean8'),/7 lub 8 cyfr/);
const eanHelp=guidance.codeRequirements({...code128,barcodeKind:'ean13'},'590123412345');
assert.equal(eanHelp.normalized,'Kod z cyfrą kontrolną: 5901234123457');
assert.match(eanHelp.rules,/12 cyfr/);assert.equal(eanHelp.minW,117);
const qr={type:'qr',w:18,h:18};assert.equal(guidance.codeRequirements(qr,'abc').minW,58);
assert.match(guidance.codeRequirements({...qr,w:7,h:20},'abc').error,/7,25 mm/);
assert.match(guidance.codeRequirements(qr,'').error,/pusta/);
assert.equal(guidance.codeRequirements(qr,'ą'.repeat(52)).count,'104 / 104 bajty UTF-8');
assert.equal(guidance.codeRequirements(qr,'ą'.repeat(52)).error,null);
assert.match(guidance.codeRequirements(qr,'ą'.repeat(53)).error,/106 bajtów/);
console.log('PASS: code requirements, exact minimum sizes, ASCII and EAN checksum errors, QR byte limit and caption-dependent height');
assert.match(html,/id="autoConnect"/);
assert.match(html,/id="printerPrefixes"/);
console.log('PASS: landscape project raster, rotation round trip, EAN and discovery controls');

const resizeCode=editor.slice(editor.indexOf('function resizeElement('),editor.indexOf('function scaleControls('));
const resize=new Function('doc',"const num=(v,d,min,max)=>Math.max(min,Math.min(max,Number.isFinite(+v)&&String(v).trim()!==''?+v:d));\n"+resizeCode+'\nreturn resizeElement;')({mode:'gap'});
const sized={type:'text',w:20,h:10,size:4};resize(sized,'w',40);assert.deepEqual(sized,{type:'text',w:40,h:20,size:8});
sized.keepRatio=false;resize(sized,'h',10);assert.equal(sized.w,40);assert.equal(sized.h,10);
resize(sized,'w',80,true);assert.equal(sized.h,20);assert.equal(sized.size,16);
const tall={type:'image',w:1,h:100};resize(tall,'w',150);assert.equal(tall.w,1.5);assert.equal(tall.h,150);
const tiny={type:'icon',w:10,h:20};resize(tiny,'h',.01);assert.equal(tiny.w,.125);assert.equal(tiny.h,.25);
const fixed={type:'icon',w:10,h:20,positionLocked:true};resize(fixed,'w',20,true);assert.equal(fixed.w,10);assert.equal(fixed.h,20);
const zoomBefore=api.job([{text:'Test',nr:1}]);ids.zoomIn.click();assert.deepEqual(api.job([{text:'Test',nr:1}]),zoomBefore);assert.ok(api.getDoc().viewZoom>1);ids.zoomFit.click();
assert.equal(dom.documentElement['data-theme'],'dark');ids.themeToggle.click();assert.equal(dom.documentElement['data-theme'],'light');ids.themeToggle.click();
console.log('PASS: proportional geometry and font scaling, unlocked dimensions, forced uniform scaling, size limits and theme switch');

const previewLine=editor.split('\n').find(l=>l.startsWith('function previewPlan('));
const planCopy=new Function(previewLine+'\nreturn previewPlan;')();
assert.deepEqual(planCopy(['A','B','C'],'series',0,2,2,100,9,3),{index:3,total:4,item:{text:'C',nr:3,serial:103,printed:13}});
assert.deepEqual(planCopy(['A','B'],'copies',1,1,3,7,20,1),{index:1,total:3,item:{text:'B',nr:2,serial:8,printed:22}});
assert.deepEqual(planCopy(['A','B'],'one',1,1,99,7,20,9),{index:0,total:1,item:{text:'B',nr:2,serial:7,printed:21}});
assert.deepEqual(planCopy([],'series',0,1,2,1,0,1),{index:1,total:2,item:{text:'',nr:1,serial:2,printed:2}});
console.log('PASS: print-preview planning for series start, repeated copies, one label, empty data and independent counters');

// Exercise the real editor with a deferred Android BLE bridge, including the
// window between starting a diagnostic write and receiving its GATT callback.
(async()=>{
  const win={addEventListener(){}},sent=[],diagnostics=[],ticks=[],nativeStorage=new Map();
  const bridge={configure(){},send:(data,delay)=>sent.push({data,delay}),diagnostic:data=>diagnostics.push(data),cancel(){}};
  const run=new Function('document','window','localStorage','Option','requestAnimationFrame','Path2D','prompt','confirm','AndroidBLE','setInterval',scripts.join('\n')+'\nreturn {pollPaperStatus,queryStatus,verifiedStatusModel,openProject,textFor,getProject:()=>activeProject,getLibrary:()=>library,getDoc:()=>doc,getBoundaries:()=>printBoundaries,getBusy:()=>busy,getPolling:()=>polling,getPending:()=>pendingStatus};')(dom,win,{getItem:k=>nativeStorage.get(k)??null,setItem:(k,v)=>nativeStorage.set(k,v)},Option,fn=>fn(),class{},()=> 'Test',()=>true,bridge,fn=>ticks.push(fn));
  const flush=async()=>{for(let i=0;i<20;i++)await Promise.resolve();};
  assert.equal(ticks.length,1);
  win.bleState('Connected',true);
  for(const name of ['','MX01-1234','YT01','Unknown','X6','X6hClone']){
    win.bleProfile(name,'dev-'+name);assert.equal(run.verifiedStatusModel(),false);
    await ticks[0]();assert.equal(diagnostics.length,0);assert.equal(ids.paperFlagText.textContent,'?');
  }
  for(const name of ['X6h','X6H-25F1','x6h_test']){win.bleProfile(name,'dev-'+name);assert.equal(run.verifiedStatusModel(),true);}
  const poll=run.pollPaperStatus();assert.equal(diagnostics.length,1);assert.equal(run.getPolling(),true);
  assert.equal(run.getBusy(),false);
  ids.newProject.click();ids.printOne.click();assert.equal(run.getBusy(),true);
  assert.equal(ids.print.cls.has('hidden'),false);assert.equal(ids.edit.cls.has('hidden'),true);
  assert.equal(run.getPending(),null);assert.equal(sent.length,0); // wait for write, not A3 reply
  await ticks[0]();assert.equal(diagnostics.length,1); // print owns the transport
  win.bleDiagDone(true,'');await poll;await flush();assert.equal(sent.length,1);
  assert.equal(run.getBusy(),true);assert.equal(run.getPolling(),false);
  const status=X6.frame(0xa3,[0,17]);status[3]=1;
  win.bleNotify(X6.hex(status));assert.equal(ids.paperFlagText.textContent,'OK');
  assert.equal(run.getBusy(),true); // late diagnostic reply cannot finish a print
  win.bleDone(true,'Sent');assert.equal(run.getBusy(),false);
  const resumed=run.pollPaperStatus();assert.equal(diagnostics.length,2);
  win.bleDiagDone(true,'');win.bleNotify(X6.hex(status));await resumed;
  assert.equal(run.getPolling(),false); // X6h diagnostics resume after printing
  win.bleProfile('MX01-1234','mx');await ticks[0]();assert.equal(diagnostics.length,2);
  win.bleNotify(X6.hex(status));assert.equal(ids.paperFlagText.textContent,'?');
  const manual=run.queryStatus();assert.equal(diagnostics.length,3);
  win.bleDiagDone(true,'');win.bleNotify(X6.hex(status));await manual; // explicit diagnostics retained
  ids.printOne.click();await flush();assert.equal(sent.length,2);win.bleDone(true,'Sent');
  win.bleProfile('X6h-25F1','x6');
  const cancelledPoll=run.pollPaperStatus();ids.printOne.click();ids.stop.click();
  win.bleDiagDone(true,'');await cancelledPoll;await flush();assert.equal(sent.length,2);assert.equal(run.getBusy(),false);
  const disconnectPoll=run.pollPaperStatus();ids.printOne.click();win.bleState('Disconnected',false);
  await disconnectPoll;await flush();assert.equal(sent.length,2);assert.equal(run.getBusy(),false);
  assert.equal(run.getPolling(),false);assert.equal(run.getPending(),null);
  console.log('PASS: automatic A3 allowlist, manual MX01 diagnostics, print priority during BLE write, late replies, polling restart, cancel and disconnect');
  win.bleState('Connected',true);ids.newProject.click();const project=run.getProject();assert.equal(run.getDoc().printedCopies,0);
  ids.sameCopies.value=3;ids.sameCopies.onchange();ids.printCopies.click();await flush();
  const boundaries=run.getBoundaries().map(p=>({...p}));assert.deepEqual(boundaries.map(p=>p.printed),[1,2,3]);
  assert.equal(run.textFor({type:'text',text:'Kopia {wydrukowano}'},'',1,99,new Date(),3),'Kopia 3');
  win.bleProgress(boundaries[0].end,999);assert.equal(run.getDoc().printedCopies,1);
  win.bleProgress(boundaries[0].end,999);assert.equal(run.getDoc().printedCopies,1);
  win.bleProgress(boundaries[1].end,999);win.bleDone(false,'Stopped');assert.equal(run.getDoc().printedCopies,2);
  win.bleProgress(99999,99999);assert.equal(run.getDoc().printedCopies,2);
  ids.printOne.click();await flush();assert.equal(run.getBoundaries()[0].printed,3);win.bleDone(true,'Sent');assert.equal(run.getDoc().printedCopies,3);
  ids.newProject.click();assert.equal(run.getDoc().printedCopies,0);run.openProject(project);assert.equal(run.getDoc().printedCopies,3);
  const saved=JSON.parse(nativeStorage.get('lp-project-library'));assert.equal(saved[project].doc.printedCopies,3);
  console.log('PASS: persistent per-project copy counter, variable substitution, partial series, idempotent progress, successful fallback and independent projects');
})().catch(e=>{console.error(e);process.exitCode=1;});
