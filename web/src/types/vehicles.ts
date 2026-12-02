export type VehicleType = 'two_wheeler' | 'four_wheeler';

export interface Vehicle {
  id: string;
  user_id?: string;
  vehicle_type: VehicleType;
  make: string;
  model: string;
  vehicle_number: string;
  created_at?: string;
  /** Service due (ADR-066, HANDOFF §33). service_due null = not enough numbers. */
  odometer_km?: number | null;
  service_interval_km?: number | null;
  last_service_km?: number | null;
  next_service_km?: number | null;
  service_due?: boolean | null;
}

export interface CreateVehiclePayload {
  vehicle_type: VehicleType;
  make: string;
  model: string;
  vehicle_number: string;
}
