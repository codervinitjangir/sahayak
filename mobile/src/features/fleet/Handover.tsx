// Rental hand-over (U2, ADR-067, HANDOFF §33). The manager's photo must contain the rider's
// live code, at hand-out and at return. The server decides whether a photo counts; the phone
// only shows its answer. Camera only, never the gallery. No code is kept on screen after a
// failed refresh (useLiveCode clears it).
import React, { useEffect, useState } from "react";
import { View, Text, TextInput, Image, StyleSheet } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import * as ImagePicker from "expo-image-picker";
import { useKeepAwake } from "expo-keep-awake";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Colors, Radius, Spacing, Typography } from "../../constants/theme";
import Card from "../../components/ui/Card";
import Button from "../../components/ui/Button";
import { showDialog } from "../../components/ui/AppDialog";
import { useLiveCode } from "../../components/ui/RiderProofCard";
import {
  fleetApi, fleetErrorText, handoverApi,
  type FleetMember, type HandoverDirection, type HandoverItem,
} from "../../services/api/fleet";

const DIR = { out: "Hand out", in: "Take back" } as const;
/** The manager is the one reading this, so "call the fleet manager" would be wrong here. */
const handoverErrorText = (e: unknown) =>
  (e as any)?.response?.data?.error?.code === "PROOF_TOO_MANY_TRIES" || (e as any)?.code === "PROOF_TOO_MANY_TRIES"
    ? "Too many tries. Cancel this hand-over and start again."
    : fleetErrorText(e);
const when = (iso: string | null) =>
  iso ? new Date(iso).toLocaleString("en-IN", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" }) : "—";

/** Every hand-over of the fleet, polled so a sent photo shows at once. Errors (hand-overs off) show nothing. */
export function useHandovers(enabled = true) {
  return useQuery({ queryKey: ["fleet", "handovers"], queryFn: () => handoverApi.list(false), refetchInterval: 5000, retry: false, enabled });
}

/** "Hand out" and "Take back" for one rider with a fleet vehicle and no open hand-over. */
export function HandoverButtons({ member, open, onError }: { member: FleetMember; open?: HandoverItem; onError: (t: string | null) => void }) {
  const qc = useQueryClient();
  const [busy, setBusy] = useState<HandoverDirection | null>(null);
  if (member.role !== "rider" || !member.vehicle_id || open) return null;
  const start = async (direction: HandoverDirection) => {
    setBusy(direction);
    onError(null);
    try {
      await handoverApi.start(member.id, direction);
    } catch (e) {
      onError(fleetErrorText(e));
    } finally {
      setBusy(null);
      void qc.invalidateQueries({ queryKey: ["fleet", "handovers"] });
    }
  };
  return (
    <>
      <Button label="Hand out" variant="ghost" size="md" loading={busy === "out"} disabled={busy !== null}
        accessibilityLabel={`Hand out ${member.vehicle_number ?? "the vehicle"} to ${member.name}`} onPress={() => void start("out")} />
      <Button label="Take back" variant="ghost" size="md" loading={busy === "in"} disabled={busy !== null}
        accessibilityLabel={`Take back ${member.vehicle_number ?? "the vehicle"} from ${member.name}`} onPress={() => void start("in")} />
    </>
  );
}

/** One open hand-over: camera photo with the rider's code in it, optional reading and note, cancel. */
function OpenHandover({ h }: { h: HandoverItem }) {
  const qc = useQueryClient();
  const [odometer, setOdometer] = useState("");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState<"photo" | "cancel" | null>(null);
  const [last, setLast] = useState<{ ok: boolean; text: string; warnings: string[] } | null>(null);
  const refresh = () => void qc.invalidateQueries({ queryKey: ["fleet"] });

  const takePhoto = async () => {
    const km = odometer.trim();
    if (km && !/^\d+$/.test(km)) return setLast({ ok: false, text: "Odometer: whole kilometres, numbers only.", warnings: [] });
    setLast(null);
    const perm = await ImagePicker.requestCameraPermissionsAsync();
    if (!perm.granted) return setLast({ ok: false, text: "Camera permission is needed for the hand-over photo.", warnings: [] });
    const picked = await ImagePicker.launchCameraAsync({ mediaTypes: ["images"], quality: 0.8, allowsEditing: false, exif: false });
    if (picked.canceled || !picked.assets?.[0]) return;
    setBusy("photo");
    try {
      // Sent at once: the code on the rider's phone is short-lived.
      const res = await handoverApi.sendPhoto(h.id, picked.assets[0].uri, km ? Number(km) : null, note.trim() || null);
      setLast({ ok: res.accepted, text: res.message, warnings: res.warnings ?? [] });
    } catch (e) {
      setLast({ ok: false, text: handoverErrorText(e), warnings: [] });
    } finally {
      setBusy(null);
      refresh();
    }
  };

  const cancel = () =>
    showDialog(`Cancel this ${h.direction === "out" ? "hand-out" : "return"}?`, undefined, [
      { text: "Keep it", style: "cancel" },
      {
        text: "Cancel it", style: "destructive", onPress: async () => {
          setBusy("cancel");
          try {
            await handoverApi.cancel(h.id);
          } catch (e) {
            setLast({ ok: false, text: handoverErrorText(e), warnings: [] });
          } finally {
            setBusy(null);
            refresh();
          }
        },
      },
    ]);

  return (
    <View testID="open-handover"><Card style={{ gap: Spacing.sm }}>
      <Text style={styles.strong}>{`${DIR[h.direction]}: ${h.vehicle_number} · ${h.rider_name}`}</Text>
      <Text style={styles.sub}>{`Ask ${h.rider_name} to open Sahayak: their phone shows a live code. Take one photo of the scooter and that code together.`}</Text>
      <Text style={styles.label}>Odometer (km, optional)</Text>
      <TextInput value={odometer} onChangeText={setOdometer} keyboardType="number-pad" style={styles.input}
        accessibilityLabel="Odometer in kilometres, optional" />
      <Text style={styles.label}>Note (optional)</Text>
      <TextInput value={note} onChangeText={setNote} maxLength={200} placeholder="e.g. scratch on left mirror"
        placeholderTextColor={Colors.textSecondary} style={styles.input} accessibilityLabel="Note, optional" />
      <View style={styles.rowWrap}>
        <Button label="Take photo" size="md" loading={busy === "photo"} disabled={busy !== null} onPress={() => void takePhoto()}
          icon={<Ionicons name="camera" size={18} color={Colors.onPrimary} />} />
        <Button label="Cancel" variant="ghost" size="md" loading={busy === "cancel"} disabled={busy !== null} onPress={cancel} />
      </View>
      {h.tries > 0 && !last ? <Text style={styles.sub}>{`${h.tries} ${h.tries === 1 ? "try" : "tries"} so far`}</Text> : null}
      {last ? (
        <View accessibilityLiveRegion="assertive">
          <Text style={[styles.strong, { color: last.ok ? Colors.success : Colors.error }]} accessibilityRole="alert">{last.text}</Text>
          {last.warnings.map((w) => <Text key={w} style={[styles.sub, { color: Colors.warning }]}>{w}</Text>)}
        </View>
      ) : null}
    </Card></View>
  );
}

/** A hand-over photo, fetched with its 60-second link. */
function HandoverPhoto({ h, label }: { h: HandoverItem; label: string }) {
  const [url, setUrl] = useState<string | null | undefined>(undefined);
  useEffect(() => {
    if (!h.has_photo) return setUrl(null);
    let alive = true;
    handoverApi.photoUrl(h.id).then((u) => alive && setUrl(u)).catch(() => alive && setUrl(null));
    return () => { alive = false; };
  }, [h.id, h.has_photo]);
  return (
    <View style={{ flex: 1, gap: 4 }}>
      {url ? (
        <Image source={{ uri: url }} style={styles.pairPhoto} resizeMode="cover" accessibilityLabel={`${label} photo`} />
      ) : (
        <View style={[styles.pairPhoto, styles.center]}>
          <Text style={styles.sub}>{url === null ? "No photo kept" : "Loading…"}</Text>
        </View>
      )}
      <Text style={styles.strong}>{label}</Text>
      <Text style={styles.sub}>{[when(h.done_at), h.odometer_km != null ? `${h.odometer_km.toLocaleString("en-IN")} km` : null, h.note].filter(Boolean).join(" · ")}</Text>
    </View>
  );
}

/** After "Take back": the newest return per vehicle with the hand-out before it. */
export function returnPairs(items: HandoverItem[], max = 3): { out: HandoverItem; in: HandoverItem }[] {
  const done = items.filter((h) => h.state === "done").sort((a, b) => (b.done_at ?? "").localeCompare(a.done_at ?? ""));
  const seen = new Set<string>();
  const pairs: { out: HandoverItem; in: HandoverItem }[] = [];
  for (const back of done) {
    if (back.direction !== "in" || seen.has(back.vehicle_number)) continue;
    const out = done.find((h) => h.direction === "out" && h.vehicle_number === back.vehicle_number && (h.done_at ?? "") <= (back.done_at ?? ""));
    if (!out) continue;
    seen.add(back.vehicle_number);
    pairs.push({ out, in: back });
    if (pairs.length >= max) break;
  }
  return pairs;
}

/** The manager's hand-over desk: open ones first, then the latest returns side by side. */
export function ManagerHandovers({ items }: { items: HandoverItem[] }) {
  const open = items.filter((h) => h.state === "open");
  const pairs = returnPairs(items);
  if (open.length === 0 && pairs.length === 0) return null;
  return (
    <View style={{ gap: Spacing.base }}>
      <Text style={styles.h3} accessibilityRole="header">Hand-overs</Text>
      {open.map((h) => <OpenHandover key={h.id} h={h} />)}
      {pairs.map((p) => (
        <View key={p.in.id} testID="handover-pair"><Card style={{ gap: Spacing.sm }}>
          <Text style={styles.strong}>{`${p.in.vehicle_number} · ${p.in.rider_name}: out and back`}</Text>
          <View style={{ flexDirection: "row", gap: Spacing.sm }}>
            <HandoverPhoto h={p.out} label="Handed out" />
            <HandoverPhoto h={p.in} label="Returned" />
          </View>
        </Card></View>
      ))}
    </View>
  );
}

function KeepAwake() {
  useKeepAwake("sahayak-handover-code");
  return null;
}

function RiderCode({ h }: { h: HandoverItem }) {
  const { code, error } = useLiveCode(h.id, true, h.direction, () => handoverApi.code(h.id));
  return (
    <View style={styles.card} accessibilityLabel="Hand-over code">
      <View style={styles.row}>
        <Ionicons name="qr-code" size={20} color={Colors.brand700} />
        <Text style={styles.title}>{h.direction === "out" ? "Picking up the scooter" : "Returning the scooter"}</Text>
      </View>
      {code ? (
        <View style={styles.codeBox}>
          <KeepAwake />
          <Image source={{ uri: code.qr }} style={styles.qr} resizeMode="contain" fadeDuration={0}
            accessibilityLabel={`Live hand-over code for ${h.vehicle_number}`} />
          <Text style={[styles.body, { textAlign: "center" }]}>Show this to the owner. Hold your phone beside the scooter.</Text>
          <Text style={[styles.sub, { textAlign: "center" }]}>यह मालिक को दिखाएँ। फ़ोन को स्कूटर के पास रखें।</Text>
          <Text style={[styles.sub, { textAlign: "center" }]}>It changes on its own. Never send a screenshot of it. Turn the brightness up.</Text>
        </View>
      ) : error ? (
        <Text style={styles.error} accessibilityLiveRegion="assertive">No connection. Trying again.</Text>
      ) : (
        <Text style={styles.sub}>Getting your code…</Text>
      )}
    </View>
  );
}

/** Rider side: shows a live code while the manager has a hand-over open for them. Nothing otherwise. */
export function RiderHandoverCard() {
  const me = useQuery({ queryKey: ["fleet", "me"], queryFn: fleetApi.me, retry: false });
  const isRider = Boolean(me.data?.enabled && me.data.fleet && me.data.role === "rider");
  const q = useQuery({
    queryKey: ["fleet", "handovers", "mine"],
    queryFn: () => handoverApi.list(true),
    refetchInterval: 5000,
    retry: false,
    enabled: isRider,
  });
  const mine = q.data?.items.find((h) => h.state === "open" && h.can_show_code);
  if (!isRider || !mine) return null;
  return <RiderCode h={mine} />;
}

const styles = StyleSheet.create({
  rowWrap: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: Spacing.sm },
  row: { flexDirection: "row", alignItems: "center", gap: Spacing.sm },
  center: { alignItems: "center", justifyContent: "center" },
  h3: { fontSize: Typography.fontSize.lg, fontFamily: Typography.fontFamily.bold, color: Colors.textPrimary },
  strong: { fontSize: Typography.fontSize.md, fontFamily: Typography.fontFamily.semiBold, color: Colors.textPrimary },
  sub: { fontSize: Typography.fontSize.sm, fontFamily: Typography.fontFamily.medium, color: Colors.textSecondary },
  label: { fontSize: Typography.fontSize.sm, fontFamily: Typography.fontFamily.semiBold, color: Colors.textPrimary },
  input: { minHeight: 48, borderWidth: 1, borderColor: Colors.border, borderRadius: Radius.md, paddingHorizontal: Spacing.md, fontSize: 16, fontFamily: Typography.fontFamily.medium, color: Colors.textPrimary, backgroundColor: Colors.surfaceWhite },
  pairPhoto: { width: "100%", aspectRatio: 3 / 4, borderRadius: Radius.lg, backgroundColor: Colors.borderLight },
  card: { backgroundColor: Colors.surfaceWhite, borderRadius: Radius.lg, padding: Spacing.base, gap: Spacing.sm, borderWidth: 2, borderColor: Colors.brand700 },
  title: { fontFamily: Typography.fontFamily.semiBold, fontSize: 16, color: Colors.textPrimary, flex: 1 },
  body: { fontFamily: Typography.fontFamily.medium, fontSize: 15, color: Colors.textPrimary, flexShrink: 1 },
  error: { fontFamily: Typography.fontFamily.semiBold, fontSize: 15, color: Colors.error },
  codeBox: { alignItems: "center", gap: Spacing.sm, backgroundColor: "#FFFFFF", paddingVertical: Spacing.sm },
  qr: { width: 280, height: 280, backgroundColor: "#FFFFFF" },
});
