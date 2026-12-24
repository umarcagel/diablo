/**
 * Registered at app start (see index.js) so Android can run Diablo's background backup with the app closed.
 * Kept tiny on purpose: the heavy code is loaded only when the task actually runs.
 */
import { AppRegistry } from "react-native";

AppRegistry.registerHeadlessTask("DiabloBackup", () => async () => {
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const run = require("./background-backup") as typeof import("./background-backup");
    await run.runBackgroundBackup();
  } catch { /* the native side already logged that the job woke; a failure here is logged by runBackgroundBackup when it can be */ }
});
