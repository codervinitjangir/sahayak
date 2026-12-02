import React, { useState } from 'react';
import { useVehicles } from '../../features/vehicles/hooks';
import { VehicleSelector } from '../../components/VehicleSelector';
import { AddVehicleModal } from '../../components/AddVehicleModal';
import { Link } from 'react-router-dom';
import { Gauge, History } from 'lucide-react';
import { ServiceDueBadge, ServiceSettingsModal } from '../../components/VehicleHistory';
import type { Vehicle } from '../../types/vehicles';

/** The owner's saved vehicles. The vehicle for a job is picked on the request form. */
export const OwnerVehiclesPage: React.FC = () => {
  const { data: vehicles = [], isLoading } = useVehicles();
  const [selectedVehicleId, setSelectedVehicleId] = useState<string | undefined>();
  const [isAddOpen, setIsAddOpen] = useState(false);
  const [serviceFor, setServiceFor] = useState<Vehicle | null>(null);
  const selected = vehicles.find((v) => v.id === (selectedVehicleId ?? vehicles[0]?.id));

  return (
    <div className="w-full max-w-3xl px-4 sm:px-8 py-6">
      <header className="pb-6 mb-6 border-b border-line flex items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl sm:text-3xl tracking-tight">Vehicles</h1>
          <p className="mt-2 text-ink-soft">Saved vehicles make a request faster.</p>
        </div>
        <span className="text-sm text-ink-muted tnum">
          {vehicles.length} {vehicles.length === 1 ? 'vehicle' : 'vehicles'}
        </span>
      </header>

      <VehicleSelector
        vehicles={vehicles}
        selectedVehicleId={selectedVehicleId ?? vehicles[0]?.id}
        onSelectVehicle={(v) => setSelectedVehicleId(v.id)}
        onAddNewVehicle={() => setIsAddOpen(true)}
        isLoading={isLoading}
      />

      {selected && (
        <section aria-label="Selected vehicle" className="mt-6 rounded-card border border-line bg-white p-4 sm:p-5 space-y-3">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <span className="font-semibold tnum">{selected.vehicle_number}</span>
            <span className="text-ink-soft">{selected.make} {selected.model}</span>
            <ServiceDueBadge due={selected.service_due} />
          </div>
          {selected.service_interval_km != null && (
            <p className="text-sm text-ink-soft tnum">
              Service every {selected.service_interval_km.toLocaleString('en-IN')} km
              {selected.odometer_km != null && <> · now at {selected.odometer_km.toLocaleString('en-IN')} km</>}
              {selected.next_service_km != null && <> · next at {selected.next_service_km.toLocaleString('en-IN')} km</>}
            </p>
          )}
          <div className="flex flex-wrap gap-2">
            <Link to={`/owner/vehicles/${selected.id}/history`}
              className="inline-flex items-center gap-2 min-h-[48px] px-4 rounded-control border border-line bg-white font-semibold hover:bg-[#FDFBF7]">
              <History className="h-4 w-4" aria-hidden /> History
            </Link>
            <button type="button" onClick={() => setServiceFor(selected)}
              className="inline-flex items-center gap-2 min-h-[48px] px-4 rounded-control border border-line bg-white font-semibold hover:bg-[#FDFBF7]">
              <Gauge className="h-4 w-4" aria-hidden /> Service reminder
            </button>
          </div>
        </section>
      )}

      <ServiceSettingsModal vehicle={serviceFor} onClose={() => setServiceFor(null)} />

      <AddVehicleModal
        isOpen={isAddOpen}
        onClose={() => setIsAddOpen(false)}
        onSuccess={(veh) => setSelectedVehicleId(veh.id)}
      />
    </div>
  );
};
