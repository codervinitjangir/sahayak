// Sahayak Fleet (ADR-062), rider side: join with the manager's code, pick the vehicle
// the fleet may see, change it, or leave. A manager opens the fleet desk (FleetManagerScreen);
// starting a fleet is still on the website.
import React, { useEffect, useState } from "react";
import { Modal, View, Text, TextInput, Pressable, StyleSheet, KeyboardAvoidingView, Platform, Linking, ScrollView } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { useQueryClient } from "@tanstack/react-query";
import { useNavigation } from "@react-navigation/native";
import { Colors, Typography, Radius, Spacing } from "../../constants/theme";
import Button from "../../components/ui/Button";
import { showDialog } from "../../components/ui/AppDialog";
import { WEB_URL } from "../../constants";
import { fleetApi, fleetErrorText, type MyFleet } from "../../services/api/fleet";
import type { MobileVehicle } from "../../services/api/vehicles";

export const PRIVACY_LINE =
  "Your manager will see breakdowns of this vehicle only: your name, phone, the address you type, the price and the photos.";

export default function FleetModal({
  visible,
  fleet,
  vehicles,
  onClose,
}: {
  visible: boolean;
  fleet: MyFleet | undefined;
  vehicles: MobileVehicle[];
  onClose: () => void;
}) {
  const qc = useQueryClient();
  const navigation = useNavigation<any>();
  const isManager = fleet?.role === "manager";
  const [code, setCode] = useState("");
  const [vehicleId, setVehicleId] = useState<string | null>(null);
  const [busy, setBusy] = useState<"join" | "vehicle" | "leave" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const member = fleet?.fleet ?? null;

  useEffect(() => {
    if (!visible) return;
    setCode("");
    setError(null);
    setVehicleId(fleet?.vehicle_id ?? vehicles[0]?.id ?? null);
  }, [visible, fleet?.vehicle_id, vehicles]);

  const saved = (next: MyFleet) => qc.setQueryData(["fleet", "me"], next);

  const join = async () => {
    setError(null);
    if (code.replace(/[\s-]/g, "").length < 4) return setError("Type the code your fleet manager gave you.");
    if (!vehicleId) return setError("Add your vehicle first, then join.");
    setBusy("join");
    try {
      saved(await fleetApi.join(code.trim(), vehicleId));
    } catch (e) {
      setError(fleetErrorText(e));
    } finally {
      setBusy(null);
    }
  };

  const changeVehicle = async (id: string) => {
    setVehicleId(id);
    if (!member || id === fleet?.vehicle_id) return;
    setError(null);
    setBusy("vehicle");
    try {
      saved(await fleetApi.setVehicle(id));
    } catch (e) {
      setError(fleetErrorText(e));
      setVehicleId(fleet?.vehicle_id ?? null);
    } finally {
      setBusy(null);
    }
  };

  const leave = () =>
    showDialog("Leave this fleet?", "Your manager will no longer see your breakdowns. You can join again with a code.", [
      { text: "Stay", style: "cancel" },
      {
        text: "Leave fleet",
        style: "destructive",
        onPress: async () => {
          setBusy("leave");
          setError(null);
          try {
            saved(await fleetApi.leave());
          } catch (e) {
            setError(fleetErrorText(e));
          } finally {
            setBusy(null);
          }
        },
      },
    ]);

  return (
    <Modal visible={visible} animationType="slide" transparent onRequestClose={onClose}>
      <KeyboardAvoidingView behavior={Platform.OS === "ios" ? "padding" : undefined} style={styles.scrim}>
        <Pressable style={styles.scrimTap} onPress={onClose} accessibilityLabel="Close" />
        <View style={styles.sheet}>
          <View style={styles.grabber} />
          <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ gap: Spacing.sm }}>
            <Text style={styles.title} accessibilityRole="header">
              {member ? `You ride for ${member.name}` : "Join a fleet"}
            </Text>

            {!member ? (
              <>
                <Text style={styles.label}>Code from your fleet manager</Text>
                <TextInput
                  value={code}
                  onChangeText={setCode}
                  accessibilityLabel="Fleet code"
                  placeholder="e.g. ABCD-1234"
                  placeholderTextColor={Colors.textMuted}
                  autoCapitalize="characters"
                  autoCorrect={false}
                  maxLength={20}
                  style={[styles.input, styles.code]}
                />
              </>
            ) : null}

            <Text style={[styles.label, { marginTop: Spacing.sm }]}>{member ? "Vehicle in this fleet" : "Which vehicle?"}</Text>
            {vehicles.length === 0 ? (
              <Text style={styles.hint}>Add your vehicle in the Garage first.</Text>
            ) : (
              vehicles.map((v) => {
                const on = v.id === vehicleId;
                return (
                  <Pressable
                    key={v.id}
                    onPress={() => void changeVehicle(v.id)}
                    disabled={busy !== null}
                    accessibilityRole="radio"
                    accessibilityState={{ checked: on }}
                    accessibilityLabel={`${v.make} ${v.model} ${v.vehicle_number}`}
                    style={[styles.vehicle, on && styles.vehicleOn]}
                  >
                    <Ionicons name={on ? "radio-button-on" : "radio-button-off"} size={22} color={on ? Colors.brand700 : Colors.textMuted} />
                    <View style={{ flex: 1 }}>
                      <Text style={styles.body}>{v.make} {v.model}</Text>
                      <Text style={styles.hint}>{v.vehicle_number}</Text>
                    </View>
                  </Pressable>
                );
              })
            )}

            <Text style={styles.hint}>{PRIVACY_LINE}</Text>
            {error ? <Text style={styles.error} accessibilityLiveRegion="polite">{error}</Text> : null}

            <View style={{ marginTop: Spacing.md, gap: Spacing.sm }}>
              {isManager ? (
                <Button label="Open fleet desk" onPress={() => { onClose(); navigation.navigate("FleetManager"); }}
                  icon={<Ionicons name="speedometer-outline" size={18} color={Colors.onPrimary} />} />
              ) : null}
              {member ? (
                <Button label="Leave fleet" variant="outline" onPress={leave} loading={busy === "leave"} disabled={busy !== null} />
              ) : (
                <Button label="Join fleet" onPress={() => void join()} loading={busy === "join"} disabled={busy !== null} />
              )}
              {WEB_URL && !isManager ? (
                <Button
                  label="Manage your fleet on the website"
                  variant="ghost"
                  onPress={() => void Linking.openURL(`${WEB_URL}/owner/fleet`)}
                />
              ) : null}
              <Button label="Close" variant="ghost" onPress={onClose} disabled={busy !== null} />
            </View>
          </ScrollView>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  scrim: { flex: 1, justifyContent: "flex-end", backgroundColor: Colors.overlay },
  scrimTap: { flex: 1 },
  sheet: {
    backgroundColor: Colors.surfaceWhite,
    borderTopLeftRadius: Radius["2xl"],
    borderTopRightRadius: Radius["2xl"],
    paddingHorizontal: Spacing.lg,
    paddingTop: Spacing.sm,
    paddingBottom: Spacing.xl,
    maxHeight: "90%",
  },
  grabber: { alignSelf: "center", width: 40, height: 4, borderRadius: 2, backgroundColor: Colors.border, marginBottom: Spacing.md },
  title: { fontSize: Typography.fontSize["2xl"], fontFamily: Typography.fontFamily.bold, color: Colors.textPrimary, marginBottom: Spacing.sm },
  label: { fontSize: Typography.fontSize.sm, fontFamily: Typography.fontFamily.semiBold, color: Colors.textSecondary },
  input: {
    minHeight: 52, borderWidth: 1, borderColor: Colors.border, borderRadius: Radius.md, paddingHorizontal: 14,
    fontSize: Typography.fontSize.md, fontFamily: Typography.fontFamily.regular, color: Colors.textPrimary, backgroundColor: Colors.surfaceWhite,
  },
  code: { fontFamily: Typography.fontFamily.semiBold, letterSpacing: 2, fontSize: 20 },
  vehicle: { flexDirection: "row", alignItems: "center", gap: Spacing.sm, minHeight: 56, paddingHorizontal: Spacing.md, borderRadius: Radius.md, borderWidth: 1, borderColor: Colors.border },
  vehicleOn: { borderColor: Colors.brand700, backgroundColor: Colors.brand700Muted },
  body: { fontFamily: Typography.fontFamily.medium, fontSize: 15, color: Colors.textPrimary },
  hint: { fontFamily: Typography.fontFamily.regular, fontSize: 15, color: Colors.textSecondary, lineHeight: 21 },
  error: { fontFamily: Typography.fontFamily.semiBold, fontSize: 15, color: Colors.error },
});
