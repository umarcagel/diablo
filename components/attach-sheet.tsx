import type { MaterialIcons } from "@expo/vector-icons";

import { Sheet, SheetGroup, SheetRow } from "@/components/sheet";
import { ATTACH_CHOICES, type AttachChoice } from "@/shared/attach-choices";

export function AttachSheet({ onChoose, onClose }: { onChoose: (c: AttachChoice) => void; onClose: () => void }) {
  return (
    <Sheet visible title="Attach" onClose={onClose}>
      <SheetGroup>
        {ATTACH_CHOICES.map((c) => (
          <SheetRow key={c.id} icon={c.icon as keyof typeof MaterialIcons.glyphMap} label={c.label} hint={c.hint || undefined} onPress={() => onChoose(c.id)} />
        ))}
      </SheetGroup>
    </Sheet>
  );
}
