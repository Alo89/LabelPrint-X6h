// Compile the actual MainActivity send/diagnostic methods against a controlled
// GATT transport. Latches exercise both executor orderings without Bluetooth.
const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),cp=require('node:child_process');
const source=fs.readFileSync('app/src/main/java/pl/labelprint/x6h/MainActivity.java','utf8');
const start=source.indexOf('    private void send(String encoded,int delay){');
const end=source.indexOf('    public final class Bridge {',start);
if(start<0||end<0)throw Error('Native transfer methods not found');
const methods=source.slice(start,end);
const harness=`import java.util.*;
import java.util.concurrent.*;
import java.util.concurrent.atomic.*;
public class NativeTransferTest {
  static class BluetoothGatt {}
  static class Base64 {static final int DEFAULT=0;static byte[] decode(String s,int flags){return java.util.Base64.getDecoder().decode(s);}}
  static class JSONObject {static String quote(String s){return "\\\""+s+"\\\"";}}
  // Production completion sleeps do not affect the serialization being tested.
  static class Thread {static void sleep(long ms){} }
  volatile boolean ready=true,paused,cancelled,sending,diagnosing,destroyed;
  volatile BluetoothGatt gatt=new BluetoothGatt();
  final ExecutorService executor=Executors.newSingleThreadExecutor();
  final List<String> events=Collections.synchronizedList(new ArrayList<>());
  final List<Integer> commands=Collections.synchronizedList(new ArrayList<>());
  final AtomicInteger active=new AtomicInteger();
  final CountDownLatch diagnosticEntered=new CountDownLatch(1),releaseDiagnostic=new CountDownLatch(1);
  final CountDownLatch printEntered=new CountDownLatch(1),releasePrint=new CountDownLatch(1),completed=new CountDownLatch(1);
  volatile boolean blockDiagnostic,success;
  static int crc(byte[] data,int start,int len){int c=0;for(int j=start;j<start+len;j++){c^=data[j]&255;for(int k=0;k<8;k++)c=((c<<1)^((c&128)!=0?7:0))&255;}return c;}
  void js(String s){events.add(s);}
  void done(boolean ok,String msg){success=ok;events.add("done:"+ok+":"+msg);completed.countDown();}
  void fail(BluetoothGatt source,String msg){ready=false;events.add("fail:"+msg);}
  void check(BluetoothGatt source){if(cancelled||!ready||source!=gatt||destroyed)throw new IllegalStateException("Disconnected");}
  void waitReady(BluetoothGatt source){check(source);}
  void chunk(BluetoothGatt source,byte[] data)throws Exception{
    check(source);if(active.incrementAndGet()!=1)throw new AssertionError("Overlapping GATT writes");
    try {int cmd=data[2]&255;commands.add(cmd);
      if(cmd==0xa3&&blockDiagnostic){diagnosticEntered.countDown();await(releaseDiagnostic);}
      if(cmd==0xa2){printEntered.countDown();await(releasePrint);}
    } finally {active.decrementAndGet();}
  }
${methods}
  static void await(CountDownLatch latch)throws Exception{if(!latch.await(5,TimeUnit.SECONDS))throw new AssertionError("Timed out waiting for test transport");}
  static void require(boolean value,String msg){if(!value)throw new AssertionError(msg);}
  static String frame(int cmd){return java.util.Base64.getEncoder().encodeToString(new byte[]{81,120,(byte)cmd,0,1,0,0,0,(byte)255});}
  static void inFlightDiagnostic()throws Exception{
    NativeTransferTest t=new NativeTransferTest();try{
      t.blockDiagnostic=true;t.diagnostic(frame(0xa3));await(t.diagnosticEntered);
      require(t.diagnosing&&!t.sending,"Diagnostic must not reserve printing");
      t.send(frame(0xa2),15);require(t.sending,"Print must be accepted during diagnostic");
      t.releaseDiagnostic.countDown();await(t.printEntered);
      require(t.sending&&!t.diagnosing,"Diagnostic completion cleared print reservation");
      t.diagnostic(frame(0xa3));require(t.commands.equals(List.of(0xa3,0xa2)),"Diagnostic ran during print");
      t.releasePrint.countDown();await(t.completed);
      require(t.success&&!t.sending,"Print did not finish");
    }finally{t.releaseDiagnostic.countDown();t.releasePrint.countDown();t.executor.shutdownNow();}
  }
  static void queuedDiagnostic()throws Exception{
    NativeTransferTest t=new NativeTransferTest();CountDownLatch entered=new CountDownLatch(1),release=new CountDownLatch(1);
    try{
      t.executor.execute(()->{entered.countDown();try{await(release);}catch(Exception e){throw new RuntimeException(e);}});await(entered);
      t.diagnostic(frame(0xa3));t.send(frame(0xa2),15);release.countDown();await(t.printEntered);
      require(t.commands.equals(List.of(0xa2)),"Queued diagnostic did not yield to printing");
      require(t.ready&&t.events.stream().noneMatch(s->s.startsWith("fail:")),"Skipped diagnostic disconnected printer");
      require(t.sending&&!t.diagnosing,"Skipped diagnostic changed print reservation");
      t.releasePrint.countDown();await(t.completed);require(t.success,"Queued print failed");
    }finally{release.countDown();t.releasePrint.countDown();t.executor.shutdownNow();}
  }
  static void boundaryCheckpoints()throws Exception{
    NativeTransferTest t=new NativeTransferTest();try{
      byte[] single=java.util.Base64.getDecoder().decode(frame(0xa2)),data=new byte[single.length*3];for(int i=0;i<3;i++)System.arraycopy(single,0,data,i*single.length,single.length);
      t.releasePrint.countDown();t.send(java.util.Base64.getEncoder().encodeToString(data),15,"2");await(t.completed);
      require(t.success&&t.events.contains("window.bleProgress(2,3)"),"Missing completed-copy checkpoint");
    }finally{t.releasePrint.countDown();t.executor.shutdownNow();}
  }
  public static void main(String[] args)throws Exception{inFlightDiagnostic();queuedDiagnostic();boundaryCheckpoints();System.out.println("PASS: native print reservation, in-flight GATT serialization, diagnostic yielding and completed-copy checkpoints");}
}`;
const temp=fs.mkdtempSync(path.join(os.tmpdir(),'labelprint-native-'));
try{
  const file=path.join(temp,'NativeTransferTest.java');fs.writeFileSync(file,harness);
  cp.execFileSync('javac',['-encoding','UTF-8','-d',temp,file],{stdio:'inherit'});
  cp.execFileSync('java',['-cp',temp,'NativeTransferTest'],{stdio:'inherit'});
}finally{fs.rmSync(temp,{recursive:true,force:true});}
