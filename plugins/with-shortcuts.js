/**
 * Adds long-press shortcuts to the Diablo icon (New note, Set an alarm, Send to my phone, Find files).
 * Each shortcut opens a link like <scheme>://shortcut/notes, which app/shortcut/[kind].tsx hands to the chat screen.
 */
const { withAndroidManifest, withDangerousMod, withStringsXml, AndroidConfig } = require("expo/config-plugins");
const fs = require("fs");
const path = require("path");

const ITEMS = [
  { id: "notes", short: "New note", long: "Open Notes" },
  { id: "alarm", short: "Set an alarm", long: "Set an alarm" },
  { id: "phone", short: "Send to my phone", long: "Send to my other phone" },
  { id: "files", short: "Find files", long: "Find files" },
];

module.exports = function withShortcuts(config) {
  const scheme = Array.isArray(config.scheme) ? config.scheme[0] : config.scheme;
  const pkg = config.android && config.android.package;

  config = withStringsXml(config, (c) => {
    let strings = c.modResults;
    for (const it of ITEMS) {
      strings = AndroidConfig.Strings.setStringItem([{ $: { name: `shortcut_${it.id}_short`, translatable: "false" }, _: it.short }], strings);
      strings = AndroidConfig.Strings.setStringItem([{ $: { name: `shortcut_${it.id}_long`, translatable: "false" }, _: it.long }], strings);
    }
    c.modResults = strings;
    return c;
  });

  config = withDangerousMod(config, [
    "android",
    async (c) => {
      const dir = path.join(c.modRequest.platformProjectRoot, "app", "src", "main", "res", "xml");
      fs.mkdirSync(dir, { recursive: true });
      const body = ITEMS.map(
        (it) => `  <shortcut android:shortcutId="${it.id}" android:enabled="true" android:icon="@mipmap/ic_launcher" android:shortcutShortLabel="@string/shortcut_${it.id}_short" android:shortcutLongLabel="@string/shortcut_${it.id}_long">
    <intent android:action="android.intent.action.VIEW" android:data="${scheme}://shortcut/${it.id}" android:targetPackage="${pkg}" android:targetClass="${pkg}.MainActivity" />
  </shortcut>`,
      ).join("\n");
      fs.writeFileSync(path.join(dir, "shortcuts.xml"), `<?xml version="1.0" encoding="utf-8"?>\n<shortcuts xmlns:android="http://schemas.android.com/apk/res/android">\n${body}\n</shortcuts>\n`);
      return c;
    },
  ]);

  config = withAndroidManifest(config, (c) => {
    const activity = AndroidConfig.Manifest.getMainActivityOrThrow(c.modResults);
    const meta = activity["meta-data"] || [];
    if (!meta.some((m) => m.$ && m.$["android:name"] === "android.app.shortcuts")) {
      meta.push({ $: { "android:name": "android.app.shortcuts", "android:resource": "@xml/shortcuts" } });
    }
    activity["meta-data"] = meta;
    return c;
  });

  return config;
};
