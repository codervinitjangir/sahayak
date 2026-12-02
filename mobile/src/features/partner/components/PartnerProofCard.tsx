// Sahayak Proof (ADR-063), mechanic side: photograph the scooter and the rider's live
// code in one picture. Camera only, never the gallery. The server decides if it counts.
import React, { useState } from "react";
import { View, Text, StyleSheet } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import * as ImagePicker from "expo-image-picker";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Colors, Radius, Spacing, Typography } from "../../../constants/theme";
import Button from "../../../components/ui/Button";
import { fleetApi, fleetErrorText, type JobProof } from "../../../services/api/fleet";

const STAGE = { before: "Before", after: "After" } as const;

export function useProof(jobId: string, active = true) {
  return useQuery({
    queryKey: ["proof", jobId],
    queryFn: () => fleetApi.proof(jobId),
    refetchInterval: active ? 5000 : false,
    retry: false,
  });
}

/** Which of the two steps are done. */
export function stepsDone(p: JobProof): { before: boolean; after: boolean } {
  if (p.next_stage === null) {
    const ok = !p.override_at && p.state !== "not_proven" && p.state !== "needs_review";
    return { before: ok || p.state === "needs_review", after: ok };
  }
  return { before: p.next_stage === "after", after: false };
}

export function ProofSteps({ proof }: { proof: JobProof }) {
  const done = stepsDone(proof);
  return (
    <View style={styles.steps} accessibilityLabel="Proof steps">
      {(["before", "after"] as const).map((s) => (
        <View key={s} style={styles.step}>
          <Ionicons name={done[s] ? "checkmark-circle" : "camera-outline"} size={20} color={done[s] ? Colors.success : Colors.textMuted} />
          <Text style={[styles.body, done[s] && { color: Colors.success }]}>
            {STAGE[s]} photo{done[s] ? " done" : ""}
          </Text>
        </View>
      ))}
    </View>
  );
}

export default function PartnerProofCard({ jobId }: { jobId: string }) {
  const qc = useQueryClient();
  const q = useProof(jobId);
  const proof = q.data;
  const [busy, setBusy] = useState(false);
  const [last, setLast] = useState<{ ok: boolean; text: string } | null>(null);

  if (!proof?.required) return null;
  const stage = proof.next_stage;

  const take = async () => {
    if (!stage) return;
    setLast(null);
    const perm = await ImagePicker.requestCameraPermissionsAsync();
    if (!perm.granted) return setLast({ ok: false, text: "Camera permission is needed for the proof photo." });
    const picked = await ImagePicker.launchCameraAsync({ mediaTypes: ["images"], quality: 0.8, allowsEditing: false, exif: false });
    if (picked.canceled || !picked.assets?.[0]) return;
    setBusy(true);
    try {
      // Sent at once: the code on the rider's phone lives 30 s plus 45 s.
      const res = await fleetApi.sendPhoto(jobId, stage, picked.assets[0].uri);
      const warned = res.attempt.warnings.length > 0;
      setLast({ ok: res.accepted, text: res.accepted && warned ? "Photo received. The fleet manager will look at it." : res.attempt.message });
      qc.setQueryData(["proof", jobId], res.proof);
    } catch (e) {
      setLast({ ok: false, text: fleetErrorText(e) });
    } finally {
      setBusy(false);
      void qc.invalidateQueries({ queryKey: ["proof", jobId] });
    }
  };

  let body: React.ReactNode;
  if (proof.override_at) body = <Text style={styles.muted}>The fleet manager is continuing without photos.</Text>;
  else if (proof.state === "proven") body = <Text style={[styles.body, { color: Colors.success }]}>Both photos are accepted. You can complete the job.</Text>;
  else if (!stage) body = <Text style={[styles.body, { color: Colors.warning }]}>The fleet manager is checking a photo. You can complete the job after that.</Text>;
  else if (!proof.can_send_now)
    body = (
      <Text style={styles.muted}>
        {stage === "before" ? 'Tap "on the way" first. Then take the before photo at the scooter.' : "Enter the start code first. Then take the after photo when the work is done."}
      </Text>
    );
  else
    body = (
      <>
        <Text style={styles.muted}>{STAGE[stage]} photo: the scooter and the code on the rider's phone, in one picture. Send it at once.</Text>
        <Text style={styles.muted}>एक ही फ़ोटो में स्कूटर और राइडर के फ़ोन का कोड दिखना चाहिए।</Text>
        <Button label={`Take ${STAGE[stage].toLowerCase()} photo`} onPress={() => void take()} loading={busy} disabled={busy} />
      </>
    );

  return (
    <View style={styles.card}>
      <View style={styles.row}>
        <Ionicons name="camera" size={20} color={Colors.brand700} />
        <Text style={styles.title}>Fleet job{proof.fleet_name ? `: ${proof.fleet_name}` : ""}</Text>
      </View>
      {!proof.override_at ? <ProofSteps proof={proof} /> : null}
      {body}
      {last ? (
        <View style={styles.row} accessibilityLiveRegion="polite">
          <Ionicons name={last.ok ? "checkmark-circle" : "close-circle"} size={18} color={last.ok ? Colors.success : Colors.error} />
          <Text style={[styles.body, { color: last.ok ? Colors.success : Colors.error }]}>{last.text}</Text>
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  card: { backgroundColor: Colors.surfaceWhite, borderRadius: Radius.lg, padding: Spacing.base, gap: Spacing.sm, borderWidth: 2, borderColor: Colors.brand700, marginBottom: Spacing.md },
  row: { flexDirection: "row", alignItems: "center", gap: Spacing.sm },
  steps: { flexDirection: "row", gap: Spacing.base, flexWrap: "wrap" },
  step: { flexDirection: "row", alignItems: "center", gap: Spacing.xs, minHeight: 32 },
  title: { fontFamily: Typography.fontFamily.semiBold, fontSize: 16, color: Colors.textPrimary, flex: 1 },
  body: { fontFamily: Typography.fontFamily.medium, fontSize: 15, color: Colors.textPrimary, flexShrink: 1 },
  muted: { fontFamily: Typography.fontFamily.regular, fontSize: 15, color: Colors.textSecondary, lineHeight: 21 },
});
