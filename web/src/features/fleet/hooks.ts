import { useQuery } from '@tanstack/react-query';
import { fleetService } from '../../services/fleet.service';

/** The caller's fleet (ADR-062). enabled=false means hide the feature. */
export function useMyFleet() {
  return useQuery({ queryKey: ['fleet', 'me'], queryFn: () => fleetService.me(), retry: false, staleTime: 60_000 });
}
