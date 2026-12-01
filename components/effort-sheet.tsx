import { NAV_PAD } from "@/constants/nav";
import { MaterialIcons } from "@expo/vector-icons";
import { Modal, Pressable, StyleSheet, Text, View } from "react-native";

import { LOOK } from "@/constants/look";
import { EFFORTS, type EffortId } from "@/shared/effort";

/** Pick how much work Diablo may do for one request. */
export function EffortSheet({ value, onPick, onClose }: { value: EffortId; onPick: (id: EffortId) => void; onClose: () => void }) {
  return (
    <Modal transparent animationType="slide" statusBarTranslucent onRequestClose={onClose}>
      <Pressable accessibilityRole="button" accessibilityLabel="Close" onPress={onClose} style={styles.dim} />
      <View style={styles.sheet}>
        <View style={styles.head}>
          <Pressable accessibilityRole="button" accessibilityLabel="Back" onPress={onClose} style={styles.back}>
            <MaterialIcons name="arrow-back" size={26} color={LOOK.ink} />
          </Pressable>
          <Text style={styles.title}>Effort</Text>
          <View style={styles.back} />
        </View>
        <View style={styles.card}>
          {EFFORTS.map((e, i) => (
            <Pressable
              key={e.id}
              accessibilityRole="radio"
              accessibilityState={{ selected: value === e.id }}
              onPress={() => {
                onPick(e.id);
                onClose();
              }}
              style={[styles.row, i > 0 && styles.rowLine]}
            >
              <View style={{ flex: 1 }}>
                <View style={styles.line}>
                  <Text style={styles.label}>{e.label}</Text>
                  {e.recommended ? (
                    <View style={styles.chip}>
                      <Text style={styles.chipText}>Recommended</Text>
                    </View>
                  ) : null}
                  {e.heavy ? (
                    <View style={[styles.chip, styles.chipWarn]}>
                      <MaterialIcons name="warning-amber" size={14} color="#7A3E00" />
                      <Text style={[styles.chipText, { color: "#7A3E00" }]}>Uses much more</Text>
                    </View>
                  ) : null}
                </View>
                <Text style={styles.hint}>Up to {e.steps} steps · {e.hint}</Text>
              </View>
              {value === e.id ? <MaterialIcons name="check" size={26} color={LOOK.accent} /> : null}
            </Pressable>
          ))}
        </View>
        <Text style={styles.foot}>Higher effort lets Diablo finish longer jobs without stopping to say there are too many steps, but it takes longer and uses your free limits faster. If a job still hits the limit, say “continue” and Diablo carries on.</Text>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  dim: { backgroundColor: "rgba(0,0,0,0.45)", flex: 1 },
  sheet: { backgroundColor: LOOK.bg, borderTopLeftRadius: 28, borderTopRightRadius: 28, padding: 16, paddingBottom: 24 + NAV_PAD },
  head: { alignItems: "center", flexDirection: "row", justifyContent: "space-between", marginBottom: 10 },
  back: { alignItems: "center", height: 44, justifyContent: "center", width: 44 },
  title: { color: LOOK.ink, fontSize: 20, fontWeight: "600" },
  card: { backgroundColor: "#FFFFFF", borderRadius: 16, overflow: "hidden" },
  row: { alignItems: "center", flexDirection: "row", minHeight: 64, paddingHorizontal: 16, paddingVertical: 10 },
  rowLine: { borderTopColor: LOOK.line, borderTopWidth: StyleSheet.hairlineWidth },
  line: { alignItems: "center", flexDirection: "row", flexWrap: "wrap", gap: 8 },
  label: { color: LOOK.ink, fontSize: 19 },
  hint: { color: LOOK.muted, fontSize: 13, marginTop: 2 },
  chip: { alignItems: "center", backgroundColor: LOOK.chip, borderRadius: 999, flexDirection: "row", gap: 4, paddingHorizontal: 10, paddingVertical: 4 },
  chipWarn: { backgroundColor: "#FFF3E0" },
  chipText: { color: LOOK.soft, fontSize: 13, fontWeight: "600" },
  foot: { color: LOOK.muted, fontSize: 15, lineHeight: 22, marginTop: 14, paddingHorizontal: 4 },
});
