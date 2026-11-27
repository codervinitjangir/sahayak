import React, { useCallback, useState } from 'react';
import { PanelLeftClose, PanelLeftOpen } from 'lucide-react';

const STORAGE_KEY = 'sahayak_sidebar_collapsed';

function readStored(): boolean {
  try {
    return window.localStorage.getItem(STORAGE_KEY) === '1';
  } catch {
    return false;
  }
}

/**
 * Collapsed / expanded state of the desktop sidebar, shared by the owner,
 * partner and admin consoles. Remembered per browser (a viewer convenience,
 * so storage failure just means it starts expanded).
 */
export function useSidebarCollapsed(): [boolean, () => void] {
  const [collapsed, setCollapsed] = useState<boolean>(readStored);
  const toggle = useCallback(() => {
    setCollapsed((prev) => {
      const next = !prev;
      try {
        window.localStorage.setItem(STORAGE_KEY, next ? '1' : '0');
      } catch {
        /* storage unavailable: keep the in-memory state only */
      }
      return next;
    });
  }, []);
  return [collapsed, toggle];
}

/** The button that collapses or expands the sidebar (desktop only). */
export const SidebarToggle: React.FC<{ collapsed: boolean; onToggle: () => void; className?: string }> = ({
  collapsed,
  onToggle,
  className = '',
}) => (
  <button
    type="button"
    onClick={onToggle}
    aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
    aria-expanded={!collapsed}
    title={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
    className={`hidden lg:inline-flex shrink-0 w-9 h-9 items-center justify-center rounded-[10px] text-[#6F6757] hover:text-[#1B1712] hover:bg-[#FAF7F0] transition-colors ${className}`}
  >
    {collapsed ? (
      <PanelLeftOpen className="w-4 h-4" aria-hidden="true" />
    ) : (
      <PanelLeftClose className="w-4 h-4" aria-hidden="true" />
    )}
  </button>
);
