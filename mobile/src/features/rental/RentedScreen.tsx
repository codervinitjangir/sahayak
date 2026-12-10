// Rented vehicle (ADR-068, HANDOFF §34). For someone who rented a bike or car from a shop
// that is not on Sahayak: note the shop, check the vehicle at pick-up (four photos and a short
// checklist), get breakdown help and tell the shop, keep the bills, check it again at return.
// A shop that uses Sahayak has the fleet path instead (join code, two-phone hand-over).
// Camera only, never the gallery: the server stamps the time a photo arrived.
import React, { useCallback, useEffect, useRef, useState } from "react";
import { View, Text, ScrollView, Pressable, StyleSheet, TextInput, Linking, RefreshControl, Share, Modal, Image, ActivityIndicator } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import * as ImagePicker from "expo-image-picker";
import { useFocusEffect, useNavigation, useRoute } from "@react-navigation/native";
import type { NativeStackNavigationProp } from "@react-navigation/native-stack";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Colors, Radius, Spacing, Typography } from "../../constants/theme";
import type { OwnerStackParamList } from "../../types";
import ScreenHero from "../../components/ui/ScreenHero";
import Card from "../../components/ui/Card";
import Button from "../../components/ui/Button";
import { Chip, EmptyState, ErrorState, ListRow, Skeleton } from "../../components/ui/kit";
import { showDialog } from "../../components/ui/AppDialog";
import { trackingUrl } from "../../components/ui/SafetyActions";
import FleetModal from "../account/FleetModal";
import AddVehicleModal from "../account/AddVehicleModal";
import { fleetApi } from "../../services/api/fleet";
import { jobsApi } from "../../services/api/jobs";
import { useMyJobs, useMyVehicles, isActiveStatus, formatWhen } from "../shared/ownerData";
import { RENTAL_KEYS, useActiveRental } from "./useRental";
import {
  rentalsApi, rentalErrorText, isRentalsOff, PHOTO_SLOTS, SIDE_LABEL, STAGE_LABEL, itemLabel, RETURN_CHOICES,
  returnByFromHours, returnText, formatShopPhone, cleanPhoneInput, shopMessage, whatsAppLink, telLink, money, nextStep,
  type Rental, type RentalStage, type RentalSide, type ItemState, type RentalCheck,
} from "../../services/api/rentals";

type Nav = NativeStackNavigationProp<OwnerStackParamList>;
const LEVELS: { label: string; pct: number }[] = [
  { label: "Empty", pct: 0 }, { label: "¼", pct: 25 }, { label: "½", pct: 50 }, { label: "¾", pct: 75 }, { label: "Full", pct: 100 },
];

export default function RentedScreen() {
  const navigation = useNavigation<Nav>();
  const route = useRoute<any>();
  const rentalId: string | undefined = route.params?.rentalId;
  const active = useActiveRental();
  const one = useQuery({ queryKey: ["rentals", rentalId], queryFn: () => rentalsApi.get(rentalId!), enabled: !!rentalId, retry: false });
  const q = rentalId ? one : active;
  const rental = rentalId ? one.data : active.data;
  // Coming back from the help flow must show the new bill at once, not at the next 60 s poll.
  const refetch = q.refetch;
  const firstFocus = useRef(true);
  useFocusEffect(useCallback(() => {
    if (firstFocus.current) { firstFocus.current = false; return; }
    void refetch();
  }, [refetch]));

  return (
    <View style={styles.root}>
      <ScreenHero title="Rented vehicle" subtitle="Your record of a bike or car you rented"
        left={{ icon: "chevron-back", onPress: () => navigation.goBack(), label: "Back" }} />
      {q.isLoading ? (
        <View style={styles.pad}><Skeleton height={120} /></View>
      ) : q.isError && isRentalsOff(q.error) ? (
        <View style={styles.pad}><EmptyState icon="key-outline" title="Not available yet" message="Rented vehicles are not switched on yet." /></View>
      ) : q.isError ? (
        <View style={styles.pad}><ErrorState message={rentalErrorText(q.error)} onRetry={() => void q.refetch()} /></View>
      ) : rental ? (
        <RentalView rental={rental} refreshing={q.isRefetching} onRefresh={() => void q.refetch()} />
      ) : (
        <StartView />
      )}
    </View>
  );
}

// ─── No rental yet ───────────────────────────────────────────────────────────────

function StartView() {
  const qc = useQueryClient();
  const navigation = useNavigation<Nav>();
  const vehicles = useMyVehicles();
  const fleet = useQuery({ queryKey: ["fleet", "me"], queryFn: fleetApi.me, retry: false });
  const history = useQuery({ queryKey: RENTAL_KEYS.list, queryFn: () => rentalsApi.list(20), retry: false });
  const [mode, setMode] = useState<"choose" | "form">("choose");
  const [fleetOpen, setFleetOpen] = useState(false);
  const [addOpen, setAddOpen] = useState(false);
  const [vehicleId, setVehicleId] = useState<string | null>(null);
  const [shop, setShop] = useState("");
  const [phone, setPhone] = useState("");
  const [hours, setHours] = useState<number | null>(24);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const list = vehicles.data ?? [];

  const start = async () => {
    setError(null);
    if (!vehicleId) return setError("Pick the rented vehicle.");
    if (shop.trim().length < 2) return setError("Write the shop's name.");
    const p = cleanPhoneInput(phone);
    if (p === "invalid") return setError("The shop's number should be a 10-digit mobile number.");
    setBusy(true);
    try {
      await rentalsApi.start({ vehicle_id: vehicleId, shop_name: shop.trim(), shop_phone: p, return_by: returnByFromHours(hours) });
      await qc.invalidateQueries({ queryKey: ["rentals"] });
    } catch (e) {
      setError(rentalErrorText(e));
    } finally {
      setBusy(false);
    }
  };

  const past = (history.data ?? []).filter((r) => r.state === "ended");

  return (
    <ScrollView contentContainerStyle={styles.content}>
      {mode === "choose" ? (
        <>
          <Text style={styles.lead}>Rented a scooter, bike or car? Keep a record so a breakdown or a scratch is not argued about later.</Text>
          <Choice icon="storefront-outline" title="The shop is not on Sahayak"
            body="Note the shop, take photos at pick-up, keep your bills, check it again at return."
            onPress={() => setMode("form")} />
          {fleet.data?.enabled ? (
            <Choice icon="qr-code-outline" title="The shop gave me a Sahayak code"
              body="Join the shop's fleet with its code. The shop then sees breakdowns and hand-overs itself."
              onPress={() => setFleetOpen(true)} />
          ) : null}
          {past.length ? (
            <View style={{ gap: Spacing.sm }}>
              <Text style={styles.h3} accessibilityRole="header">Past rentals</Text>
              <Card noPad>
                {past.map((r, i) => (
                  <ListRow key={r.id} icon="key-outline" title={`${r.vehicle_number} · ${r.shop_name}`}
                    subtitle={`${formatWhen(r.starts_at)} to ${formatWhen(r.ended_at)}`} last={i === past.length - 1}
                    onPress={() => navigation.push("Rented", { rentalId: r.id })} />
                ))}
              </Card>
            </View>
          ) : null}
        </>
      ) : (
        <Card style={{ gap: Spacing.md }}>
          <Text style={styles.h3} accessibilityRole="header">Start a rental</Text>
          <Text style={styles.label}>Which vehicle did you rent?</Text>
          {vehicles.isLoading ? <Skeleton height={44} /> : vehicles.isError ? (
            <ErrorState message="We could not load your vehicles." onRetry={() => void vehicles.refetch()} />
          ) : (
            <View style={styles.chips}>
              {list.map((v) => (
                <Chip key={v.id} label={`${v.vehicle_number}`} icon={v.vehicle_type === "two_wheeler" ? "bicycle-outline" : "car-outline"}
                  selected={vehicleId === v.id} onPress={() => setVehicleId(v.id)} />
              ))}
              <Chip label="Add the rented vehicle" icon="add" onPress={() => setAddOpen(true)} />
            </View>
          )}
          <Text style={styles.label}>Shop name</Text>
          <TextInput value={shop} onChangeText={setShop} placeholder="e.g. Ravi Bike Rentals" maxLength={80}
            style={styles.input} accessibilityLabel="Shop name" placeholderTextColor={Colors.textMuted} />
          <Text style={styles.label}>Shop's mobile number (optional)</Text>
          <TextInput value={phone} onChangeText={setPhone} placeholder="98765 43210" keyboardType="phone-pad" maxLength={16}
            style={styles.input} accessibilityLabel="Shop's mobile number" placeholderTextColor={Colors.textMuted} />
          <Text style={styles.label}>When must you return it?</Text>
          <View style={styles.chips}>
            {RETURN_CHOICES.map((c) => (
              <Chip key={c.label} label={c.label} selected={hours === c.hours} onPress={() => setHours(c.hours)} />
            ))}
          </View>
          {error ? <Text style={styles.error} accessibilityLiveRegion="polite">{error}</Text> : null}
          <Button label="Start rental" onPress={() => void start()} loading={busy} disabled={busy} fullWidth />
          <Button label="Back" variant="ghost" onPress={() => { setMode("choose"); setError(null); }} fullWidth />
        </Card>
      )}
      <FleetModal visible={fleetOpen} fleet={fleet.data} vehicles={list} onClose={() => setFleetOpen(false)} />
      <AddVehicleModal visible={addOpen} onClose={() => setAddOpen(false)} onAdded={(v) => { setVehicleId(v.id); setAddOpen(false); }} />
    </ScrollView>
  );
}

function Choice({ icon, title, body, onPress }: { icon: React.ComponentProps<typeof Ionicons>["name"]; title: string; body: string; onPress: () => void }) {
  return (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={`${title}. ${body}`}
      style={({ pressed }) => [styles.choice, pressed && { opacity: 0.85 }]}>
      <View style={styles.choiceIcon}><Ionicons name={icon} size={24} color={Colors.brand700} /></View>
      <View style={{ flex: 1, gap: 2 }}>
        <Text style={styles.choiceTitle}>{title}</Text>
        <Text style={styles.muted}>{body}</Text>
      </View>
      <Ionicons name="chevron-forward" size={18} color={Colors.textMuted} />
    </Pressable>
  );
}

// ─── A rental ──────────────────────────────────────────────────────────────────

function RentalView({ rental: r, refreshing, onRefresh }: { rental: Rental; refreshing: boolean; onRefresh: () => void }) {
  const qc = useQueryClient();
  const navigation = useNavigation<Nav>();
  const jobs = useMyJobs();
  const [, tick] = useState(0);
  const [busy, setBusy] = useState(false);
  const step = nextStep(r);
  const live = r.state === "active";
  const liveJob = live ? jobs.data?.find((j) => isActiveStatus(j.status) && (j.vehicle_id === r.vehicle_id || j.vehicle_number === r.vehicle_number)) : undefined;
  const due = live ? returnText(r.return_by) : null;

  useEffect(() => {
    if (!live || !r.return_by) return;
    const t = setInterval(() => tick((n) => n + 1), 30_000);
    return () => clearInterval(t);
  }, [live, r.return_by]);

  const changed = (next: Rental) => {
    qc.setQueryData(["rentals", r.id], next);
    if (next.state === "active") qc.setQueryData(RENTAL_KEYS.active, next);
    void qc.invalidateQueries({ queryKey: ["rentals"] });
  };

  const end = () => {
    const warn = r.checks.return?.state !== "done"
      ? "You have not done the return check. Without it there is no record of how you gave the vehicle back."
      : "The rental moves to Past rentals. You can still mark bills as paid back.";
    showDialog("End this rental?", warn, [
      { text: "Not yet", style: "cancel" },
      {
        text: "End rental", style: "destructive", onPress: async () => {
          setBusy(true);
          try { changed(await rentalsApi.end(r.id)); } catch (e) { showDialog("Could not end it", rentalErrorText(e)); } finally { setBusy(false); }
        },
      },
    ]);
  };

  const tellShop = async () => {
    let url: string | null = null;
    if (liveJob) {
      try {
        const j = await jobsApi.getJob(liveJob.id);
        if (j.share_token) url = trackingUrl(j.id, j.share_token);
      } catch { /* the message still goes, without the link */ }
    }
    const text = shopMessage(r, url, !!liveJob);
    if (r.shop_phone) {
      try { await Linking.openURL(whatsAppLink(r.shop_phone, text)); return; } catch { /* no WhatsApp: share sheet */ }
    }
    await Share.share({ message: text });
  };

  return (
    <ScrollView contentContainerStyle={styles.content}
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={Colors.brand700} />}>
      <Card style={{ gap: Spacing.sm }}>
        <View style={styles.row}>
          <Ionicons name="key-outline" size={22} color={Colors.brand700} />
          <Text style={styles.h3} accessibilityRole="header">{r.vehicle_number}</Text>
          <View style={[styles.pill, { backgroundColor: !live ? Colors.borderLight : r.overdue ? Colors.errorLight : Colors.successLight }]}>
            <Text style={[styles.pillText, { color: !live ? Colors.textSecondary : r.overdue ? Colors.error : Colors.success }]}>
              {!live ? "Ended" : r.overdue ? "Overdue" : "Active"}
            </Text>
          </View>
        </View>
        <Text style={styles.body}>{r.shop_name}{r.shop_phone ? ` · ${formatShopPhone(r.shop_phone)}` : ""}</Text>
        <Text style={styles.muted}>Started {formatWhen(r.starts_at)}{r.ended_at ? ` · ended ${formatWhen(r.ended_at)}` : ""}</Text>
        {due ? <Text style={[styles.due, r.overdue && { color: Colors.error }]}>{due}</Text> : null}
        {live && r.shop_phone ? (
          <View style={styles.actions}>
            <Button label="Call shop" variant="ghost" size="md" icon={<Ionicons name="call-outline" size={18} color={Colors.brand700} />}
              accessibilityLabel={`Call ${r.shop_name}`} onPress={() => void Linking.openURL(telLink(r.shop_phone!))} />
            <Button label="Message shop" variant="ghost" size="md" icon={<Ionicons name="logo-whatsapp" size={18} color={Colors.brand700} />}
              accessibilityLabel={`Message ${r.shop_name} on WhatsApp`} onPress={() => void tellShop()} />
          </View>
        ) : null}
      </Card>

      {live ? (
        <Card style={{ gap: Spacing.sm }} bg={Colors.brand700Muted}>
          <Text style={styles.h4}>{liveJob ? "Help is on the way" : "Broke down?"}</Text>
          <Text style={styles.muted}>
            {liveJob ? "Tell the rental shop: they get a live link to follow the help."
              : "Book help for this vehicle. Keep the bill: it shows below, and you can ask the shop to pay it back."}
          </Text>
          {liveJob ? (
            <>
              <Button label="Tell the rental shop" onPress={() => void tellShop()} fullWidth />
              <Button label="Open the request" variant="ghost" onPress={() => navigation.navigate("OwnerFlow", { jobId: liveJob.id })} fullWidth />
            </>
          ) : (
            <Button label="Get breakdown help" variant="emergency" fullWidth
              onPress={() => navigation.navigate("OwnerFlow", { initialStep: "service_select", vehicleId: r.vehicle_id ?? undefined })} />
          )}
        </Card>
      ) : null}

      <CheckCard rental={r} stage="pickup" onChange={changed} highlight={step === "pickup"} />

      {r.bills.length ? <Bills rental={r} onChange={changed} /> : null}

      {(r.checks.pickup?.state === "done" || r.checks.return || !live) ? (
        <CheckCard rental={r} stage="return" onChange={changed} highlight={step === "return" || step === "riding"} />
      ) : (
        <Card><Text style={styles.muted}>Return check: do it when you give the vehicle back. It opens after the pick-up check.</Text></Card>
      )}

      {r.comparison ? <Comparison rental={r} /> : null}

      {live ? <Button label="End rental" variant={step === "end" ? "primary" : "ghost"} onPress={end} loading={busy} disabled={busy} fullWidth /> : null}
    </ScrollView>
  );
}

// ─── One check: four photos, the checklist, readings ─────────────────────────────

function CheckCard({ rental: r, stage, onChange, highlight }: { rental: Rental; stage: RentalStage; onChange: (r: Rental) => void; highlight: boolean }) {
  const check: RentalCheck | null = r.checks[stage];
  const done = check?.state === "done";
  const locked = done || r.state !== "active" || (stage === "pickup" && r.checks.return?.state === "done");
  const [items, setItems] = useState<Record<string, ItemState>>(() => Object.fromEntries(r.check_items.map((k) => [k, "ok"])));
  const [level, setLevel] = useState<number | null>(null);
  const [odo, setOdo] = useState("");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState<RentalSide | "submit" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const photos = new Map((check?.photos ?? []).map((p) => [p.side, p]));
  const warnings = (check?.photos ?? []).flatMap((p) => p.warnings.map((w) => `${SIDE_LABEL[p.side]}: ${w}`));

  const take = async (side: RentalSide) => {
    setError(null);
    const perm = await ImagePicker.requestCameraPermissionsAsync();
    if (!perm.granted) return setError("Camera permission is needed for the check photos.");
    const picked = await ImagePicker.launchCameraAsync({ mediaTypes: ["images"], quality: 0.8, allowsEditing: false, exif: false });
    if (picked.canceled || !picked.assets?.[0]) return;
    setBusy(side);
    try { onChange(await rentalsApi.sendPhoto(r.id, stage, side, picked.assets[0].uri)); } catch (e) { setError(rentalErrorText(e)); } finally { setBusy(null); }
  };

  const [viewing, setViewing] = useState<{ side: RentalSide; url: string | null } | null>(null);
  // Shown inside the app: the signed storage link is never put in front of the user.
  const view = async (side: RentalSide) => {
    setError(null);
    setViewing({ side, url: null });
    try { setViewing({ side, url: await rentalsApi.photoUrl(r.id, stage, side) }); } catch (e) { setViewing(null); setError(rentalErrorText(e)); }
  };
  const typedKm = odo.trim();
  const missing = (check?.missing_sides.length ?? 4) + (typedKm && !photos.has("odometer") ? 1 : 0);

  const submit = async () => {
    setError(null);
    const km = odo.trim();
    if (km && !/^\d+$/.test(km)) return setError("Odometer: whole kilometres, numbers only.");
    setBusy("submit");
    try {
      onChange(await rentalsApi.submit(r.id, stage, { items, level_pct: level, odometer_km: km ? Number(km) : null, note: note.trim() || null }));
    } catch (e) { setError(rentalErrorText(e)); } finally { setBusy(null); }
  };

  const confirmSubmit = () => showDialog(`Save the ${STAGE_LABEL[stage].toLowerCase()}?`,
    "After saving, the photos and answers cannot change. That is what makes them worth showing later.",
    [{ text: "Check again", style: "cancel" }, { text: "Save", onPress: () => void submit() }]);

  return (
    <Card style={highlight && !locked ? { gap: Spacing.md, ...styles.highlight } : { gap: Spacing.md }}>
      <View style={styles.row}>
        <Ionicons name={done ? "checkmark-circle" : "camera-outline"} size={22} color={done ? Colors.success : Colors.brand700} />
        <Text style={styles.h3} accessibilityRole="header">{STAGE_LABEL[stage]}</Text>
        {done ? <Text style={styles.muted}>{formatWhen(check!.done_at)}</Text> : null}
      </View>
      {!done && !locked ? (
        <Text style={styles.muted}>
          {stage === "pickup" ? "Before you ride off, with the shop person there: one photo of each side and one of the odometer, then tick anything already wrong."
            : "When you give it back: the same photos, so the two can be compared."}
        </Text>
      ) : null}
      {!check && locked ? <Text style={styles.muted}>Not done.</Text> : null}

      {check || !locked ? (
        <View style={styles.grid}>
          {PHOTO_SLOTS.map((side) => {
            const p = photos.get(side);
            const canTake = !locked;
            const canView = !!p?.has_photo;
            return (
              <Pressable key={side} disabled={busy !== null || (!canTake && !canView)}
                onPress={() => (canTake ? void take(side) : void view(side))}
                accessibilityRole="button"
                accessibilityLabel={`${SIDE_LABEL[side]}: ${p ? (canTake ? "taken, tap to take again" : "tap to view") : canTake ? "take photo" : "no photo"}`}
                style={({ pressed }) => [styles.tile, p && styles.tileDone, pressed && { opacity: 0.8 }]}>
                <Ionicons name={busy === side ? "hourglass-outline" : p ? "checkmark-circle" : "camera-outline"} size={26}
                  color={p ? Colors.success : Colors.brand700} />
                <Text style={styles.tileText}>{SIDE_LABEL[side]}</Text>
                <Text style={styles.tileSub}>{busy === side ? "Sending…" : p ? (canTake ? "Retake" : canView ? "View" : "Deleted") : canTake ? (side === "odometer" ? "Needed with a reading" : "Take photo") : "None"}</Text>
              </Pressable>
            );
          })}
        </View>
      ) : null}
      {warnings.map((w) => <Text key={w} style={styles.warn}>{w}</Text>)}

      {done ? <DoneSummary check={check!} /> : !locked ? (
        <>
          <Text style={styles.label}>{stage === "pickup" ? "Anything already wrong?" : "Anything wrong now?"}</Text>
          {r.check_items.map((k) => (
            <View key={k} style={styles.itemRow}>
              <Text style={[styles.body, { flex: 1 }]}>{itemLabel(k)}</Text>
              <Chip label="OK" selected={items[k] === "ok"} onPress={() => setItems({ ...items, [k]: "ok" })} />
              <Chip label="Problem" selected={items[k] === "problem"} onPress={() => setItems({ ...items, [k]: "problem" })} />
            </View>
          ))}
          <Text style={styles.label}>Fuel or charge (optional)</Text>
          <View style={styles.chips}>
            {LEVELS.map((l) => <Chip key={l.pct} label={l.label} selected={level === l.pct} onPress={() => setLevel(level === l.pct ? null : l.pct)} />)}
          </View>
          <Text style={styles.label}>Odometer, km (optional, with the odometer photo)</Text>
          <TextInput value={odo} onChangeText={setOdo} keyboardType="number-pad" maxLength={7} placeholder="12000" style={styles.input}
            accessibilityLabel="Odometer in kilometres" placeholderTextColor={Colors.textMuted} />
          <Text style={styles.label}>Note (optional)</Text>
          <TextInput value={note} onChangeText={setNote} maxLength={300} placeholder="e.g. scratch on the left mirror" style={styles.input}
            accessibilityLabel="Note" placeholderTextColor={Colors.textMuted} />
          <Button label={missing === 0 ? `Save ${STAGE_LABEL[stage].toLowerCase()}` : `Take ${missing} more photo${missing === 1 ? "" : "s"} first`}
            onPress={confirmSubmit} loading={busy === "submit"} disabled={busy !== null || missing !== 0} fullWidth />
        </>
      ) : null}
      {error ? <Text style={styles.error} accessibilityLiveRegion="polite">{error}</Text> : null}
      <Modal visible={!!viewing} transparent animationType="fade" onRequestClose={() => setViewing(null)}>
        <View style={styles.viewer}>
          {viewing?.url ? (
            <Image source={{ uri: viewing.url }} style={styles.viewerImg} resizeMode="contain"
              accessibilityLabel={`${STAGE_LABEL[stage]}: ${SIDE_LABEL[viewing.side]} photo`}
              onError={() => { setViewing(null); setError("Could not load the photo. Try again."); }} />
          ) : <ActivityIndicator color="#fff" size="large" />}
          <Text style={styles.viewerCaption}>{viewing ? `${STAGE_LABEL[stage]} · ${SIDE_LABEL[viewing.side]}` : ""}</Text>
          <Pressable onPress={() => setViewing(null)} accessibilityRole="button" accessibilityLabel="Close photo" style={styles.viewerClose} hitSlop={8}>
            <Ionicons name="close" size={28} color="#fff" />
          </Pressable>
        </View>
      </Modal>
    </Card>
  );
}

function DoneSummary({ check }: { check: RentalCheck }) {
  const problems = Object.entries(check.items ?? {}).filter(([, v]) => v === "problem").map(([k]) => itemLabel(k));
  return (
    <View style={{ gap: 4 }}>
      <Text style={styles.body}>{problems.length ? `Problems noted: ${problems.join(", ")}` : "Everything was OK."}</Text>
      {check.odometer_km != null ? <Text style={styles.muted}>Odometer {check.odometer_km.toLocaleString("en-IN")} km</Text> : null}
      {check.level_pct != null ? <Text style={styles.muted}>Fuel or charge {check.level_pct}%</Text> : null}
      {check.note ? <Text style={styles.muted}>Note: {check.note}</Text> : null}
    </View>
  );
}

function Comparison({ rental: r }: { rental: Rental }) {
  const c = r.comparison!;
  return (
    <Card style={{ gap: Spacing.sm }}>
      <Text style={styles.h3} accessibilityRole="header">Pick-up vs return</Text>
      <Text style={[styles.body, c.new_problems.length ? { color: Colors.error } : null]}>
        {c.new_problems.length ? `New since pick-up: ${c.new_problems.map(itemLabel).join(", ")}` : "No new problems since pick-up."}
      </Text>
      {c.fixed.length ? <Text style={styles.muted}>Fine now: {c.fixed.map(itemLabel).join(", ")}</Text> : null}
      {c.km_driven != null ? <Text style={styles.muted}>Driven {c.km_driven.toLocaleString("en-IN")} km</Text> : null}
      {c.level_change != null ? <Text style={styles.muted}>Fuel or charge {c.level_change >= 0 ? "+" : ""}{c.level_change}%</Text> : null}
      <Text style={styles.muted}>This is your own record, not the shop's agreement.</Text>
    </Card>
  );
}

function Bills({ rental: r, onChange }: { rental: Rental; onChange: (r: Rental) => void }) {
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const toggle = async (jobId: string, value: boolean) => {
    setBusy(jobId);
    setError(null);
    try { onChange(await rentalsApi.setReimbursed(r.id, jobId, value)); } catch (e) { setError(rentalErrorText(e)); } finally { setBusy(null); }
  };
  return (
    <Card style={{ gap: Spacing.sm }}>
      <Text style={styles.h3} accessibilityRole="header">Bills during this rental</Text>
      <Text style={styles.muted}>Total {money(r.bills_total)} · shop still owes you {money(r.not_reimbursed_total)}</Text>
      {r.bills.map((b) => (
        <View key={b.job_id} style={styles.billRow}>
          <View style={{ flex: 1 }}>
            <Text style={styles.body}>{b.service_name} · {money(b.price_final)}</Text>
            <Text style={styles.muted}>{formatWhen(b.requested_at)}{b.paid ? " · paid" : ""}</Text>
          </View>
          <Chip label={b.reimbursed_at ? "Paid back" : "Not paid back"} icon={b.reimbursed_at ? "checkmark" : undefined}
            selected={!!b.reimbursed_at} onPress={busy ? undefined : () => void toggle(b.job_id, !b.reimbursed_at)} />
        </View>
      ))}
      {error ? <Text style={styles.error}>{error}</Text> : null}
    </Card>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: Colors.surface },
  pad: { padding: Spacing.screenHorizontal },
  content: { padding: Spacing.screenHorizontal, gap: Spacing.base, paddingBottom: Spacing["3xl"] },
  viewer: { flex: 1, backgroundColor: "rgba(0,0,0,0.94)", alignItems: "center", justifyContent: "center", padding: Spacing.base },
  viewerImg: { width: "100%", height: "80%" },
  viewerCaption: { color: "#fff", fontSize: Typography.fontSize.base, fontFamily: Typography.fontFamily.medium, marginTop: Spacing.md },
  viewerClose: { position: "absolute", top: 48, right: 16, width: 48, height: 48, borderRadius: 24, alignItems: "center", justifyContent: "center", backgroundColor: "rgba(255,255,255,0.15)" },
  lead: { fontSize: Typography.fontSize.md, fontFamily: Typography.fontFamily.medium, color: Colors.textSecondary },
  h3: { fontSize: Typography.fontSize.lg, fontFamily: Typography.fontFamily.bold, color: Colors.textPrimary, flexShrink: 1 },
  h4: { fontSize: Typography.fontSize.md, fontFamily: Typography.fontFamily.bold, color: Colors.textPrimary },
  body: { fontSize: Typography.fontSize.base, fontFamily: Typography.fontFamily.medium, color: Colors.textPrimary, flexShrink: 1 },
  muted: { fontSize: Typography.fontSize.base, fontFamily: Typography.fontFamily.medium, color: Colors.textSecondary, flexShrink: 1 },
  label: { fontSize: Typography.fontSize.sm, fontFamily: Typography.fontFamily.semiBold, color: Colors.textPrimary },
  input: { minHeight: 48, borderWidth: 1, borderColor: Colors.border, borderRadius: Radius.md, paddingHorizontal: Spacing.md, fontSize: 16, fontFamily: Typography.fontFamily.medium, color: Colors.textPrimary, backgroundColor: Colors.surfaceWhite },
  error: { fontFamily: Typography.fontFamily.semiBold, fontSize: 15, color: Colors.error },
  warn: { fontFamily: Typography.fontFamily.semiBold, fontSize: 15, color: Colors.textAmber },
  due: { fontFamily: Typography.fontFamily.bold, fontSize: Typography.fontSize.md, color: Colors.brand700 },
  row: { flexDirection: "row", alignItems: "center", gap: Spacing.sm },
  actions: { flexDirection: "row", flexWrap: "wrap", gap: Spacing.sm },
  chips: { flexDirection: "row", flexWrap: "wrap", gap: Spacing.sm },
  pill: { marginLeft: "auto", paddingHorizontal: Spacing.md, paddingVertical: 4, borderRadius: Radius.full },
  pillText: { fontFamily: Typography.fontFamily.bold, fontSize: Typography.fontSize.sm },
  choice: { flexDirection: "row", alignItems: "center", gap: Spacing.md, padding: Spacing.base, borderRadius: Radius.lg, backgroundColor: Colors.surfaceWhite, borderWidth: 1, borderColor: Colors.border, minHeight: 72 },
  choiceIcon: { width: 48, height: 48, borderRadius: Radius.full, backgroundColor: Colors.brand700Muted, alignItems: "center", justifyContent: "center" },
  choiceTitle: { fontSize: Typography.fontSize.md, fontFamily: Typography.fontFamily.bold, color: Colors.textPrimary },
  grid: { flexDirection: "row", flexWrap: "wrap", gap: Spacing.sm },
  tile: { width: "48%", minHeight: 96, borderRadius: Radius.md, borderWidth: 1, borderStyle: "dashed", borderColor: Colors.border, alignItems: "center", justifyContent: "center", gap: 2, padding: Spacing.sm },
  tileDone: { borderStyle: "solid", borderColor: Colors.success, backgroundColor: Colors.successLight },
  tileText: { fontFamily: Typography.fontFamily.semiBold, fontSize: 15, color: Colors.textPrimary },
  tileSub: { fontFamily: Typography.fontFamily.medium, fontSize: Typography.fontSize.sm, color: Colors.textSecondary },
  itemRow: { flexDirection: "row", alignItems: "center", gap: Spacing.sm },
  billRow: { flexDirection: "row", alignItems: "center", gap: Spacing.sm, paddingVertical: Spacing.xs },
  highlight: { borderWidth: 2, borderColor: Colors.brand700 },
});
