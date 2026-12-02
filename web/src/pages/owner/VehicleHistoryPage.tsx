import React from 'react';
import { Link, useParams } from 'react-router-dom';
import { ArrowLeft } from 'lucide-react';
import { VehicleHistoryList } from '../../components/VehicleHistory';
import type { HistoryScope } from '../../services/vehicleHistory.service';

/** One vehicle's history. Owner: /owner/vehicles/:id/history. Fleet manager: /owner/fleet/vehicles/:id. */
export const VehicleHistoryPage: React.FC<{ scope: HistoryScope }> = ({ scope }) => {
  const { vehicleId = '' } = useParams();
  const back = scope === 'fleet' ? { to: '/owner/fleet', text: 'Fleet' } : { to: '/owner/vehicles', text: 'Vehicles' };
  return (
    <div className="w-full max-w-3xl px-4 sm:px-8 py-6">
      <Link to={back.to} className="inline-flex items-center gap-1.5 min-h-[48px] text-sm font-semibold">
        <ArrowLeft className="h-4 w-4" aria-hidden /> {back.text}
      </Link>
      <header className="pb-6 mb-6 border-b border-line">
        <h1 className="text-2xl sm:text-3xl tracking-tight">History</h1>
        <p className="mt-2 text-ink-soft">Every repair and hand-over of this vehicle, newest first.</p>
      </header>
      <VehicleHistoryList scope={scope} vehicleId={vehicleId} />
    </div>
  );
};
