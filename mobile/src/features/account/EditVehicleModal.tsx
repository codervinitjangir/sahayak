// Edit a saved vehicle (PATCH /vehicles/{id}): make, model, number plate, and the two
// optional service fields (UI-PLAN-NEXT U3). The server decides "service due".
import React, { useEffect, useState } from "react";
import { Modal, View, Text, TextInput, Pressable, StyleSheet, KeyboardAvoidingView, Platform, ScrollView } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useQueryClient } from "@tanstack/react-query";
import { Colors, Radius, Spacing, Typography } from "../../constants/theme";
import Button from "../../components/ui/Button";
import BrandLogo from "../../components/brand/BrandLogo";
import { vehiclesApi, type MobileVehicle, type UpdateVehiclePayload } from "../../services/api/vehicles";
import { validateService } from "../../services/api/vehicleHistory";
import { QK } from "../shared/ownerData";

export default function EditVehicleModal({ vehicle, onClose }: { vehicle: MobileVehicle | null; onClose: () => void }) {
  const insets = useSafeAreaInsets();
  const qc = useQueryClient();
  const [make, setMake] = useState("");
  const [model, setModel] = useState("");
  const [plate, setPlate] = useState("");
  const [odometer, setOdometer] = useState("");
  const [interval, setIntervalKm] = useState("");
  const [fieldErr, setFieldErr] = useState<{ odometer?: string; interval?: string }>({});
  const [busy, setBusy] = useState<"save" | "serviced" | null>(null);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    if (vehicle) {
      setMake(vehicle.make);
      setModel(vehicle.model);
      setPlate(vehicle.vehicle_number);
      setOdometer(vehicle.odometer_km != null ? String(vehicle.odometer_km) : "");
      setIntervalKm(vehicle.service_interval_km != null ? String(vehicle.service_interval_km) : "");
      setFieldErr({});
      setErr(null);
    }
  }, [vehicle]);

  /** markServiced: "Mark serviced" sends the reading as last_service_km (ADR-066). */
  const save = async (markServiced = false) => {
    if (!vehicle) return;
    const found = validateService(odometer, interval, vehicle.odometer_km ?? null);
    setFieldErr(found);
    if (found.odometer || found.interval) return;
    const payload: UpdateVehiclePayload = {};
    if (make.trim() && make.trim() !== vehicle.make) payload.make = make.trim();
    if (model.trim() && model.trim() !== vehicle.model) payload.model = model.trim();
    const p = plate.trim().toUpperCase();
    if (p && p !== vehicle.vehicle_number) payload.vehicle_number = p;
    const odo = odometer.trim();
    if (odo && Number(odo) !== (vehicle.odometer_km ?? null)) payload.odometer_km = Number(odo);
    const nextInterval = interval.trim() ? Number(interval.trim()) : null;
    if (nextInterval !== (vehicle.service_interval_km ?? null)) payload.service_interval_km = nextInterval;
    if (markServiced) {
      const at = odo ? Number(odo) : vehicle.odometer_km ?? null;
      if (at == null) return setFieldErr({ odometer: "Enter the odometer reading first." });
      payload.last_service_km = at;
    }
    if (Object.keys(payload).length === 0) return onClose();
    setBusy(markServiced ? "serviced" : "save");
    setErr(null);
    try {
      await vehiclesApi.updateVehicle(vehicle.id, payload);
      await qc.invalidateQueries({ queryKey: QK.vehicles });
      onClose();
    } catch (e: any) {
      const code = e?.response?.data?.error?.code;
      setErr(
        code === "ODOMETER_WENT_DOWN" ? "The reading cannot go below the last one saved."
          : code === "DUPLICATE_VEHICLE" || e?.response?.status === 409 ? "That number plate is already saved."
          : "Could not save. Check the details and try again."
      );
    } finally {
      setBusy(null);
    }
  };

  return (
    <Modal visible={Boolean(vehicle)} transparent animationType="slide" onRequestClose={onClose}>
      <KeyboardAvoidingView behavior={Platform.OS === "ios" ? "padding" : undefined} style={{ flex: 1 }}>
        <Pressable style={styles.scrim} onPress={onClose} accessibilityLabel="Close" />
        <View style={[styles.sheet, { paddingBottom: insets.bottom + Spacing.lg }]}>
          <View style={styles.grabber} />
          <View style={styles.head}>
            <BrandLogo make={make} size={48} />
            <Text style={styles.title}>Edit vehicle</Text>
            <Pressable onPress={onClose} accessibilityRole="button" accessibilityLabel="Close" style={styles.close}>
              <Ionicons name="close" size={24} color={Colors.textPrimary} />
            </Pressable>
          </View>
          <ScrollView contentContainerStyle={{ gap: Spacing.base }} keyboardShouldPersistTaps="handled" style={{ maxHeight: 460 }}>
          <Field label="Brand" value={make} onChange={setMake} />
          <Field label="Model" value={model} onChange={setModel} />
          <Field label="Number plate" value={plate} onChange={(t) => setPlate(t.toUpperCase())} caps />
          <Text style={styles.section} accessibilityRole="header">Service reminder (optional)</Text>
          <Field label="Odometer (km)" value={odometer} onChange={setOdometer} numeric error={fieldErr.odometer} />
          <Field label="Service every … km" value={interval} onChange={setIntervalKm} numeric placeholder="e.g. 3000"
            hint="Between 500 and 20,000 km. Leave empty to switch the reminder off." error={fieldErr.interval} />
          {vehicle && (vehicle.last_service_km != null || vehicle.next_service_km != null) ? (
            <Text style={styles.hint}>
              {[
                vehicle.last_service_km != null ? `Last serviced at ${vehicle.last_service_km.toLocaleString("en-IN")} km` : null,
                vehicle.next_service_km != null ? `Next service at ${vehicle.next_service_km.toLocaleString("en-IN")} km` : null,
              ].filter(Boolean).join(" · ")}
            </Text>
          ) : null}
          <Button label="Mark serviced" variant="outline" size="md" onPress={() => void save(true)} loading={busy === "serviced"} disabled={busy !== null}
            accessibilityLabel="Mark serviced at this odometer reading" />
          </ScrollView>
          {err ? <Text style={styles.err} accessibilityRole="alert">{err}</Text> : null}
          <Button label="Save changes" onPress={() => void save()} loading={busy === "save"} disabled={busy !== null} fullWidth />
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

function Field({ label, value, onChange, caps, numeric, placeholder, hint, error }: {
  label: string; value: string; onChange: (t: string) => void; caps?: boolean;
  numeric?: boolean; placeholder?: string; hint?: string; error?: string;
}) {
  return (
    <View style={{ gap: 6 }}>
      <Text style={styles.label}>{label}</Text>
      <TextInput
        value={value}
        onChangeText={onChange}
        autoCapitalize={caps ? "characters" : numeric ? "none" : "words"}
        keyboardType={numeric ? "number-pad" : "default"}
        maxLength={caps ? 32 : numeric ? 7 : 50}
        placeholder={placeholder}
        placeholderTextColor={Colors.textMuted}
        style={[styles.input, caps && { letterSpacing: 2, fontFamily: Typography.fontFamily.bold }, error ? { borderColor: Colors.error } : null]}
        accessibilityLabel={label}
        accessibilityHint={error ?? hint}
      />
      {error ? <Text style={styles.err} accessibilityRole="alert">{error}</Text> : hint ? <Text style={styles.hint}>{hint}</Text> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  scrim: { flex: 1, backgroundColor: Colors.overlay },
  sheet: { backgroundColor: Colors.surfaceWhite, borderTopLeftRadius: Radius["2xl"], borderTopRightRadius: Radius["2xl"], paddingHorizontal: Spacing.screenHorizontal, paddingTop: Spacing.sm, gap: Spacing.base },
  grabber: { alignSelf: "center", width: 40, height: 4, borderRadius: 2, backgroundColor: Colors.border },
  head: { flexDirection: "row", alignItems: "center", gap: Spacing.md },
  close: { width: 48, height: 48, alignItems: "center", justifyContent: "center" },
  title: { flex: 1, fontSize: Typography.fontSize["2xl"], fontFamily: Typography.fontFamily.bold, color: Colors.textPrimary },
  label: { fontSize: Typography.fontSize.sm, fontFamily: Typography.fontFamily.semiBold, color: Colors.textSecondary },
  input: { minHeight: 52, borderRadius: Radius.xl, borderWidth: 1, borderColor: Colors.border, paddingHorizontal: Spacing.base, fontSize: Typography.fontSize.md, fontFamily: Typography.fontFamily.medium, color: Colors.textPrimary },
  section: { fontSize: Typography.fontSize.md, fontFamily: Typography.fontFamily.semiBold, color: Colors.textPrimary, marginTop: Spacing.sm },
  hint: { fontSize: Typography.fontSize.xs, fontFamily: Typography.fontFamily.medium, color: Colors.textMuted },
  err: { color: Colors.emergency, fontSize: Typography.fontSize.sm, fontFamily: Typography.fontFamily.medium },
});
