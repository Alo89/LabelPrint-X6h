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
import org.json.JSONArray;
import org.json.JSONObject;
import java.io.*;
import java.net.*;
import java.nio.charset.StandardCharsets;
import java.security.*;
import java.util.*;
import java.util.concurrent.*;
import java.util.regex.*;
import javax.net.ssl.HttpsURLConnection;

final class UpdateManager {
    interface Status { void set(String message); }
    private static final String API="https://api.github.com/repos/Alo89/LabelPrint-X6h/releases/latest";
    private static final String RELEASES="https://github.com/Alo89/LabelPrint-X6h/releases";
    private static final Pattern TAG=Pattern.compile("^v([0-9]+[.][0-9]+[.][0-9]+)$");
    private static final long MAX_BYTES=25*1024*1024L;
    private static final long CHECK_INTERVAL=6*60*60*1000L;
    private final Activity activity;
    private final Status status;
    private final Handler ui=new Handler(Looper.getMainLooper());
    private final ExecutorService worker=Executors.newSingleThreadExecutor();
    private final SharedPreferences prefs;
    private boolean checking,closed,pendingPermission;

    UpdateManager(Activity activity,Status status){
        this.activity=activity;this.status=status;this.prefs=activity.getSharedPreferences("updates",0);
        // Migration: public releases no longer require a personal token.
        prefs.edit().remove("token").remove("iv").apply();
    }
    private void post(Runnable r){ui.post(()->{if(!closed&&!activity.isFinishing())r.run();});}
    private void set(String s){post(()->status.set(s));}
    void openBuilds(){
        try{activity.startActivity(new Intent(Intent.ACTION_VIEW,Uri.parse(RELEASES)));}
        catch(Exception e){set("Otwórz github.com/Alo89/LabelPrint-X6h/releases w przeglądarce.");}
    }
    private static long code(PackageInfo p){return Build.VERSION.SDK_INT>=28?p.getLongVersionCode():p.versionCode;}
    private PackageInfo installed()throws Exception{return activity.getPackageManager().getPackageInfo(activity.getPackageName(),0);}
    private static int compareVersions(String a,String b){
        String[] x=a.split("[.]"),y=b.split("[.]");
        if(x.length!=3||y.length!=3)throw new IllegalArgumentException("Invalid version");
        for(int i=0;i<3;i++){int cmp=Integer.compare(Integer.parseInt(x[i]),Integer.parseInt(y[i]));if(cmp!=0)return cmp;}
        return 0;
    }
    private static HttpsURLConnection connect(URL url,boolean json)throws IOException{
        if(!"https".equals(url.getProtocol())||url.getUserInfo()!=null)throw new IOException("Nieprawidłowy adres HTTPS.");
        String host=url.getHost().toLowerCase(Locale.ROOT);
        if(!host.equals("github.com")&&!host.equals("api.github.com")&&!host.endsWith(".githubusercontent.com"))throw new IOException("Niedozwolony host aktualizacji.");
        HttpsURLConnection c=(HttpsURLConnection)url.openConnection();c.setInstanceFollowRedirects(false);c.setConnectTimeout(15000);c.setReadTimeout(30000);
        c.setRequestProperty("User-Agent","LabelPrint-X6h-Android");
        c.setRequestProperty("Accept",json?"application/vnd.github+json":"application/octet-stream");
        if(json)c.setRequestProperty("X-GitHub-Api-Version","2022-11-28");
        return c;
    }
    private static void requireOK(int status)throws IOException{
        if(status==403||status==429)throw new IOException("Limit zapytań GitHub. Spróbuj później.");
        if(status!=200)throw new IOException("GitHub HTTP "+status);
    }
    private static byte[] read(InputStream in,long max)throws IOException{
        try(InputStream input=in;ByteArrayOutputStream out=new ByteArrayOutputStream()){
            byte[] b=new byte[8192];long n=0;int len;
            while((len=input.read(b))!=-1){n+=len;if(n>max)throw new IOException("Plik jest za duży.");out.write(b,0,len);}
            return out.toByteArray();
        }
    }
    private static final class Candidate{
        final String version,url,digest;final long size;
        Candidate(String version,String url,String digest,long size){this.version=version;this.url=url;this.digest=digest;this.size=size;}
    }
    private Candidate latest(String current)throws Exception{
        HttpsURLConnection c=connect(new URL(API),true);
        JSONObject release;
        try{
            int sc=c.getResponseCode();if(sc==404)return null;requireOK(sc);
            release=new JSONObject(new String(read(c.getInputStream(),2*1024*1024),StandardCharsets.UTF_8));
        }finally{c.disconnect();}
        if(release.optBoolean("draft")||release.optBoolean("prerelease"))return null;
        Matcher m=TAG.matcher(release.optString("tag_name"));if(!m.matches())throw new IOException("Nieprawidłowy numer wydania.");
        String version=m.group(1);if(compareVersions(version,current)<=0)return null;
        String filename="LabelPrint-X6h-"+version+".apk";
        String expected=RELEASES+"/download/v"+version+"/"+filename;
        JSONArray assets=release.getJSONArray("assets");
        for(int i=0;i<assets.length();i++){
            JSONObject a=assets.getJSONObject(i);
            if(!filename.equals(a.optString("name"))||!"uploaded".equals(a.optString("state")))continue;
            String url=a.optString("browser_download_url"),digest=a.optString("digest","");
            long size=a.optLong("size",0);
            if(!url.equals(expected)||size<=0||size>MAX_BYTES)throw new IOException("Nieprawidłowy plik aktualizacji.");
            return new Candidate(version,url,digest,size);
        }
        throw new IOException("Nowe wydanie nie zawiera gotowego APK.");
    }
    void check(boolean manual){
        if(closed||checking)return;
        long now=System.currentTimeMillis(),last=prefs.getLong("last_release_check",0);
        if(!manual&&now>=last&&now-last<CHECK_INTERVAL)return;
        checking=true;set("Sprawdzam GitHub Releases…");
        worker.execute(()->{
            try{
                Candidate c=latest(installed().versionName);
                post(()->{
                    checking=false;prefs.edit().putLong("last_release_check",System.currentTimeMillis()).apply();
                    if(c==null){status.set("Brak nowszego wydania.");return;}
                    status.set("Dostępna wersja "+c.version);
                    new AlertDialog.Builder(activity).setTitle("Nowa wersja LabelPrint "+c.version)
                        .setMessage("Pobrać i zainstalować aktualizację? Android poprosi o potwierdzenie. Przy zgodnym podpisie projekty i szablony pozostaną.")
                        .setPositiveButton("Pobierz",(d,w)->download(c)).setNegativeButton("Później",null).show();
                });
            }catch(Exception e){post(()->{checking=false;status.set(e instanceof IOException?e.getMessage():"Nie udało się sprawdzić aktualizacji.");});}
        });
    }
    private static byte[] downloadBytes(Candidate candidate)throws Exception{
        URL url=new URL(candidate.url);
        for(int i=0;i<6;i++){
            HttpsURLConnection con=connect(url,false);
            try{
                int sc=con.getResponseCode();
                if(sc==200)return read(con.getInputStream(),MAX_BYTES);
                if(sc!=301&&sc!=302&&sc!=303&&sc!=307&&sc!=308){requireOK(sc);throw new IOException("Brak APK.");}
                String location=con.getHeaderField("Location");if(location==null)throw new IOException("Brak adresu pliku.");
                url=new URL(url,location);
            }finally{con.disconnect();}
        }
        throw new IOException("Zbyt wiele przekierowań.");
    }
    private static String hex(byte[] b){StringBuilder s=new StringBuilder();for(byte v:b)s.append(String.format(Locale.ROOT,"%02x",v&255));return s.toString();}
    private File saveApk(byte[] bytes,Candidate c)throws Exception{
        if(bytes.length!=c.size)throw new IOException("Nieprawidłowy rozmiar APK.");
        if(c.digest.startsWith("sha256:")&&!c.digest.substring(7).equalsIgnoreCase(hex(MessageDigest.getInstance("SHA-256").digest(bytes))))throw new IOException("Błędna suma kontrolna APK.");
        File out=new File(activity.getCacheDir(),"update.tmp");
        try(OutputStream f=new FileOutputStream(out)){f.write(bytes);}catch(Exception e){out.delete();throw e;}
        return out;
    }
    private static Signature[] signers(PackageInfo p){
        if(Build.VERSION.SDK_INT>=28)return p.signingInfo==null?null:p.signingInfo.getApkContentsSigners();
        return p.signatures;
    }
    private void verify(File f,Candidate c)throws Exception{
        PackageManager pm=activity.getPackageManager();int flags=Build.VERSION.SDK_INT>=28?PackageManager.GET_SIGNING_CERTIFICATES:PackageManager.GET_SIGNATURES;
        PackageInfo apk=pm.getPackageArchiveInfo(f.getAbsolutePath(),flags),installed=pm.getPackageInfo(activity.getPackageName(),flags);
        if(apk==null||!activity.getPackageName().equals(apk.packageName)||code(apk)<=code(installed)||!c.version.equals(apk.versionName))throw new IOException("APK ma niewłaściwy pakiet lub numer wersji.");
        Signature[] a=signers(apk),b=signers(installed);
        if(a==null||b==null||a.length==0||!new HashSet<>(Arrays.asList(a)).equals(new HashSet<>(Arrays.asList(b))))throw new IOException("Podpis aktualizacji nie odpowiada zainstalowanej aplikacji. Wymagana jednorazowa instalacja wersji podpisanej stałym kluczem.");
    }
    private void download(Candidate c){
        if(checking||closed)return;checking=true;set("Pobieram podpisane APK…");
        worker.execute(()->{
            File tmp=null;
            try{
                tmp=saveApk(downloadBytes(c),c);verify(tmp,c);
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
