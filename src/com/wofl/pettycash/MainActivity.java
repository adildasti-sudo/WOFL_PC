package com.wofl.pettycash;
import android.app.*;import android.content.*;import android.net.Uri;import android.os.Bundle;import android.provider.MediaStore;import android.util.Base64;import android.webkit.*;import android.widget.Toast;
import java.io.*;
public class MainActivity extends Activity {
 static final String HOST="appassets.wofl.local";
 WebView w; ValueCallback<Uri[]> cb; Uri photo; byte[] pending; String mime;
 public void onCreate(Bundle s){super.onCreate(s);applyUpdate();getWindow().setStatusBarColor(0xFF3B2A20);
  w=new WebView(this);setContentView(w);WebSettings o=w.getSettings();o.setJavaScriptEnabled(true);o.setDomStorageEnabled(true);o.setDatabaseEnabled(true);
  w.addJavascriptInterface(this,"Android");
  w.setWebViewClient(new WebViewClient(){
   public WebResourceResponse shouldInterceptRequest(WebView v,WebResourceRequest r){Uri u=r.getUrl();if(!HOST.equals(u.getHost()))return null;return asset(u.getPath());}
   public boolean shouldOverrideUrlLoading(WebView v,WebResourceRequest r){if(HOST.equals(r.getUrl().getHost()))return false;try{startActivity(new Intent(Intent.ACTION_VIEW,r.getUrl()));}catch(Exception e){}return true;}});
  w.setWebChromeClient(new WebChromeClient(){
   public boolean onShowFileChooser(WebView v,ValueCallback<Uri[]> c,FileChooserParams p){
    if(cb!=null)cb.onReceiveValue(null);cb=c;photo=null;
    boolean img=false;for(String t:p.getAcceptTypes())if(t.contains("image"))img=true;
    Intent g=new Intent(Intent.ACTION_GET_CONTENT).addCategory(Intent.CATEGORY_OPENABLE).setType("*/*");
    if(img){g.putExtra(Intent.EXTRA_MIME_TYPES,new String[]{"image/*","application/pdf"});g.putExtra(Intent.EXTRA_ALLOW_MULTIPLE,true);}
    Intent ch=Intent.createChooser(g,"Attach");
    if(img){ContentValues cv=new ContentValues();cv.put("_display_name","receipt-"+System.currentTimeMillis()+".jpg");cv.put("mime_type","image/jpeg");
     photo=getContentResolver().insert(MediaStore.Images.Media.EXTERNAL_CONTENT_URI,cv);
     ch.putExtra(Intent.EXTRA_INITIAL_INTENTS,new Intent[]{new Intent(MediaStore.ACTION_IMAGE_CAPTURE).putExtra(MediaStore.EXTRA_OUTPUT,photo).addFlags(Intent.FLAG_GRANT_WRITE_URI_PERMISSION)});}
    try{startActivityForResult(ch,1);}catch(Exception e){cb=null;return false;}return true;}});
  w.loadUrl("https://"+HOST+"/index.html");}
 WebResourceResponse asset(String path){try{String f=path.substring(1);if(f.length()==0)f="index.html";File o=ota==null||f.contains("..")?null:new File(ota,f);InputStream in=o!=null&&o.isFile()?new FileInputStream(o):getAssets().open("www/"+f);
   String t=f.endsWith(".html")?"text/html":f.endsWith("js")?"text/javascript":f.endsWith(".css")?"text/css":f.endsWith(".json")?"application/json":f.endsWith(".png")?"image/png":f.endsWith(".svg")?"image/svg+xml":"application/octet-stream";
   if(f.endsWith(".html")){ByteArrayOutputStream b=new ByteArrayOutputStream();byte[] x=new byte[8192];int n;while((n=in.read(x))>0)b.write(x,0,n);
    in=new ByteArrayInputStream(b.toString("UTF-8").replaceFirst("<head>","<head><script src=\"/__bridge.js\"></script>").getBytes("UTF-8"));}
   return new WebResourceResponse(t,"UTF-8",in);}catch(IOException e){return new WebResourceResponse("text/plain","UTF-8",404,"Not found",null,new ByteArrayInputStream(new byte[0]));}}
 @JavascriptInterface public void save(final String name,final String type,final String data){runOnUiThread(new Runnable(){public void run(){
   pending=Base64.decode(data,Base64.DEFAULT);mime=type.length()==0?"application/octet-stream":type.split(";")[0];
   startActivityForResult(new Intent(Intent.ACTION_CREATE_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE).setType(mime).putExtra(Intent.EXTRA_TITLE,name),2);}});}
 protected void onActivityResult(int q,int res,Intent d){
  if(q==1&&cb!=null){Uri[] out=null;if(res==RESULT_OK){
     if(d!=null&&d.getClipData()!=null){out=new Uri[d.getClipData().getItemCount()];for(int i=0;i<out.length;i++)out[i]=d.getClipData().getItemAt(i).getUri();}
     else if(d!=null&&d.getData()!=null)out=new Uri[]{d.getData()};else if(photo!=null)out=new Uri[]{photo};}
   if(photo!=null&&(out==null||!photo.equals(out[0])))getContentResolver().delete(photo,null,null);
   cb.onReceiveValue(out);cb=null;}
  if(q==2&&res==RESULT_OK&&d!=null&&pending!=null){final Uri u=d.getData();try{OutputStream os=getContentResolver().openOutputStream(u);os.write(pending);os.close();
     new AlertDialog.Builder(this).setMessage("File saved.").setNegativeButton("Done",null).setPositiveButton("Share",new DialogInterface.OnClickListener(){public void onClick(DialogInterface a,int b){
      Intent s=new Intent(Intent.ACTION_SEND).setType(mime).putExtra(Intent.EXTRA_STREAM,u).addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);s.setClipData(ClipData.newRawUri("",u));startActivity(Intent.createChooser(s,"Share"));}}).show();
    }catch(Exception e){Toast.makeText(this,"Save failed",Toast.LENGTH_LONG).show();}pending=null;}}
 File ota;int current;long checked;
 void applyUpdate(){File cur=new File(getFilesDir(),"ota"),next=new File(getFilesDir(),"ota_next");
  if(next.isDirectory()){OtaBundle.delete(cur);next.renameTo(cur);}
  int built=0;try{built=Integer.parseInt(new String(read(getAssets().open("www/ota-version.txt")),"UTF-8").trim());}catch(Exception e){}
  if(OtaBundle.version(cur)<=built)OtaBundle.delete(cur);ota=cur.isDirectory()?cur:null;current=Math.max(built,OtaBundle.version(cur));}
 static byte[] read(InputStream in)throws IOException{ByteArrayOutputStream b=new ByteArrayOutputStream();byte[] x=new byte[8192];int n;while((n=in.read(x))>0)b.write(x,0,n);in.close();return b.toByteArray();}
 static byte[] get(String u)throws IOException{java.net.HttpURLConnection c=(java.net.HttpURLConnection)new java.net.URL(u).openConnection();c.setConnectTimeout(15000);c.setReadTimeout(60000);c.setUseCaches(false);return read(c.getInputStream());}
 protected void onResume(){super.onResume();if(System.currentTimeMillis()-checked<3600000)return;checked=System.currentTimeMillis();
  new Thread(new Runnable(){public void run(){try{
   java.util.regex.Matcher m=java.util.regex.Pattern.compile("url:\\s*['\"](https://[^'\"]+?)/?['\"]").matcher(new String(read(getAssets().open("www/config.js")),"UTF-8"));if(!m.find())return;
   String base=m.group(1)+"/storage/v1/object/public/app-updates/";
   int latest=Integer.parseInt(new String(get(base+"version.txt?t="+System.currentTimeMillis()),"UTF-8").trim());
   File next=new File(getFilesDir(),"ota_next"),tmp=new File(getFilesDir(),"ota_tmp");
   if(latest<=current||latest<=OtaBundle.version(next))return;
   byte[] cert=getPackageManager().getPackageInfo(getPackageName(),android.content.pm.PackageManager.GET_SIGNATURES).signatures[0].toByteArray();
   OtaBundle.unpack(get(base+"update.bin?v="+latest),cert,tmp);
   if(OtaBundle.version(tmp)<=current)return;OtaBundle.delete(next);if(!tmp.renameTo(next))return;
   runOnUiThread(new Runnable(){public void run(){if(isFinishing())return;new AlertDialog.Builder(MainActivity.this).setMessage("An update is ready. Restart now? Unsaved typing will be lost.").setNegativeButton("Later",null)
    .setPositiveButton("Restart",new DialogInterface.OnClickListener(){public void onClick(DialogInterface d,int i){recreate();}}).show();}});
  }catch(Exception e){android.util.Log.w("OTA",e);}}}).start();}
 public void onBackPressed(){if(w.canGoBack())w.goBack();else super.onBackPressed();}
}
