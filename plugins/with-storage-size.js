/**
 * Raises the size limit of the app's stored data (Android's default is 6 MB, shared by chats, notes and memories).
 * Without this, saving a new note fails once that space is full.
 */
const { withGradleProperties } = require("expo/config-plugins");

module.exports = function withStorageSize(config) {
  return withGradleProperties(config, (c) => {
    c.modResults = c.modResults.filter((p) => !(p.type === "property" && p.key === "AsyncStorage_db_size_in_MB"));
    c.modResults.push({ type: "property", key: "AsyncStorage_db_size_in_MB", value: "512" });
    return c;
  });
};
