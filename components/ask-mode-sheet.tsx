import type { MaterialIcons } from "@expo/vector-icons";

import { Sheet, SheetGroup, SheetRow } from "@/components/sheet";
import { ASK_MODES, type AskMode } from "@/shared/ask-mode";

export function AskModeSheet({ value, onPick, onClose }: { value: AskMode; onPick: (m: AskMode) => void; onClose: () => void }) {
  return (
    <Sheet visible title="For this question" onClose={onClose}>
      <SheetGroup>
        {ASK_MODES.map((m) => (
          <SheetRow key={m.id} icon={m.icon as keyof typeof MaterialIcons.glyphMap} label={m.label} hint={m.hint} selected={value === m.id} onPress={() => onPick(m.id)} />
        ))}
      </SheetGroup>
    </Sheet>
  );
}
