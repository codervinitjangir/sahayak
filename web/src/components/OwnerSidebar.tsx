import React from 'react';
import { Link, NavLink } from 'react-router-dom';
import { Car, Home, LifeBuoy, LogOut, UserRound } from 'lucide-react';
import { LogoMark } from './Logo';
import { useAuth } from '../app/AuthProvider';
import { SidebarToggle, useSidebarCollapsed } from './SidebarCollapse';

export const OWNER_SIDEBAR_NAV = [
  { to: '/owner', label: 'Home', icon: Home, end: true },
  { to: '/owner/request', label: 'Request help', icon: LifeBuoy, end: false },
  { to: '/owner/vehicles', label: 'Vehicles', icon: Car, end: false },
  { to: '/owner/account', label: 'Account', icon: UserRound, end: false },
] as const;

/**
 * Desktop navigation for a signed-in owner: the same left-rail pattern as the
 * partner and admin consoles, so all three signed-in areas feel like one product.
 * Collapses to an icon rail (state shared with the other consoles).
 * Phones keep the top bar + bottom tab bar (see App.tsx).
 */
export const OwnerSidebar: React.FC = () => {
  const { user, logout } = useAuth();
  const [collapsed, toggleCollapsed] = useSidebarCollapsed();
  const initial = (user?.name || 'U').trim().charAt(0).toUpperCase();

  return (
    <aside
      aria-label="Owner navigation"
      className={`hidden lg:flex sticky top-0 h-screen shrink-0 flex-col justify-between border-r border-line-subtle bg-white py-6 transition-[width,padding] duration-200 ${
        collapsed ? 'w-[76px] px-3' : 'w-64 px-[18px]'
      }`}
    >
      <div>
        <div
          className={`pb-4 mb-6 border-b border-line-subtle flex ${
            collapsed ? 'flex-col items-center gap-3' : 'items-center justify-between gap-2'
          }`}
        >
          <Link to="/owner" className="flex items-center gap-2.5 min-w-0" aria-label="Sahayak home">
            <LogoMark className="w-9 h-9 shrink-0" />
            {!collapsed && (
              <span className="min-w-0">
                <span className="block font-display text-xl font-medium leading-tight text-ink">Sahayak</span>
                <span className="block text-xs font-bold uppercase tracking-wider text-ink-muted">Roadside help</span>
              </span>
            )}
          </Link>
          <SidebarToggle collapsed={collapsed} onToggle={toggleCollapsed} />
        </div>

        {!collapsed && (
          <div className="text-xs font-bold tracking-wider text-ink-muted uppercase px-3 mt-4 mb-2">Main menu</div>
        )}
        <nav aria-label="Primary" className="space-y-1">
          {OWNER_SIDEBAR_NAV.map(({ to, label, icon: Icon, end }) => (
            <NavLink
              key={to}
              to={to}
              end={end}
              title={label}
              className={({ isActive }) =>
                `flex items-center gap-3 rounded-[12px] py-2.5 text-sm font-semibold transition-colors ${
                  collapsed ? 'justify-center px-0' : 'px-3.5'
                } ${
                  isActive
                    ? 'bg-[#F3EEE3] text-ink shadow-[inset_3px_0_0_#111111]'
                    : 'text-ink-soft hover:bg-paper hover:text-ink'
                }`
              }
            >
              <Icon className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span className={collapsed ? 'sr-only' : ''}>{label}</span>
            </NavLink>
          ))}
        </nav>
      </div>

      {user && (
        <div
          className={`rounded-card bg-white border border-line flex items-center ${
            collapsed ? 'flex-col gap-1.5 p-2' : 'gap-3 p-3'
          }`}
        >
          <span
            aria-hidden="true"
            className="w-10 h-10 rounded-full bg-[#111111] text-white flex items-center justify-center text-sm font-semibold shrink-0"
          >
            {initial}
          </span>
          {!collapsed && (
            <div className="min-w-0 flex-1 leading-tight">
              <div className="text-sm font-semibold text-ink truncate">{user.name}</div>
              <div className="text-xs text-ink-muted tnum truncate">{user.phone}</div>
            </div>
          )}
          <button
            type="button"
            onClick={logout}
            title="Sign out"
            aria-label="Sign out"
            className="min-w-[40px] min-h-[40px] inline-flex items-center justify-center rounded-[10px] text-ink-muted hover:text-[#B91C1C] hover:bg-paper transition-colors"
          >
            <LogOut className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>
      )}
    </aside>
  );
};
