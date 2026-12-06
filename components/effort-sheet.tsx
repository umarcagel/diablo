import { Text } from "react-native";

import { Sheet, SheetGroup, SheetRow } from "@/components/sheet";
import { LOOK } from "@/constants/look";
import { EFFORTS, type EffortId } from "@/shared/effort";

/** Pick how much work Diablo may do for one request. */
export function EffortSheet({ value, onPick, onClose }: { value: EffortId; onPick: (id: EffortId) => void; onClose: () => void }) {
  return (
    <Sheet visible title="Effort" onClose={onClose}>
      <SheetGroup>
        {EFFORTS.map((e) => (
          <SheetRow
            key={e.id}
            label={`${e.label}${e.recommended ? " · Recommended" : ""}`}
            hint={`Up to ${e.steps} steps · ${e.hint}${e.heavy ? " · Uses much more" : ""}`}
            selected={value === e.id}
            onPress={() => {
              onPick(e.id);
              onClose();
            }}
          />
        ))}
      </SheetGroup>
      <Text style={{ color: LOOK.muted, fontSize: 12, lineHeight: 18, paddingHorizontal: 4 }}>
        Higher effort lets Diablo finish longer jobs without stopping, but it takes longer and uses your free limits faster. If a job still hits the limit, say “continue”.
      </Text>
    </Sheet>
  );
}
