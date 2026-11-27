import React, { useCallback, useEffect, useState } from "react";
import { Pressable, StyleSheet, Text, TextInput, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { Colors, Spacing, Typography } from "../../../constants/theme";
import Button from "../../../components/ui/Button";
import { REQUEST_STATUS, requestProblem, serviceRequestsApi, type ServiceRequestItem } from "../../../services/api/serviceRequests";

// ADR-059. A skill the catalogue does not have yet: the partner asks, Sahayak
// staff review it, and only an approved skill reaches owners.

const TONE = {
  warning: { fg: Colors.warning, bg: Colors.warningLight },
  success: { fg: Colors.success, bg: Colors.successLight },
  error: { fg: Colors.error, bg: Colors.errorLight },
};

export default function SkillRequestsCard() {
  const [items, setItems] = useState<ServiceRequestItem[]>([]);
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sent, setSent] = useState(false);

  const load = useCallback(async () => {
    try {
      setItems(await serviceRequestsApi.list());
    } catch {
      // The rest of the screen still works; the list is simply empty.
    }
  }, []);
  useEffect(() => {
    void load();
  }, [load]);

  const submit = async () => {
    const problem = requestProblem(name, items);
    if (problem) {
      setError(problem);
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const item = await serviceRequestsApi.create(name.trim().replace(/\s+/g, " "), note.trim());
      setItems((prev) => [item, ...prev]);
      setName("");
      setNote("");
      setOpen(false);
      setSent(true);
    } catch (e: any) {
      setError(e?.response?.data?.error?.message ?? "Could not send. Check your connection and try again.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <View style={styles.card}>
      <Text style={styles.h2}>Have another skill?</Text>
      <Text style={styles.sub}>
        Ask for a skill that is not listed, like car AC repair. The Sahayak team reviews it. Owners see it only after approval.
      </Text>
      {sent ? (
        <Text style={styles.sent} accessibilityLiveRegion="polite">Sent. We will notify you when it is reviewed.</Text>
      ) : null}

      {open ? (
        <View style={{ gap: Spacing.sm }}>
          <TextInput
            value={name}
            onChangeText={setName}
            placeholder="Skill name, e.g. Car AC repair"
            placeholderTextColor={Colors.textMuted}
            maxLength={60}
            accessibilityLabel="Skill name"
            style={styles.input}
          />
          <TextInput
            value={note}
            onChangeText={setNote}
            placeholder="Experience and tools (optional)"
            placeholderTextColor={Colors.textMuted}
            maxLength={300}
            multiline
            accessibilityLabel="Experience and tools"
            style={[styles.input, { minHeight: 76, textAlignVertical: "top", paddingTop: 12 }]}
          />
          {error ? <Text style={styles.error}>{error}</Text> : null}
          <Button label="Send for review" onPress={submit} loading={busy} />
          <Pressable onPress={() => { setOpen(false); setError(null); }} accessibilityRole="button" style={styles.link}>
            <Text style={styles.linkText}>Cancel</Text>
          </Pressable>
        </View>
      ) : (
        <Pressable onPress={() => { setOpen(true); setSent(false); }} accessibilityRole="button" style={styles.addBtn}>
          <Ionicons name="add-circle-outline" size={20} color={Colors.textPrimary} />
          <Text style={styles.addText}>Request a new skill</Text>
        </Pressable>
      )}

      {items.length > 0 ? (
        <View style={{ marginTop: Spacing.md }}>
          {items.map((i) => {
            const st = REQUEST_STATUS[i.status];
            const tone = TONE[st.tone];
            return (
              <View key={i.id} style={styles.row}>
                <Text style={styles.rowName}>{i.name}</Text>
                <View style={[styles.pill, { backgroundColor: tone.bg }]}>
                  <Text style={[styles.pillText, { color: tone.fg }]}>{st.label}</Text>
                </View>
                {i.status === "rejected" && i.decision_note ? <Text style={styles.reason}>{i.decision_note}</Text> : null}
              </View>
            );
          })}
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  card: { marginTop: Spacing.lg, backgroundColor: Colors.surfaceWhite, borderRadius: 20, borderWidth: 1, borderColor: Colors.border, padding: 16 },
  h2: { fontSize: 18, fontFamily: Typography.fontFamily.bold, color: Colors.textPrimary, marginBottom: 6 },
  sub: { fontSize: 15, fontFamily: Typography.fontFamily.regular, color: Colors.textSecondary, lineHeight: 21, marginBottom: Spacing.md },
  sent: { fontSize: 14, fontFamily: Typography.fontFamily.semiBold, color: Colors.success, marginBottom: Spacing.sm },
  input: { minHeight: 48, paddingHorizontal: 14, borderRadius: 14, borderWidth: 1, borderColor: Colors.border, fontSize: 15, fontFamily: Typography.fontFamily.regular, color: Colors.textPrimary },
  error: { fontSize: 14, fontFamily: Typography.fontFamily.semiBold, color: Colors.error, },
  link: { minHeight: 44, alignItems: "center", justifyContent: "center" },
  linkText: { fontSize: 15, fontFamily: Typography.fontFamily.semiBold, color: Colors.textSecondary },
  addBtn: { flexDirection: "row", alignItems: "center", gap: 8, minHeight: 48, paddingHorizontal: 16, borderRadius: 999, borderWidth: 1, borderColor: Colors.border, alignSelf: "flex-start" },
  addText: { fontSize: 15, fontFamily: Typography.fontFamily.bold, color: Colors.textPrimary },
  row: { paddingVertical: 10, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: Colors.border, gap: 6 },
  rowName: { fontSize: 16, fontFamily: Typography.fontFamily.bold, color: Colors.textPrimary },
  pill: { alignSelf: "flex-start", paddingHorizontal: 8, paddingVertical: 3, borderRadius: 999 },
  pillText: { fontSize: 12, fontFamily: Typography.fontFamily.semiBold, },
  reason: { fontSize: 14, fontFamily: Typography.fontFamily.regular, color: Colors.textSecondary, lineHeight: 20 },
});
