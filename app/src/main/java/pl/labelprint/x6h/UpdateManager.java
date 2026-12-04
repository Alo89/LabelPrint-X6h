package pl.labelprint.x6h;

import android.app.Activity;
import android.app.AlertDialog;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageInfo;
import android.content.pm.PackageManager;
import android.content.pm.Signature;
import android.net.Uri;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;
import android.provider.Settings;
import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyProperties;
import android.text.InputType;
import android.util.Base64;
import android.widget.EditText;
import org.json.JSONArray;
import org.json.JSONObject;
import java.io.*;
import java.net.*;
import java.nio.charset.StandardCharsets;
import java.security.*;
import java.util.*;
import java.util.concurrent.*;
import java.util.regex.*;
import java.util.zip.*;
import javax.crypto.*;
import javax.crypto.spec.GCMParameterSpec;
import javax.net.ssl.HttpsURLConnection;

final class UpdateManager {
    interface Status { void set(String message); }
    private static final String API="https://api.github.com/repos/Alo89/LabelPrint-X6h/actions/artifacts";
    private static final String BUILDS="https://github.com/Alo89/LabelPrint-X6h/actions";
    private static final String KEY="labelprint.github.token";
    private static final Pattern NAME=Pattern.compile("^LabelPrint-X6h-v([0-9]+[.][0-9]+[.][0-9]+)-vc([0-9]+)-signed$");
    private static final long MAX_BYTES=25*1024*1024L;
    private final Activity activity;
    private final Status status;
    private final Handler ui=new Handler(Looper.getMainLooper());
    private final ExecutorService worker=Executors.newSingleThreadExecutor();
    private final SharedPreferences prefs;
    private boolean checking,closed,pendingPermission;
    private long checkedAt;

    UpdateManager(Activity activity,Status status){
        this.activity=activity;this.status=status;this.prefs=activity.getSharedPreferences("updates",0);
    }
    private void post(Runnable r){ui.post(()->{if(!closed&&!activity.isFinishing())r.run();});}
    private void set(String s){post(()->status.set(s));}
    private SecretKey key()throws Exception{
        KeyStore ks=KeyStore.getInstance("AndroidKeyStore");ks.load(null);
        java.security.Key existing=ks.getKey(KEY,null);
        if(existing instanceof SecretKey)return (SecretKey)existing;
        KeyGenerator g=KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES,"AndroidKeyStore");
        g.init(new KeyGenParameterSpec.Builder(KEY,KeyProperties.PURPOSE_ENCRYPT|KeyProperties.PURPOSE_DECRYPT).setBlockModes(KeyProperties.BLOCK_MODE_GCM).setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE).build());
        return g.generateKey();
    }
    private String token(){
        try{
            String ct=prefs.getString("token",null),iv=prefs.getString("iv",null);
            if(ct==null||iv==null)return "";
            Cipher c=Cipher.getInstance("AES/GCM/NoPadding");c.init(Cipher.DECRYPT_MODE,key(),new GCMParameterSpec(128,Base64.decode(iv,Base64.DEFAULT)));
            return new String(c.doFinal(Base64.decode(ct,Base64.DEFAULT)),StandardCharsets.UTF_8);
        }catch(Exception e){return "";}
    }
    private void save(String value)throws Exception{
        Cipher c=Cipher.getInstance("AES/GCM/NoPadding");c.init(Cipher.ENCRYPT_MODE,key());
        String ct=Base64.encodeToString(c.doFinal(value.getBytes(StandardCharsets.UTF_8)),Base64.NO_WRAP);
        prefs.edit().putString("token",ct).putString("iv",Base64.encodeToString(c.getIV(),Base64.NO_WRAP)).apply();
    }
    void settings(){
        EditText input=new EditText(activity);input.setSingleLine(true);input.setInputType(InputType.TYPE_CLASS_TEXT|InputType.TYPE_TEXT_VARIATION_PASSWORD);
        input.setHint("github_pat_…");
        String current=token().isEmpty()?"Brak zapisanego tokenu.":"Token jest zapisany.";
        new AlertDialog.Builder(activity).setTitle("Prywatny GitHub – aktualizacje")
            .setMessage(current+"\nUtwórz fine-grained personal access token tylko do repozytorium LabelPrint-X6h z uprawnieniem Actions: Read-only. Token będzie zaszyfrowany przez Android Keystore. Nie podawaj hasła GitHub. Bez tokenu możesz pobierać aktualizacje przez przeglądarkę.")
            .setView(input).setPositiveButton("Zapisz",(d,w)->{
                String t=input.getText().toString().trim();input.setText("");
                if(!t.startsWith("github_pat_")){set("Wymagany token fine-grained GitHub (github_pat_…).");return;}
                try{save(t);checkedAt=0;set("Token zapisany lokalnie.");check(true);}catch(Exception e){set("Nie udało się zaszyfrować tokenu.");}
            }).setNeutralButton("Usuń token",(d,w)->{prefs.edit().remove("token").remove("iv").apply();set("Usunięto dostęp do GitHuba.");}).setNegativeButton("Anuluj",null).show();
    }
    void openBuilds(){
        try{activity.startActivity(new Intent(Intent.ACTION_VIEW,Uri.parse(BUILDS)));}
        catch(Exception e){set("Otwórz github.com/Alo89/LabelPrint-X6h/actions w przeglądarce.");}
    }
    private static long code(PackageInfo p){return Build.VERSION.SDK_INT>=28?p.getLongVersionCode():p.versionCode;}
    private long installedCode()throws Exception{return code(activity.getPackageManager().getPackageInfo(activity.getPackageName(),0));}
    private static HttpsURLConnection connect(String address,String token)throws IOException{
        URL url=new URL(address);if(!"https".equals(url.getProtocol()))throw new IOException("Wymagane HTTPS");
        HttpsURLConnection c=(HttpsURLConnection)url.openConnection();c.setInstanceFollowRedirects(false);c.setConnectTimeout(15000);c.setReadTimeout(30000);
        c.setRequestProperty("User-Agent","LabelPrint-X6h-Android");c.setRequestProperty("Accept","application/vnd.github+json");
        if(token!=null&&!token.isEmpty()){
            if(!"api.github.com".equalsIgnoreCase(url.getHost()))throw new IOException("Invalid token destination");
            c.setRequestProperty("Authorization","Bearer "+token);c.setRequestProperty("X-GitHub-Api-Version","2022-11-28");
        }
        return c;
    }
    private static void requireOK(int status)throws IOException{
        if(status==401||status==403||status==404)throw new IOException("GitHub odmówił dostępu. Sprawdź ważność tokenu i uprawnienie Actions: Read-only.");
        if(status!=200)throw new IOException("GitHub HTTP "+status);
    }
    private static byte[] read(InputStream in,long max)throws IOException{
        try(InputStream input=in;ByteArrayOutputStream out=new ByteArrayOutputStream()){byte[] b=new byte[8192];long n=0;int len;while((len=input.read(b))!=-1){n+=len;if(n>max)throw new IOException("Plik jest za duży.");out.write(b,0,len);}return out.toByteArray();}
    }
    private static JSONObject api(String url,String token)throws Exception{
        HttpsURLConnection c=connect(url,token);
        try{requireOK(c.getResponseCode());return new JSONObject(new String(read(c.getInputStream(),4*1024*1024),StandardCharsets.UTF_8));}finally{c.disconnect();}
    }
    private static class Candidate{
        final long id,version;final String name,digest;
        Candidate(long id,long version,String name,String digest){this.id=id;this.version=version;this.name=name;this.digest=digest;}
    }
    private Candidate latest(String token,long current)throws Exception{
        Candidate best=null;
        for(int page=1;page<=10;page++){
            JSONArray arr=api(API+"?per_page=100&page="+page,token).getJSONArray("artifacts");
            for(int i=0;i<arr.length();i++){
                JSONObject a=arr.getJSONObject(i);if(a.optBoolean("expired"))continue;
                JSONObject run=a.optJSONObject("workflow_run");if(run==null||!"main".equals(run.optString("head_branch")))continue;
                Matcher m=NAME.matcher(a.optString("name"));if(!m.matches())continue;
                long v=Long.parseLong(m.group(2));if(v<=current||best!=null&&v<=best.version)continue;
                if(a.optLong("size_in_bytes")>MAX_BYTES)continue;
                best=new Candidate(a.getLong("id"),v,m.group(1),a.optString("digest",""));
            }
            if(arr.length()<100)break;
        }
        return best;
    }
    void check(boolean manual){
        if(closed||checking)return;
        String t=token();
        if(t.isEmpty()){if(manual){set("Brak tokenu GitHub. Ustaw dostęp albo otwórz kompilacje.");settings();}return;}
        long now=System.currentTimeMillis();if(!manual&&now-checkedAt<6*60*60*1000L)return;checkedAt=now;checking=true;set("Sprawdzam GitHub…");
        worker.execute(()->{
            try{
                Candidate c=latest(t,installedCode());
                post(()->{
                    checking=false;
                    if(c==null){status.set("Brak nowszej podpisanej wersji.");return;}
                    status.set("Dostępna wersja "+c.name);
                    new AlertDialog.Builder(activity).setTitle("Nowa wersja LabelPrint "+c.name)
                        .setMessage("Pobrać i zainstalować aktualizację? Android poprosi o potwierdzenie. Projekt i szablony pozostaną, jeżeli podpis aplikacji jest zgodny.")
                        .setPositiveButton("Pobierz",(d,w)->download(c,t)).setNegativeButton("Później",null).show();
                });
            }catch(Exception e){post(()->{checking=false;status.set(e instanceof IOException?e.getMessage():"Nie udało się sprawdzić aktualizacji.");});}
        });
    }
    private static byte[] artifact(Candidate c,String token)throws Exception{
        String address=API+"/"+c.id+"/zip";HttpsURLConnection con=connect(address,token);
        try{
            int sc=con.getResponseCode();
            if(sc==200)return read(con.getInputStream(),MAX_BYTES);
            if(sc!=301&&sc!=302&&sc!=303&&sc!=307&&sc!=308){requireOK(sc);throw new IOException("Brak archiwum");}
            String location=con.getHeaderField("Location");if(location==null)throw new IOException("Brak adresu pliku.");
            URL url=new URL(new URL(address),location);
            con.disconnect();con=connect(url.toExternalForm(),null);requireOK(con.getResponseCode());return read(con.getInputStream(),MAX_BYTES);
        }finally{con.disconnect();}
    }
    private static String hex(byte[] b){StringBuilder s=new StringBuilder();for(byte v:b)s.append(String.format(Locale.ROOT,"%02x",v&255));return s.toString();}
    private File unpack(byte[] archive,Candidate c)throws Exception{
        if(c.digest.startsWith("sha256:")&&!c.digest.substring(7).equalsIgnoreCase(hex(MessageDigest.getInstance("SHA-256").digest(archive))))throw new IOException("Błędna suma kontrolna archiwum.");
        File out=new File(activity.getCacheDir(),"update.tmp");boolean found=false;
        try(ZipInputStream zip=new ZipInputStream(new ByteArrayInputStream(archive))){
            ZipEntry e;while((e=zip.getNextEntry())!=null){
                if(e.isDirectory())continue;
                if(!e.getName().equals("LabelPrint-X6h-"+c.name+".apk"))continue;
                if(found)throw new IOException("Więcej niż jeden plik APK.");
                found=true;byte[] b=new byte[8192];long n=0;int k;
                try(OutputStream f=new FileOutputStream(out)){while((k=zip.read(b))!=-1){n+=k;if(n>MAX_BYTES)throw new IOException("APK jest za duże.");f.write(b,0,k);}}
            }
        }catch(Exception e){out.delete();throw e;}
        if(!found){out.delete();throw new IOException("Brak oczekiwanego APK w archiwum.");}
        return out;
    }
    private static Signature[] signers(PackageInfo p){
        if(Build.VERSION.SDK_INT>=28)return p.signingInfo==null?null:p.signingInfo.getApkContentsSigners();
        return p.signatures;
    }
    private void verify(File f,Candidate c)throws Exception{
        PackageManager pm=activity.getPackageManager();int flags=Build.VERSION.SDK_INT>=28?PackageManager.GET_SIGNING_CERTIFICATES:PackageManager.GET_SIGNATURES;
        PackageInfo apk=pm.getPackageArchiveInfo(f.getAbsolutePath(),flags),installed=pm.getPackageInfo(activity.getPackageName(),flags);
        if(apk==null||!activity.getPackageName().equals(apk.packageName)||code(apk)!=c.version||code(apk)<=code(installed)||!c.name.equals(apk.versionName))throw new IOException("APK ma niewłaściwy pakiet lub numer wersji.");
        Signature[] a=signers(apk),b=signers(installed);
        if(a==null||b==null||a.length==0||!new HashSet<>(Arrays.asList(a)).equals(new HashSet<>(Arrays.asList(b))))throw new IOException("Podpis aktualizacji nie odpowiada zainstalowanej aplikacji. Wymagana jednorazowa instalacja wersji podpisanej stałym kluczem.");
    }
    private void download(Candidate c,String t){
        if(checking||closed)return;checking=true;set("Pobieram podpisane APK…");
        worker.execute(()->{
            File tmp=null;
            try{
                tmp=unpack(artifact(c,t),c);verify(tmp,c);
                File out=new File(activity.getCacheDir(),"update.apk");
                if(out.exists()&&!out.delete())throw new IOException("Nie można zastąpić poprzedniego pliku.");
                if(!tmp.renameTo(out))throw new IOException("Nie można zapisać APK.");
                post(()->{checking=false;status.set("APK pobrane i podpis sprawdzony.");install();});
            }catch(Exception e){if(tmp!=null)tmp.delete();post(()->{checking=false;status.set(e instanceof IOException?e.getMessage():"Nie udało się pobrać lub zweryfikować APK.");});}
        });
    }
    private void install(){
        try{
            if(Build.VERSION.SDK_INT>=26&&!activity.getPackageManager().canRequestPackageInstalls()){
                pendingPermission=true;activity.startActivityForResult(new Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,Uri.parse("package:"+activity.getPackageName())),43);
                set("Zezwól na instalowanie aplikacji z tego źródła.");return;
            }
            pendingPermission=false;
            Uri uri=Uri.parse("content://pl.labelprint.x6h.updates/update.apk");
            Intent i=new Intent(Intent.ACTION_VIEW).setDataAndType(uri,"application/vnd.android.package-archive").addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
            activity.startActivity(i);
        }catch(Exception e){set("Nie udało się uruchomić instalatora Androida.");}
    }
    void installAfterPermission(){if(!pendingPermission)return;pendingPermission=false;if(Build.VERSION.SDK_INT>=26&&!activity.getPackageManager().canRequestPackageInstalls()){set("Nie udzielono zgody na instalację.");return;}install();}
    void close(){closed=true;worker.shutdownNow();}
}
