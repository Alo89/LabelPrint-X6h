package pl.labelprint.x6h;

import android.Manifest;
import android.app.Activity;
import android.app.AlertDialog;
import android.bluetooth.*;
import android.bluetooth.le.*;
import android.content.*;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.*;
import android.util.Base64;
import android.webkit.*;
import android.view.WindowManager;
import org.json.JSONObject;
import java.util.*;
import java.io.*;
import java.util.concurrent.*;

public class MainActivity extends Activity {
    private static final UUID SERVICE = uuid("ae30"), WRITE = uuid("ae01"), NOTIFY = uuid("ae02"), CCCD = uuid("2902");
    private static UUID uuid(String s){ return UUID.fromString("0000"+s+"-0000-1000-8000-00805f9b34fb"); }
    private WebView web;
    private UpdateManager updates;
    private boolean updateChecked;
    private BluetoothAdapter adapter;
    private volatile BluetoothGatt gatt;
    private volatile BluetoothGattCharacteristic write;
    private volatile boolean ready, paused, cancelled, sending, diagnosing, destroyed;
    private volatile CountDownLatch writeLatch;
    private volatile int writeStatus;
    private final ExecutorService executor = Executors.newSingleThreadExecutor();
    private final Handler ui = new Handler(Looper.getMainLooper());
    private BluetoothLeScanner scanner;
    private ScanCallback scanCallback;
    private ValueCallback<Uri[]> fileCallback;
    private final Object notificationLock = new Object();
    private byte[] incoming = new byte[0];
    private volatile String deviceName = "";
    private int connectionGeneration;
    private boolean foreground, autoEnabled=true, manualStop, choosing, pageReady;
    private String prefixes="x6h,mx01,yt01";
    private final Runnable autoTick=new Runnable(){public void run(){if(destroyed)return;if(foreground&&pageReady&&autoEnabled&&!manualStop&&!choosing&&!sending&&gatt==null&&scanCallback==null&&adapter!=null){try{boolean ok=adapter.isEnabled();for(String p:permissions())ok&=checkSelfPermission(p)==PackageManager.PERMISSION_GRANTED;if(ok)startScan();}catch(Exception ignored){}}ui.postDelayed(this,10000);}};
    @Override protected void onResume(){super.onResume();foreground=true;ui.removeCallbacks(autoTick);ui.postDelayed(autoTick,1500);}
    @Override protected void onPause(){foreground=false;ui.removeCallbacks(autoTick);if(scanCallback!=null){connectionGeneration++;stopScan();}super.onPause();}
    private boolean compatible(String n,ScanResult r){if(n==null)return false;String lower=n.toLowerCase(Locale.ROOT);for(String p:prefixes.split(",")){String q=p.trim().toLowerCase(Locale.ROOT);if(!q.isEmpty()&&lower.startsWith(q))return true;}return false;}

    @Override public void onCreate(Bundle b) {
        super.onCreate(b);
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        getWindow().setStatusBarColor(0xff101820);
        getWindow().setNavigationBarColor(0xff101820);
        web = new WebView(this);
        updates = new UpdateManager(this, status -> js("window.updateStatus("+JSONObject.quote(status)+")"));
        web.setBackgroundColor(0xff101820);
        WebSettings s=web.getSettings(); s.setJavaScriptEnabled(true); s.setDomStorageEnabled(true);
        s.setAllowFileAccess(false); s.setAllowContentAccess(true);
        web.setWebViewClient(new WebViewClient(){
            @Override public void onPageFinished(WebView v,String url){if(!updateChecked&&url.startsWith("https://labelprint.local/")){updateChecked=true;pageReady=true;updates.check(false);}}
            @Override public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest r){ return true; }
            @Override public WebResourceResponse shouldInterceptRequest(WebView v,WebResourceRequest r){
                Uri u=r.getUrl(); if(!"https".equals(u.getScheme())||!"labelprint.local".equals(u.getHost())) return null;
                String path=u.getPath(); if(!"/index.html".equals(path)) return new WebResourceResponse("text/plain","UTF-8",404,"Not Found",Collections.emptyMap(),new ByteArrayInputStream(new byte[0]));
                try{return new WebResourceResponse("text/html","UTF-8",getAssets().open("index.html"));}catch(IOException e){return null;}
            }
        });
        web.setWebChromeClient(new WebChromeClient(){
            @Override public boolean onShowFileChooser(WebView v, ValueCallback<Uri[]> callback, FileChooserParams params){
                if(fileCallback!=null)fileCallback.onReceiveValue(null); fileCallback=callback;
                Intent i=new Intent(Intent.ACTION_OPEN_DOCUMENT); String[] accepted=params.getAcceptTypes();boolean images=false;for(String t:accepted)if(t!=null&&t.startsWith("image/"))images=true;i.setType(images?"image/*":"text/*"); i.addCategory(Intent.CATEGORY_OPENABLE);
                try{startActivityForResult(i,41);}catch(Exception e){fileCallback=null;callback.onReceiveValue(null);}return true;
            }
        });
        web.addJavascriptInterface(new Bridge(),"AndroidBLE");
        setContentView(web); web.loadUrl("https://labelprint.local/index.html");
        BluetoothManager m=(BluetoothManager)getSystemService(BLUETOOTH_SERVICE); adapter=m==null?null:m.getAdapter();
    }
    @Override protected void onActivityResult(int request,int result,Intent data){
        super.onActivityResult(request,result,data);
        if(request==41&&fileCallback!=null){fileCallback.onReceiveValue(result==RESULT_OK&&data!=null&&data.getData()!=null?new Uri[]{data.getData()}:null);fileCallback=null;}
        if(request==42&&result==RESULT_OK)startScan();
        if(request==43&&updates!=null)updates.installAfterPermission();
    }
    private void js(String script){ui.post(()->{if(!destroyed&&web!=null)web.evaluateJavascript(script,null);});}
    private void state(String text,boolean on){js("window.bleState("+JSONObject.quote(text)+","+on+")");}
    private void note(String text){js("window.bleNotify("+JSONObject.quote(text)+")");}
    private void done(boolean ok,String msg){js("window.bleDone("+ok+","+JSONObject.quote(msg)+")");}
    private String[] permissions(){return Build.VERSION.SDK_INT>=31?new String[]{Manifest.permission.BLUETOOTH_SCAN,Manifest.permission.BLUETOOTH_CONNECT}:new String[]{Manifest.permission.ACCESS_FINE_LOCATION};}
    private void connect(){
        if(adapter==null){state("Brak Bluetooth",false);return;}
        ArrayList<String> missing=new ArrayList<>();for(String p:permissions())if(checkSelfPermission(p)!=PackageManager.PERMISSION_GRANTED)missing.add(p);
        if(!missing.isEmpty()){requestPermissions(missing.toArray(new String[0]),40);return;}
        try{if(!adapter.isEnabled()){startActivityForResult(new Intent(BluetoothAdapter.ACTION_REQUEST_ENABLE),42);return;}startScan();}catch(Exception e){state("Bluetooth: "+e.getMessage(),false);}
    }
    @Override public void onRequestPermissionsResult(int r,String[] p,int[] g){super.onRequestPermissionsResult(r,p,g);if(r==40){for(String permission:permissions())if(checkSelfPermission(permission)!=PackageManager.PERMISSION_GRANTED){state("Brak uprawnień Bluetooth",false);return;}connect();}}
    private void stopScan(){if(scanner!=null&&scanCallback!=null){try{scanner.stopScan(scanCallback);}catch(Exception ignored){}}scanCallback=null;scanner=null;}
    private void startScan(){
        if(destroyed||sending)return;
        stopScan();closeGatt();final int generation=++connectionGeneration;
        try{scanner=adapter.getBluetoothLeScanner();if(scanner==null)throw new IllegalStateException("Bluetooth wyłączony");
            state("Szukam drukarek…",false);final LinkedHashMap<String,BluetoothDevice> found=new LinkedHashMap<>();final LinkedHashMap<String,String> names=new LinkedHashMap<>();
            scanCallback=new ScanCallback(){
                @Override public void onScanResult(int type,ScanResult r){ui.post(()->{if(generation!=connectionGeneration||scanCallback!=this)return;BluetoothDevice d=r.getDevice();String n=r.getScanRecord()==null?null:r.getScanRecord().getDeviceName();if(n==null){try{n=d.getName();}catch(Exception ignored){}}if(compatible(n,r)){found.put(d.getAddress(),d);names.put(d.getAddress(),n);}});}
                @Override public void onScanFailed(int code){ui.post(()->{if(generation==connectionGeneration){stopScan();connectionGeneration++;state("Błąd skanowania BLE: "+code,false);}});}
            };
            scanner.startScan(null,new ScanSettings.Builder().setScanMode(ScanSettings.SCAN_MODE_LOW_LATENCY).build(),scanCallback);
            ui.postDelayed(()->{if(generation!=connectionGeneration||scanCallback==null||destroyed)return;stopScan();if(found.isEmpty()){state("Nie znaleziono kompatybilnej drukarki. Zamknij TinyPrint / Fun Print i sprawdź zasilanie.",false);return;}String[] addresses=found.keySet().toArray(new String[0]);String[] titles=new String[addresses.length];for(int i=0;i<addresses.length;i++)titles[i]=names.get(addresses[i])+"  "+addresses[i];if(addresses.length==1){open(found.get(addresses[0]),names.get(addresses[0]));return;}choosing=true;new AlertDialog.Builder(this).setTitle("Wybierz drukarkę").setItems(titles,(dialog,index)->{choosing=false;open(found.get(addresses[index]),names.get(addresses[index]));}).setNegativeButton("Anuluj",(dialog,i)->{choosing=false;manualStop=true;state("Niepołączona",false);}).setOnCancelListener(d->{choosing=false;manualStop=true;state("Niepołączona",false);}).show();},5000);
        }catch(Exception e){stopScan();state("Skan: "+e.getMessage(),false);}
    }
    private void open(BluetoothDevice d,String name){
        closeGatt();int generation=++connectionGeneration;deviceName=name;state("Łączenie: "+name,false);
        try{gatt=d.connectGatt(this,false,callback,BluetoothDevice.TRANSPORT_LE);if(gatt==null)throw new IllegalStateException("Brak GATT");ui.postDelayed(()->{if(generation==connectionGeneration&&!ready){closeGatt();state("Przekroczono czas łączenia",false);}},15000);}catch(Exception e){closeGatt();state("Połączenie: "+e.getMessage(),false);}
    }
    private void closeGatt(){
        ready=false;paused=false;cancelled=true;write=null;
        synchronized(notificationLock){incoming=new byte[0];}
        CountDownLatch l=writeLatch;if(l!=null)l.countDown();
        BluetoothGatt old=gatt;gatt=null;if(old!=null){try{old.disconnect();}catch(Exception ignored){}try{old.close();}catch(Exception ignored){}}
    }
    private void fail(BluetoothGatt source,String message){ui.post(()->{if(source!=gatt)return;closeGatt();state(message,false);});}
    private final BluetoothGattCallback callback=new BluetoothGattCallback(){
        @Override public void onConnectionStateChange(BluetoothGatt g,int status,int newState){ui.post(()->{if(g!=gatt)return;if(status!=BluetoothGatt.GATT_SUCCESS||newState==BluetoothProfile.STATE_DISCONNECTED){closeGatt();state("Rozłączona (GATT "+status+")",false);return;}if(newState==BluetoothProfile.STATE_CONNECTED){try{if(!g.discoverServices())fail(g,"Nie można odkryć usług");}catch(Exception e){fail(g,e.toString());}}});}
        @Override public void onServicesDiscovered(BluetoothGatt g,int status){ui.post(()->{if(g!=gatt)return;try{if(status!=BluetoothGatt.GATT_SUCCESS)throw new IllegalStateException("GATT "+status);BluetoothGattService svc=g.getService(SERVICE);if(svc==null)throw new IllegalStateException("Brak usługi AE30");BluetoothGattCharacteristic wr=svc.getCharacteristic(WRITE),nt=svc.getCharacteristic(NOTIFY);if(wr==null||nt==null)throw new IllegalStateException("Brak AE01/AE02");int p=wr.getProperties();if((p&(BluetoothGattCharacteristic.PROPERTY_WRITE|BluetoothGattCharacteristic.PROPERTY_WRITE_NO_RESPONSE))==0)throw new IllegalStateException("AE01 nie obsługuje zapisu");write=wr;if(!g.setCharacteristicNotification(nt,true))throw new IllegalStateException("Nie można włączyć powiadomień");BluetoothGattDescriptor desc=nt.getDescriptor(CCCD);if(desc==null)throw new IllegalStateException("Brak CCCD");byte[] value=(nt.getProperties()&BluetoothGattCharacteristic.PROPERTY_NOTIFY)!=0?BluetoothGattDescriptor.ENABLE_NOTIFICATION_VALUE:BluetoothGattDescriptor.ENABLE_INDICATION_VALUE;boolean ok;if(Build.VERSION.SDK_INT>=33)ok=g.writeDescriptor(desc,value)==BluetoothStatusCodes.SUCCESS;else{desc.setValue(value);ok=g.writeDescriptor(desc);}if(!ok)throw new IllegalStateException("Nie można zapisać CCCD");}catch(Exception e){fail(g,"Usługi: "+e.getMessage());}});}
        @Override public void onDescriptorWrite(BluetoothGatt g,BluetoothGattDescriptor d,int status){ui.post(()->{if(g!=gatt||!CCCD.equals(d.getUuid()))return;if(status!=BluetoothGatt.GATT_SUCCESS){fail(g,"Powiadomienia GATT: "+status);return;}ready=true;paused=false;cancelled=false;js("window.bleProfile("+JSONObject.quote(deviceName)+","+JSONObject.quote(g.getDevice().getAddress())+")");state(deviceName+" · połączona",true);});}
        @Override public void onCharacteristicWrite(BluetoothGatt g,BluetoothGattCharacteristic c,int status){if(g!=gatt||!WRITE.equals(c.getUuid()))return;writeStatus=status;CountDownLatch l=writeLatch;if(l!=null)l.countDown();}
        @Override public void onCharacteristicChanged(BluetoothGatt g,BluetoothGattCharacteristic c){if(g==gatt&&NOTIFY.equals(c.getUuid())&&c.getValue()!=null)receive(c.getValue().clone());}
        @Override public void onCharacteristicChanged(BluetoothGatt g,BluetoothGattCharacteristic c,byte[] value){if(g==gatt&&NOTIFY.equals(c.getUuid()))receive(value.clone());}
    };
    private static int crc(byte[] data,int start,int len){int c=0;for(int j=start;j<start+len;j++){c^=data[j]&255;for(int k=0;k<8;k++)c=((c<<1)^((c&128)!=0?7:0))&255;}return c;}
    private void receive(byte[] value){
        StringBuilder h=new StringBuilder();for(byte b:value)h.append(String.format(Locale.ROOT,"%02x ",b&255));note(h.toString());
        synchronized(notificationLock){byte[] a=new byte[incoming.length+value.length];System.arraycopy(incoming,0,a,0,incoming.length);System.arraycopy(value,0,a,incoming.length,value.length);int i=0;
            while(i+1<a.length){if((a[i]&255)!=81||(a[i+1]&255)!=120){i++;continue;}if(a.length-i<6)break;int len=(a[i+4]&255)|((a[i+5]&255)<<8);if(len>4096){i++;continue;}int end=i+len+8;if(end>a.length)break;if((a[end-1]&255)==255&&crc(a,i+6,len)==(a[end-2]&255)&&(a[i+2]&255)==174&&(a[i+3]&255)==1&&len==1){int v=a[i+6]&255;if(v==16)paused=true;else if(v==0)paused=false;}i=end;}
            incoming=Arrays.copyOfRange(a,i,a.length);if(incoming.length>4104)incoming=new byte[0];
        }
    }
    private void check(BluetoothGatt source) throws Exception {if(cancelled||!ready||source!=gatt||destroyed)throw new IllegalStateException("Przerwano wysyłanie lub utracono połączenie. Bufor może jeszcze drukować.");}
    private void waitReady(BluetoothGatt source)throws Exception{long until=SystemClock.elapsedRealtime()+30000;while(paused){check(source);if(SystemClock.elapsedRealtime()>until)throw new IllegalStateException("Bufor nie wznowił pracy");Thread.sleep(50);}check(source);}
    private void chunk(BluetoothGatt source,byte[] data)throws Exception{
        check(source);BluetoothGattCharacteristic c=write;if(c==null)throw new IllegalStateException("Brak AE01");int type=(c.getProperties()&BluetoothGattCharacteristic.PROPERTY_WRITE_NO_RESPONSE)!=0?BluetoothGattCharacteristic.WRITE_TYPE_NO_RESPONSE:BluetoothGattCharacteristic.WRITE_TYPE_DEFAULT;
        CountDownLatch l=new CountDownLatch(1);writeStatus=-1;writeLatch=l;boolean ok;
        if(Build.VERSION.SDK_INT>=33)ok=source.writeCharacteristic(c,data,type)==BluetoothStatusCodes.SUCCESS;else{c.setWriteType(type);c.setValue(data);ok=source.writeCharacteristic(c);}
        if(!ok){writeLatch=null;throw new IllegalStateException("Android odrzucił zapis BLE");}
        if(!l.await(4,TimeUnit.SECONDS)){writeLatch=null;throw new IllegalStateException("Brak potwierdzenia zapisu przez Android");}writeLatch=null;check(source);if(writeStatus!=BluetoothGatt.GATT_SUCCESS)throw new IllegalStateException("Błąd zapisu GATT "+writeStatus);
    }
    private void send(String encoded,int delay){
        send(encoded,delay,"");
    }
    private void send(String encoded,int delay,String boundaries){
        if(sending){done(false,"Trwa już wysyłanie");return;}if(!ready||gatt==null){done(false,"Najpierw połącz drukarkę");return;}if(encoded.length()>4000000){done(false,"Seria jest za duża");return;}
        final BluetoothGatt source=gatt;final int ms=Math.max(15,Math.min(150,delay));cancelled=false;sending=true;
        executor.execute(()->{boolean ok=false;String msg="";try{byte[] data=Base64.decode(encoded,Base64.DEFAULT);ArrayList<Integer> positions=new ArrayList<>();for(int i=0;i<data.length;){if(data.length-i<8||(data[i]&255)!=81||(data[i+1]&255)!=120)throw new IllegalArgumentException("Błędna ramka");int n=(data[i+4]&255)|((data[i+5]&255)<<8);int end=i+n+8;if(end>data.length||(data[end-1]&255)!=255||crc(data,i+6,n)!=(data[end-2]&255))throw new IllegalArgumentException("Błąd CRC lub długości");positions.add(i);i=end;}if(positions.isEmpty())throw new IllegalArgumentException("Brak ramek");positions.add(data.length);int total=positions.size()-1;
            Set<Integer> checkpoints=new HashSet<>();if(boundaries.length()>2000)throw new IllegalArgumentException("Za dużo punktów postępu");for(String value:boundaries.split(",")){if(value.isEmpty())continue;int point=Integer.parseInt(value);if(point>0&&point<=total)checkpoints.add(point);}
            for(int i=0;i<total;i++){waitReady(source);int end=positions.get(i+1);for(int j=positions.get(i);j<end;j+=20){chunk(source,Arrays.copyOfRange(data,j,Math.min(j+20,end)));if(j+20<end)Thread.sleep(4);}if(i%8==0||i==total-1||checkpoints.contains(i+1))js("window.bleProgress("+(i+1)+","+total+")");Thread.sleep(ms);}
            js("window.bleProgress("+total+","+total+")");for(int i=0;i<50;i++){check(source);Thread.sleep(100);}ok=true;msg="Wysłano dane; sprawdź wydruk (brak potwierdzenia zakończenia przez drukarkę).";
        }catch(Exception e){msg=e.getMessage()==null?e.toString():e.getMessage();if(!cancelled&&source==gatt)fail(source,"Rozłączono po błędzie transmisji");}finally{sending=false;done(ok,msg);}});
    }
    // Only production transfers reserve sending. The single executor finishes an
    // already-started GATT write before printing; queued diagnostics yield to print.
    private void diagnostic(String encoded){
        if(sending||diagnosing||!ready||gatt==null){js("window.bleDiagDone(false,'Drukarka niedostępna lub zajęta')");return;}
        final BluetoothGatt source=gatt;cancelled=false;diagnosing=true;
        executor.execute(()->{boolean ok=false,attempted=false;String msg="";
            try{
                if(sending)throw new IllegalStateException("Diagnostyka pominięta: pierwszeństwo drukowania");
                byte[] f=Base64.decode(encoded,Base64.DEFAULT);
                if(f.length<9||f.length>10||(f[0]&255)!=81||(f[1]&255)!=120||f[3]!=0)throw new IllegalArgumentException("Invalid diagnostic frame");
                int cmd=f[2]&255,n=(f[4]&255)|((f[5]&255)<<8);
                if(f.length!=n+8||(f[f.length-1]&255)!=255||crc(f,6,n)!=(f[f.length-2]&255))throw new IllegalArgumentException("CRC/długość ramki");
                if(!((cmd==0xa3&&n==1&&f[6]==0)||((cmd==0xa1||cmd==0xa0)&&n==2)))throw new IllegalArgumentException("Unsupported diagnostic command");
                if(cmd!=0xa3)waitReady(source);
                attempted=true;chunk(source,f);ok=true;
            }catch(Exception e){msg=e.getMessage()==null?"Błąd BLE":e.getMessage();if(attempted&&!cancelled&&source==gatt)fail(source,"Rozłączono po błędzie diagnostyki");}
            finally{diagnosing=false;js("window.bleDiagDone("+ok+","+JSONObject.quote(msg)+")");}
        });
    }
    public final class Bridge {
        @JavascriptInterface public void configure(String names,boolean auto){ui.post(()->{prefixes=names;autoEnabled=auto;if(auto)manualStop=false;});}
        @JavascriptInterface public void connect(){ui.post(()->{manualStop=false;MainActivity.this.connect();});}
        @JavascriptInterface public void disconnect(){ui.post(()->{manualStop=true;connectionGeneration++;stopScan();closeGatt();state("Rozłączona",false);});}
        @JavascriptInterface public void send(String data,int delay){ui.post(()->MainActivity.this.send(data,delay));}
        @JavascriptInterface public void sendJob(String data,int delay,String boundaries){ui.post(()->MainActivity.this.send(data,delay,boundaries));}
        @JavascriptInterface public void diagnostic(String frame){ui.post(()->MainActivity.this.diagnostic(frame));}
        @JavascriptInterface public void cancel(){cancelled=true;}
        @JavascriptInterface public void checkUpdate(){ui.post(()->{if(!sending)updates.check(true);else note("Najpierw zakończ drukowanie.");});}
        @JavascriptInterface public void openBuilds(){ui.post(()->updates.openBuilds());}
    }
    @Override protected void onDestroy(){destroyed=true;ui.removeCallbacks(autoTick);connectionGeneration++;stopScan();closeGatt();executor.shutdownNow();if(updates!=null)updates.close();if(fileCallback!=null){fileCallback.onReceiveValue(null);fileCallback=null;}if(web!=null){web.removeJavascriptInterface("AndroidBLE");web.destroy();web=null;}super.onDestroy();}
}
