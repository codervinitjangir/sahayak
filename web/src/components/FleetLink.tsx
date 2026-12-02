import React from 'react';
import { Link } from 'react-router-dom';
import { Bike, ChevronRight } from 'lucide-react';
import { useMyFleet } from '../features/fleet/hooks';

/** The way into Sahayak Fleet. Nothing when the feature is off; on the home
 *  page, only for people who are in a fleet. */
export const FleetLink: React.FC<{ membersOnly?: boolean }> = ({ membersOnly }) => {
  const { data } = useMyFleet();
  if (!data?.enabled || (membersOnly && !data.fleet)) return null;
  return (
    <Link to="/owner/fleet" className="flex items-center gap-3 min-h-[56px] rounded-card border border-line bg-white px-4 py-3 hover:bg-[#FDFBF7]">
      <Bike className="h-5 w-5 shrink-0" aria-hidden />
      <span className="flex-1 min-w-0">
        <span className="block font-semibold text-ink">{data.fleet ? data.fleet.name : 'Fleet'}</span>
        <span className="block text-sm text-ink-soft">
          {data.role === 'manager' ? 'See breakdowns, prices and the report' : data.role === 'rider' ? 'You ride for this fleet' : 'Join your delivery fleet, or start one'}
        </span>
      </span>
      <ChevronRight className="h-5 w-5 shrink-0 text-ink-muted" aria-hidden />
    </Link>
  );
};
