set -e
SDK=${ANDROID_HOME:-/usr/lib/android-sdk}
J=$SDK/platforms/android-35/android.jar
BT=$SDK/build-tools/35.0.0
rm -rf obj; mkdir obj
VER=$((100 + ${GITHUB_RUN_NUMBER:-0}))
echo $VER > assets/www/ota-version.txt
sed -i "s/android:versionCode=\"[0-9]*\"/android:versionCode=\"$VER\"/" AndroidManifest.xml
javac -nowarn -source 8 -target 8 -bootclasspath $J -d obj src/com/wofl/pettycash/*.java
dalvik-exchange --dex --output=classes.dex obj
"$BT/aapt" package -f -M AndroidManifest.xml -S res -A assets -I "$J" -F u.apk
"$BT/aapt" add u.apk classes.dex >/dev/null
"$BT/zipalign" -f 4 u.apk a.apk
[ -s wofl.keystore ] || { echo "Signing key missing: add the two repository secrets"; exit 1; }
"$BT/apksigner" sign --ks wofl.keystore --ks-pass file:keystore-password.txt --out WOFL-Petty-Cash.apk a.apk
"$BT/apksigner" verify WOFL-Petty-Cash.apk
rm -rf ota.zip ota-out; mkdir ota-out
(cd assets/www && zip -qr ../../ota.zip .)
openssl pkcs12 -in wofl.keystore -passin file:keystore-password.txt -nocerts -nodes -out ota-key.pem
openssl dgst -sha256 -sign ota-key.pem -out ota.sig ota.zip
rm ota-key.pem
cat ota.sig ota.zip > ota-out/update.bin
echo $VER > ota-out/version.txt
