import { Text } from "react-native";
import type { MaterialIcons } from "@expo/vector-icons";

import { Sheet, SheetGroup, SheetRow } from "@/components/sheet";
import { LOOK } from "@/constants/look";
import { MESSAGE_ACTIONS, plainText, type MessageAction } from "@/shared/message-actions";

export function MessageActionsSheet({ text, pinned = false, onPick, onClose }: { text: string; pinned?: boolean; onPick: (a: MessageAction) => void; onClose: () => void }) {
  return (
    <Sheet visible onClose={onClose}>
      <Text numberOfLines={2} style={{ color: LOOK.muted, fontFamily: LOOK.serif, fontSize: 15, lineHeight: 22, marginBottom: 12, paddingHorizontal: 4 }}>{plainText(text)}</Text>
      <SheetGroup>
        {MESSAGE_ACTIONS.map((a) => (
          <SheetRow key={a.id} icon={a.icon as keyof typeof MaterialIcons.glyphMap} label={a.id === "pin" && pinned ? "Unpin" : a.label} onPress={() => onPick(a.id)} />
        ))}
      </SheetGroup>
    </Sheet>
  );
}
