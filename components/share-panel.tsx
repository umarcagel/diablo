import { StyleSheet, Text } from "react-native";

import { Sheet, SheetGroup, SheetRow } from "@/components/sheet";
import { LOOK } from "@/constants/look";
import { actionsFor, classify, linkIn, shareTitle, type ShareAction, type SharePayload } from "@/shared/share";

export function SharePanel({ payload, onChoose, onClose, canSendToPhone }: { payload: SharePayload; onChoose: (a: ShareAction) => void; onClose: () => void; canSendToPhone?: boolean }) {
  const kind = classify(payload);
  const actions = actionsFor(kind, payload, { phone: canSendToPhone });
  const preview = (linkIn(payload.text) ?? payload.text).trim().slice(0, 240);
  return (
    <Sheet visible title={shareTitle(kind, payload)} onClose={onClose}>
      {preview ? <Text style={styles.preview} numberOfLines={4}>{preview}</Text> : null}
      {payload.files.length ? <Text style={styles.hint} numberOfLines={2}>{payload.files.slice(0, 3).map((f) => f.name).join(", ")}{payload.files.length > 3 ? "…" : ""}</Text> : null}
      {actions.length === 0 ? <Text style={styles.hint}>Diablo can use shared text, links, pictures and PDFs.</Text> : null}
      <SheetGroup>
        {actions.map((a) => (
          <SheetRow key={a.action} label={a.label} onPress={() => onChoose(a.action)} />
        ))}
      </SheetGroup>
      <Text style={styles.hint}>Nothing is sent to an AI unless you choose to ask Diablo.</Text>
    </Sheet>
  );
}

const styles = StyleSheet.create({
  preview: { backgroundColor: LOOK.card, borderColor: LOOK.line, borderRadius: 16, borderWidth: 1, color: LOOK.ink, fontSize: 14, lineHeight: 20, marginBottom: 12, padding: 12 },
  hint: { color: LOOK.muted, fontSize: 12, lineHeight: 18, marginBottom: 8, paddingHorizontal: 4 },
});

