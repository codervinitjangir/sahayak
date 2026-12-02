// Sahayak Proof (ADR-063), rider side: the live code the mechanic must photograph.
// Renders nothing on an ordinary job. An old code is never left on screen: it would
// make the mechanic's photo fail.
import React, { useEffect, useState } from "react";
import { View, Text, Image, StyleSheet } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { useKeepAwake } from "expo-keep-awake";
import { Colors, Radius, Spacing, Typography } from "../../constants/theme";
import { fleetApi, type ProofCode } from "../../services/api/fleet";
import { ProofSteps, useProof } from "../../features/partner/components/PartnerProofCard";

const STAGE = { before: "before", after: "after" } as const;

/** Keeps the screen on only while it is mounted. */
function KeepAwake() {
  useKeepAwake("sahayak-proof-code");
  return null;
}

/** Fetches a fresh code, then again after `refresh_in`; on failure clears it and retries in 5 s.
 *  `fetchCode` lets the rental hand-over reuse the same rules with its own endpoint. */
export function useLiveCode<C extends { qr: string; refresh_in: number } = ProofCode>(
  jobId: string,
  open: boolean,
  stage: string | null | undefined,
  fetchCode: () => Promise<C> = () => fleetApi.proofCode(jobId) as unknown as Promise<C>
) {
  const [code, setCode] = useState<C | null>(null);
  const [error, setError] = useState(false);
  useEffect(() => {
    setCode(null);
    setError(false);
    if (!open) return;
    let alive = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const next = async () => {
      let wait = 5;
      try {
        const c = await fetchCode();
        if (!alive) return;
        setCode(c);
        setError(false);
        wait = c.refresh_in;
      } catch {
        if (!alive) return;
        setCode(null);
        setError(true);
      }
      timer = setTimeout(() => void next(), wait * 1000);
    };
    void next();
    return () => {
      alive = false;
      if (timer) clearTimeout(timer);
    };
  }, [jobId, open, stage]);
  return { code, error };
}

export default function RiderProofCard({ jobId }: { jobId: string }) {
  const q = useProof(jobId);
  const proof = q.data;
  const open = Boolean(proof?.required && proof.can_send_now);
  const stage = proof?.next_stage;
  const { code, error } = useLiveCode(jobId, open, stage);

  if (!proof?.required) return null;
  if (proof.state === "proven") {
    return (
      <View style={styles.row} accessibilityLiveRegion="polite">
        <Ionicons name="shield-checkmark" size={20} color={Colors.success} />
        <Text style={[styles.body, { color: Colors.success }]}>Both photos are done. You can put your phone away.</Text>
      </View>
    );
  }
  if (proof.override_at) return <Text style={styles.muted}>Your manager is continuing without photos.</Text>;

  return (
    <View style={styles.card} accessibilityLabel="Proof code">
      <View style={styles.row}>
        <Ionicons name="qr-code" size={20} color={Colors.brand700} />
        <Text style={styles.title}>Show this to the mechanic</Text>
      </View>
      <ProofSteps proof={proof} />
      {!open ? (
        <Text style={styles.muted}>
          {stage === "after"
            ? "Give your start code first. The code for the after photo appears when work starts."
            : stage === "before"
              ? "Your code appears here when the mechanic is on the way."
              : "Your manager is checking a photo."}
        </Text>
      ) : code ? (
        <View style={styles.codeBox}>
          <KeepAwake />
          <Image
            source={{ uri: code.qr }}
            style={styles.qr}
            resizeMode="contain"
            fadeDuration={0}
            accessibilityLabel={`Live code for the ${STAGE[code.stage]} photo`}
          />
          <Text style={[styles.body, { textAlign: "center" }]}>
            Hold your phone beside the scooter for the {STAGE[code.stage]} photo.
          </Text>
          <Text style={[styles.muted, { textAlign: "center" }]}>फ़ोन को स्कूटर के पास रखें। मैकेनिक को फ़ोटो लेने दें।</Text>
          <Text style={[styles.muted, { textAlign: "center" }]}>
            It changes every 30 seconds. Never send a screenshot of it. Turn the brightness up.
          </Text>
        </View>
      ) : error ? (
        <Text style={styles.error} accessibilityLiveRegion="assertive">
          No connection. Trying again. If it does not come back, call your manager: they can continue without photos.
        </Text>
      ) : (
        <Text style={styles.muted}>Getting your code…</Text>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  card: { backgroundColor: Colors.surfaceWhite, borderRadius: Radius.lg, padding: Spacing.base, gap: Spacing.sm, borderWidth: 2, borderColor: Colors.brand700 },
  row: { flexDirection: "row", alignItems: "center", gap: Spacing.sm },
  title: { fontFamily: Typography.fontFamily.semiBold, fontSize: 16, color: Colors.textPrimary, flex: 1 },
  body: { fontFamily: Typography.fontFamily.medium, fontSize: 15, color: Colors.textPrimary, flexShrink: 1 },
  muted: { fontFamily: Typography.fontFamily.regular, fontSize: 15, color: Colors.textSecondary, lineHeight: 21 },
  error: { fontFamily: Typography.fontFamily.semiBold, fontSize: 15, color: Colors.error },
  codeBox: { alignItems: "center", gap: Spacing.sm, backgroundColor: "#FFFFFF", paddingVertical: Spacing.sm },
  qr: { width: 280, height: 280, backgroundColor: "#FFFFFF" },
});
