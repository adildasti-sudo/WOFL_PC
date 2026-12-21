package com.wofl.pettycash;
import java.io.*;import java.security.Signature;import java.security.cert.CertificateFactory;import java.util.zip.*;
/* update.bin = 256-byte RSA signature + zip of assets/www */
class OtaBundle{
 static int version(File dir){try{BufferedReader r=new BufferedReader(new FileReader(new File(dir,"ota-version.txt")));try{return Integer.parseInt(r.readLine().trim());}finally{r.close();}}catch(Exception e){return 0;}}
 static void delete(File f){File[] c=f.listFiles();if(c!=null)for(File x:c)delete(x);f.delete();}
 static void unpack(byte[] d,byte[] cert,File out)throws Exception{
  Signature s=Signature.getInstance("SHA256withRSA");s.initVerify(CertificateFactory.getInstance("X.509").generateCertificate(new ByteArrayInputStream(cert)));
  s.update(d,256,d.length-256);byte[] sig=new byte[256];System.arraycopy(d,0,sig,0,256);
  if(!s.verify(sig))throw new SecurityException("bad signature");
  delete(out);out.mkdirs();String root=out.getCanonicalPath()+File.separator;byte[] b=new byte[8192];int n;
  ZipInputStream z=new ZipInputStream(new ByteArrayInputStream(d,256,d.length-256));ZipEntry e;
  while((e=z.getNextEntry())!=null){File f=new File(out,e.getName());if(!f.getCanonicalPath().startsWith(root))throw new SecurityException("bad path");
   if(e.isDirectory())continue;f.getParentFile().mkdirs();OutputStream o=new FileOutputStream(f);while((n=z.read(b))>0)o.write(b,0,n);o.close();}
 }
}
