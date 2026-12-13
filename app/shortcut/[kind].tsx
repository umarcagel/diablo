import { useLocalSearchParams, useRouter } from "expo-router";
import { useEffect } from "react";
import { View } from "react-native";

import { isShortcut, leaveShortcut } from "@/lib/shortcut";

/** Landing spot for the icon's long-press shortcuts: note which one, then go to the chat screen. */
export default function ShortcutRoute() {
  const { kind } = useLocalSearchParams<{ kind?: string }>();
  const router = useRouter();
  useEffect(() => {
    void (async () => {
      if (isShortcut(kind)) await leaveShortcut(kind);
      router.replace("/");
    })();
  }, [kind, router]);
  return <View style={{ backgroundColor: "#F9F8F5", flex: 1 }} />;
}
