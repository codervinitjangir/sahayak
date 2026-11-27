import React, { useState } from 'react';
import { useVehicles } from '../../features/vehicles/hooks';
import { VehicleSelector } from '../../components/VehicleSelector';
import { AddVehicleModal } from '../../components/AddVehicleModal';

/** The owner's saved vehicles. The vehicle for a job is picked on the request form. */
export const OwnerVehiclesPage: React.FC = () => {
  const { data: vehicles = [], isLoading } = useVehicles();
  const [selectedVehicleId, setSelectedVehicleId] = useState<string | undefined>();
  const [isAddOpen, setIsAddOpen] = useState(false);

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

      <AddVehicleModal
        isOpen={isAddOpen}
        onClose={() => setIsAddOpen(false)}
        onSuccess={(veh) => setSelectedVehicleId(veh.id)}
      />
    </div>
  );
};
