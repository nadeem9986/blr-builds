# BLR Builds — Android widget for Bengaluru hackathons and tech events

Built for Nadeem (2026-12-23). Home screen widget: next Bengaluru event big with a countdown,
the two after it small, tap opens the event link. Bengaluru events first, online ones below.

## Build (no Gradle needed)
    aapt2 compile --dir res -o res.zip
    aapt2 link -o base.apk -I $ANDROID_HOME/platforms/android-34/android.jar \
      --manifest AndroidManifest.xml -R res.zip -A assets --java gen --auto-add-overlay
    javac -source 1.8 -target 1.8 -bootclasspath $ANDROID_HOME/platforms/android-34/android.jar \
      -d classes $(find src -name '*.java') gen/site/n4deem/blrevents/R.java
    jar cf c.jar -C classes . && d8 --lib android.jar --min-api 21 --output dex c.jar
    zip -j base.apk dex/classes.dex && zipalign -f 4 base.apk a.apk && apksigner sign ...

## Data
`assets/events.json` is the bundled list (works offline, first run, no network).
`res/values/strings.xml` -> `feed_url` is the refresh URL. When set to a live URL the app
fetches it every 6 hours and on every widget update, keeps the last good copy, and shows
"updated Xh ago". A failed fetch never blanks the widget.

Schema:
    {"updated":"ISO", "events":[{"id","title","kind","mode":"blr|online","start","end",
                                 "venue","url","note","deadline"}]}

Ordering is done in the app: mode=blr by start, then mode=online by start. Ended events drop off.

## Refresh loop
The 7 AM Bengaluru events scan regenerates events.json (Luma Bengaluru tech discover page has
schema.org JSON-LD with name/startDate/url/location) and republishes it to feed_url. Then the
app picks it up within 6 hours or on the next widget tick.

## Verified
Built and run on an Android 5.1.1 (API 22) emulator: app launches, widget RemoteViews renders
in an AppWidgetHostView, countdown and slots correct, tap targets wired, no crashes.
