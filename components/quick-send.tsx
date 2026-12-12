import { useEffect, useRef, useState } from "react";

import { Sheet, SheetGroup, SheetRow } from "@/components/sheet";
import { getConfig, packFiles, removeQueued, sendFile, sendItem, sendToPc } from "@/lib/link";
import { titleOf, type Peer } from "@/shared/link";
import type { SharePayload } from "@/shared/share";

/**
 * Sends what the user picked (files, text, a link) to a paired phone or PC without opening the whole "My other phone" screen.
 * With one paired phone it goes straight away. A short result sheet offers Undo.
 */
export function QuickSend({ pending, onDone, onOpenPanel }: { pending: SharePayload; onDone: () => void; onOpenPanel: () => void }) {
  const cfg = getConfig();
  const [stage, setStage] = useState<"choose" | "busy" | "result">(cfg.peers.length === 1 && cfg.pcs.length === 0 ? "busy" : "choose");
  const [text, setText] = useState("");
  const ids = useRef<string[]>([]);
  const finished = useRef(false);
  const finish = () => {
    if (finished.current) return;
    finished.current = true;
    onDone();
  };

  const toPeer = async (peer: Peer) => {
    setStage("busy");
    setText(`Preparing for ${peer.name}…`);
    const t = pending.text.trim();
    let count = 0;
    if (t) {
      const r = await sendItem(peer, /^https?:\/\/\S+$/i.test(t) ? "link" : "text", titleOf(t, "Shared text"), t);
      if (!r.ok) { setText(r.error ?? "That did not work."); return setStage("result"); }
      count++;
    }
    const list = await packFiles(pending.files.map((f) => ({ uri: f.path, name: f.name, size: f.size, rel: f.rel, mt: f.mt })));
    for (const f of list) {
      const r = await sendFile(peer, f);
      if (!r.ok) { setText(r.error ?? `Could not send ${f.name}.`); return setStage("result"); }
      const id = (r as { id?: unknown }).id;
      if (typeof id === "string") ids.current.push(id);
      count++;
    }
    setText(`${count} ${count === 1 ? "item is" : "items are"} going to ${peer.name}. If it is away, it goes when it is back.`);
    setStage("result");
  };
  const toPc = () => {
    const t = pending.text.trim();
    if (t) sendToPc(/^https?:\/\/\S+$/i.test(t) ? "link" : "text", titleOf(t, "Shared text"), t);
    for (const f of pending.files) sendToPc("file", f.rel ? `${f.rel}/${f.name}` : f.name, "", f.path, f.size);
    setText("Ready on your PC page, under From phone.");
    setStage("result");
  };

  useEffect(() => {
    if (cfg.peers.length === 1 && cfg.pcs.length === 0) void toPeer(cfg.peers[0]);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => {
    if (stage !== "result") return;
    const t = setTimeout(finish, 7000);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [stage]);

  return (
    <>
      <Sheet visible={stage === "choose"} title="Send to which phone?" onClose={finish}>
        <SheetGroup>
          {cfg.peers.map((p) => <SheetRow key={p.pid} icon="smartphone" label={p.name} onPress={() => void toPeer(p)} />)}
          {cfg.pcs.map((c) => <SheetRow key={c.id} icon="computer" label={c.name} hint="Shows on its web page" onPress={toPc} />)}
        </SheetGroup>
      </Sheet>
      <Sheet visible={stage === "busy"} title="Sending…" onClose={() => {}}>
        <SheetGroup>
          <SheetRow icon="hourglass-empty" label={text || "Preparing…"} />
        </SheetGroup>
      </Sheet>
      <Sheet visible={stage === "result"} title="Sent" onClose={finish}>
        <SheetGroup>
          <SheetRow icon="check-circle" label={text} />
          {ids.current.length ? <SheetRow icon="undo" label="Undo" hint="Takes it off the send list" onPress={() => { ids.current.forEach((i) => removeQueued(i)); finish(); }} /> : null}
          <SheetRow icon="smartphone" label="Open My other phone" hint="See the send list and progress" onPress={() => { finished.current = true; onOpenPanel(); }} />
        </SheetGroup>
      </Sheet>
    </>
  );
}
