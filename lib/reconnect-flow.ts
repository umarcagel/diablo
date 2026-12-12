import { appAlert } from "./app-alert";
import { reconnectApprove, reconnectStart, reconnectWait, type ReconnectEvent } from "./link";

const spaced = (s: string) => (s.length === 6 ? `${s.slice(0, 3)} ${s.slice(3)}` : s);

/** Pairs again with an already paired phone: finds it, shows a code, and finishes when both phones confirm the same code. Nothing is lost. */
export async function runReconnect(pid: string, name: string, say: (s: string) => void = () => {}): Promise<void> {
  say(`Looking for ${name}…`);
  const r = await reconnectStart(pid);
  say("");
  if (!r.ok) return appAlert("Could not reconnect", r.error || `Open Diablo on ${name}, on the same Wi-Fi or hotspot, and try again.`);
  const who = r.name || name;
  appAlert(`Code ${spaced(r.sas)}`, `${who} should show the same code. If it does, tap Same code here, then tap Reconnect on ${who}. If the codes are different, tap Cancel.`, [
    { text: "Cancel", style: "cancel" },
    {
      text: "Same code",
      onPress: () => {
        say(`Waiting for ${who} to tap Reconnect…`);
        void reconnectWait(pid).then((w) => {
          say("");
          appAlert(w.ok ? "Reconnected" : "Not reconnected", w.ok ? `${who} is connected again. Anything waiting is sent now.` : w.error);
        });
      },
    },
  ]);
}

/** What the chat screen shows when the other phone asks to reconnect, or when the saved key stopped working. */
export function askReconnect(e: ReconnectEvent, say?: (s: string) => void): void {
  if (e.kind === "request") {
    appAlert(`${e.name} wants to reconnect`, `Check that ${e.name} shows the code ${spaced(e.sas)}. If it matches, tap Reconnect. If not, tap No.`, [
      { text: "No", style: "cancel", onPress: () => void reconnectApprove(e.pid, false) },
      { text: "Reconnect", onPress: () => { if (!reconnectApprove(e.pid, true)) appAlert("Too late", `That request ran out. Ask ${e.name} to try again.`); else appAlert("Reconnected", `${e.name} is connected again.`); } },
    ]);
    return;
  }
  appAlert(`Reconnect ${e.name}?`, `${e.name} is there, but the saved connection no longer works (one phone may have been reinstalled). Reconnect with a matching code. Your waiting files stay.`, [
    { text: "Later", style: "cancel" },
    { text: "Reconnect", onPress: () => void runReconnect(e.pid, e.name, say) },
  ]);
}
