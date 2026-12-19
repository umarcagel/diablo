import { useEffect, useState } from "react";
import { Switch, Text } from "react-native";

import { FreePhonePanel } from "@/components/free-phone-panel";
import { Sheet, SheetGroup, SheetRow } from "@/components/sheet";
import { copyText } from "@/lib/clipboard";
import { hasLink } from "@/lib/link";
import { loadClips, loadClipShare, loadQuiet, quietAll, setClipShare } from "@/lib/shared-devices";
import type { Clip } from "@/shared/shared-devices";

/** Things your devices do together: quiet time, the shared clipboard, and freeing space on this phone with the PC's help. */
export function DevicesExtras({ hasDevices }: { hasDevices: boolean }) {
  const [quiet, setQuiet] = useState(false);
  const [share, setShare] = useState(false);
  const [clips, setClips] = useState<Clip[] | null>(null);
  const [free, setFree] = useState(false);
  const [note, setNote] = useState("");

  useEffect(() => { void loadQuiet().then(setQuiet); void loadClipShare().then(setShare); }, []);
  if (!hasLink() || !hasDevices) return null;

  const toggleQuiet = async () => {
    const on = !quiet;
    setNote(on ? "Making your devices quiet…" : "Waking your devices…");
    const r = await quietAll(on);
    setQuiet(on);
    setNote(r.own || r.devices ? `${on ? "Quiet" : "Awake"}: ${[r.own ? "this phone" : "", r.devices ? `${r.devices} other device${r.devices === 1 ? "" : "s"}` : ""].filter(Boolean).join(" and ")}.${!r.own ? " This phone needs the one-time Do not disturb access (Menu, Settings) to go quiet itself." : ""}` : "No device could be reached.");
  };

  return (
    <>
      <SheetGroup title="Together">
        <SheetRow icon={quiet ? "volume-up" : "volume-off"} label={quiet ? "Wake all my devices" : "Quiet all my devices"} hint="This phone, your other phone and your PC. Alarms still ring." onPress={() => void toggleQuiet()} />
        <SheetRow
          icon="content-paste"
          label="Share what I copy"
          hint="Text you copy is put on your other devices too, while Diablo is open here. Off until you switch it on."
          right={<Switch value={share} onValueChange={(v) => { setShare(v); void setClipShare(v); }} />}
        />
        <SheetRow icon="history" label="Recent copies" hint="Text copied lately, here or on another device" onPress={() => void loadClips().then(setClips)} />
        <SheetRow icon="movie" label="Free my phone" hint="Remove big videos your PC has already saved" onPress={() => setFree(true)} />
      </SheetGroup>
      {note ? <Text style={{ color: "#77736D", fontSize: 12, lineHeight: 18 }}>{note}</Text> : null}
      <Sheet visible={!!clips} title="Recent copies" onClose={() => setClips(null)} maxHeight="70%">
        {clips && clips.length ? (
          <SheetGroup>
            {clips.map((c) => (
              <SheetRow key={`${c.at}${c.text}`} icon="content-copy" label={c.text.slice(0, 80)} hint={`${c.from || "This phone"} · tap to copy again`} onPress={() => { void copyText(c.text); setClips(null); setNote("Copied."); }} />
            ))}
          </SheetGroup>
        ) : <Text style={{ color: "#77736D", fontSize: 13 }}>Nothing from your other devices yet.</Text>}
      </Sheet>
      {free ? <FreePhonePanel onClose={() => setFree(false)} /> : null}
    </>
  );
}
