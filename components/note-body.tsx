import { MaterialIcons } from "@expo/vector-icons";
import { Linking, Pressable, StyleSheet, Text, View } from "react-native";

import { LOOK } from "@/constants/look";
import { parseBlocks, type Inline } from "@/shared/note-format";

function Spans({ spans, size, base }: { spans: Inline[]; size: number; base?: object }) {
  return (
    <Text style={[{ color: LOOK.ink, fontSize: size, lineHeight: Math.round(size * 1.5) }, base]}>
      {spans.map((s, i) => (
        <Text
          key={i}
          onPress={s.href ? () => void Linking.openURL(s.href!).catch(() => undefined) : undefined}
          style={[
            s.b && { fontWeight: "700" },
            s.i && { fontStyle: "italic" },
            s.m && { backgroundColor: LOOK.mark },
            (s.u || s.s || s.href) && { textDecorationLine: s.s && (s.u || s.href) ? "underline line-through" : s.s ? "line-through" : "underline" },
            s.href && { color: LOOK.folderDark },
          ]}
        >
          {s.t}
        </Text>
      ))}
    </Text>
  );
}

/** A note, drawn: headers, lists, tick-boxes you can tap, quotes, code, dividers and tables. */
export function NoteBody({ text, size, onToggleCheck }: { text: string; size: number; onToggleCheck?: (line: number) => void }) {
  const blocks = parseBlocks(text);
  return (
    <View>
      {blocks.map((b) => {
        switch (b.k) {
          case "gap":
            return <View key={b.line} style={{ height: Math.round(size * 0.6) }} />;
          case "h":
            return (
              <View key={b.line} style={{ marginTop: 8 }}>
                <Spans spans={b.spans} size={Math.round(size * (b.level === 1 ? 1.7 : b.level === 2 ? 1.4 : b.level === 3 ? 1.2 : 1.05))} base={{ fontWeight: "700" }} />
              </View>
            );
          case "li":
            return (
              <View key={b.line} style={[styles.row, { paddingLeft: b.depth * 20 }]}>
                <Text style={{ color: LOOK.muted, fontSize: size, lineHeight: Math.round(size * 1.5), minWidth: 22 }}>{b.ordered ? `${b.n}.` : "•"}</Text>
                <View style={{ flex: 1 }}>
                  <Spans spans={b.spans} size={size} />
                </View>
              </View>
            );
          case "check":
            return (
              <View key={b.line} style={[styles.row, { paddingLeft: b.depth * 20 }]}>
                <Pressable
                  accessibilityRole="checkbox"
                  accessibilityState={{ checked: b.done }}
                  accessibilityLabel={b.spans.map((s) => s.t).join("")}
                  disabled={!onToggleCheck}
                  hitSlop={8}
                  onPress={() => onToggleCheck?.(b.line)}
                >
                  <MaterialIcons name={b.done ? "check-box" : "check-box-outline-blank"} size={Math.round(size * 1.35)} color={b.done ? LOOK.accent : LOOK.muted} />
                </Pressable>
                <View style={{ flex: 1 }}>
                  <Spans spans={b.spans} size={size} base={b.done ? { color: LOOK.muted, textDecorationLine: "line-through" } : undefined} />
                </View>
              </View>
            );
          case "quote":
            return (
              <View key={b.line} style={styles.quote}>
                <Spans spans={b.spans} size={size} base={{ color: LOOK.soft }} />
              </View>
            );
          case "code":
            return (
              <View key={b.line} style={styles.code}>
                <Text style={{ color: LOOK.ink, fontFamily: "monospace", fontSize: Math.round(size * 0.9) }}>{b.text}</Text>
              </View>
            );
          case "hr":
            return <View key={b.line} style={styles.hr} />;
          case "table": {
            const cols = Math.max(1, ...b.rows.map((r) => r.length));
            return (
              <View key={b.line} style={styles.table}>
                {b.rows.map((r, ri) => (
                  <View key={ri} style={[styles.tr, ri === 0 && b.header && { backgroundColor: LOOK.chip }]}>
                    {Array.from({ length: cols }, (_, ci) => (
                      <View key={ci} style={styles.td}>
                        <Text style={{ color: LOOK.ink, fontSize: Math.round(size * 0.92), fontWeight: ri === 0 && b.header ? "700" : "400" }}>{r[ci] ?? ""}</Text>
                      </View>
                    ))}
                  </View>
                ))}
              </View>
            );
          }
          default:
            return <Spans key={b.line} spans={b.spans} size={size} />;
        }
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { alignItems: "flex-start", flexDirection: "row", gap: 8, marginTop: 2 },
  quote: { borderLeftColor: LOOK.line, borderLeftWidth: 3, marginVertical: 4, paddingLeft: 12 },
  code: { backgroundColor: LOOK.chip, borderRadius: 8, marginVertical: 4, padding: 12 },
  hr: { backgroundColor: LOOK.line, height: 1, marginVertical: 12 },
  table: { borderColor: LOOK.line, borderRadius: 8, borderWidth: 1, marginVertical: 8, overflow: "hidden" },
  tr: { borderBottomColor: LOOK.line, borderBottomWidth: 1, flexDirection: "row" },
  td: { borderRightColor: LOOK.line, borderRightWidth: 1, flex: 1, padding: 8 },
});
