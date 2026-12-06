import { useEffect, useRef, useState } from "react";
import { Text } from "react-native";

import { Sheet, SheetGroup, SheetRow } from "@/components/sheet";
import { LOOK } from "@/constants/look";
import { registerAlertHost, type AppAlert } from "@/lib/app-alert";

/** Mounted once at the top of the app. Shows every confirmation and choice as a quiet bottom card. */
export function AlertHost() {
  const [queue, setQueue] = useState<AppAlert[]>([]);
  const current = queue[0] ?? null;
  const shown = useRef<AppAlert | null>(null);
  if (current) shown.current = current;
  useEffect(() => registerAlertHost((a) => setQueue((q) => [...q, a])), []);
  const alert = current ?? shown.current;
  const done = (fn?: () => void) => {
    setQueue((q) => q.slice(1));
    if (fn) setTimeout(fn, 60);
  };
  if (!alert) return null;
  const cancel = alert.buttons.find((b) => b.style === "cancel");
  const others = alert.buttons.filter((b) => b !== cancel);
  return (
    <Sheet visible={!!current} title={alert.title} onClose={() => done(cancel?.onPress as (() => void) | undefined)}>
      {alert.message ? <Text style={{ color: LOOK.soft, fontSize: 14, lineHeight: 20, marginBottom: 12, paddingHorizontal: 4 }}>{alert.message}</Text> : null}
      <SheetGroup>
        {others.map((b, i) => (
          <SheetRow key={`${b.text}-${i}`} label={b.text ?? "OK"} danger={b.style === "destructive"} onPress={() => done(b.onPress as (() => void) | undefined)} />
        ))}
      </SheetGroup>
      {cancel ? (
        <SheetGroup>
          <SheetRow label={cancel.text ?? "Cancel"} onPress={() => done(cancel.onPress as (() => void) | undefined)} />
        </SheetGroup>
      ) : null}
    </Sheet>
  );
}
