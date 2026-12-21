set -e
J=/usr/lib/android-sdk/platforms/android-23/android.jar
rm -rf obj; mkdir obj
javac -nowarn -source 8 -target 8 -bootclasspath $J -d obj src/com/wofl/pettycash/*.java
dalvik-exchange --dex --output=classes.dex obj
aapt package -f -M AndroidManifest.xml -S res -A assets -I $J -F u.apk
aapt add u.apk classes.dex >/dev/null
zipalign -f 4 u.apk a.apk
[ -s wofl.keystore ] || { echo "Signing key missing: add the two repository secrets"; exit 1; }
apksigner sign --ks wofl.keystore --ks-pass file:keystore-password.txt --out WOFL-Petty-Cash.apk a.apk
apksigner verify WOFL-Petty-Cash.apk
