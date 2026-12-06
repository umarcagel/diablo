/** Same call as the system Alert.alert, but shown in the app's own pop-up style (see components/alert-host.tsx). */
import { Alert, type AlertButton, type AlertOptions } from "react-native";

export type AppAlert = { title: string; message?: string; buttons: AlertButton[] };
type Listener = (a: AppAlert) => void;
let host: Listener | null = null;

export function registerAlertHost(l: Listener): () => void {
  host = l;
  return () => {
    if (host === l) host = null;
  };
}

export function appAlert(title: string, message?: string, buttons?: AlertButton[], options?: AlertOptions): void {
  if (!host) {
    Alert.alert(title, message, buttons, options);
    return;
  }
  host({ title, message, buttons: buttons?.length ? buttons : [{ text: "OK" }] });
}
