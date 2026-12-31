/**
 * Lets Diablo use the whole of a tall phone screen (no black strips beside a video).
 * Older Android versions letterbox apps that do not say they accept very long screens; this says so.
 */
const { withAndroidManifest } = require("expo/config-plugins");

module.exports = function withFullscreenRatio(config) {
  return withAndroidManifest(config, (c) => {
    const app = c.modResults.manifest.application && c.modResults.manifest.application[0];
    if (!app) return c;
    app.$ = app.$ || {};
    app.$["android:resizeableActivity"] = "true";
    const meta = (app["meta-data"] = app["meta-data"] || []);
    if (!meta.some((m) => m.$ && m.$["android:name"] === "android.max_aspect")) {
      meta.push({ $: { "android:name": "android.max_aspect", "android:value": "3.2" } });
    }
    for (const a of app.activity || []) {
      if (a.$ && a.$["android:name"] === ".MainActivity") a.$["android:maxAspectRatio"] = "3.2";
    }
    return c;
  });
};
