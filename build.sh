set -e
J=${ANDROID_HOME:-/usr/lib/android-sdk}/platforms/android-35/android.jar
rm -rf obj; mkdir obj
VER=$((100 + ${GITHUB_RUN_NUMBER:-0}))
echo $VER > assets/www/ota-version.txt
sed -i "s/android:versionCode=\"[0-9]*\"/android:versionCode=\"$VER\"/" AndroidManifest.xml
javac -nowarn -source 8 -target 8 -bootclasspath $J -d obj src/com/wofl/pettycash/*.java
dalvik-exchange --dex --output=classes.dex obj
aapt package -f -M AndroidManifest.xml -S res -A assets -I $J -F u.apk
aapt add u.apk classes.dex >/dev/null
zipalign -f 4 u.apk a.apk
[ -s wofl.keystore ] || { echo "Signing key missing: add the two repository secrets"; exit 1; }
apksigner sign --ks wofl.keystore --ks-pass file:keystore-password.txt --out WOFL-Petty-Cash.apk a.apk
apksigner verify WOFL-Petty-Cash.apk
rm -rf ota.zip ota-out; mkdir ota-out
(cd assets/www && zip -qr ../../ota.zip .)
openssl pkcs12 -in wofl.keystore -passin file:keystore-password.txt -nocerts -nodes -out ota-key.pem
openssl dgst -sha256 -sign ota-key.pem -out ota.sig ota.zip
rm ota-key.pem
cat ota.sig ota.zip > ota-out/update.bin
echo $VER > ota-out/version.txt
