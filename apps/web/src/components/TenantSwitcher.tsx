import React from "react";
import type { TenantInfo } from "../data/mockCloudService";

export interface TenantSwitcherProps {
  tenants: TenantInfo[];
  activeTenantId: string;
  onSwitchTenant: (tenantId: string) => void;
  onLogout: () => void;
  userEmail: string;
}

export function TenantSwitcher({
  tenants,
  activeTenantId,
  onSwitchTenant,
  onLogout,
  userEmail,
}: TenantSwitcherProps): React.ReactElement {
  const current = tenants.find((t) => t.id === activeTenantId) ?? null;

  return (
    <header className="border-b border-slate-200 bg-white">
      <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-6">
        <div className="flex items-center gap-3">
          <span className="text-base font-bold text-slate-900">
            Front Test Cloud
          </span>
          {current ? (
            <span
              data-testid="tenant-badge"
              className="rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-medium text-slate-700"
            >
              {current.name} ({current.role})
            </span>
          ) : null}
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <label
            htmlFor="tenant-switcher-select"
            className="text-xs font-medium text-slate-700"
          >
            Tenant
          </label>
          <select
            id="tenant-switcher-select"
            data-testid="tenant-switcher"
            aria-label="Switch tenant"
            value={activeTenantId}
            onChange={(e) => onSwitchTenant(e.target.value)}
            className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm text-slate-900 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/20"
          >
            {tenants.map((tenant) => (
              <option key={tenant.id} value={tenant.id}>
                {tenant.name}
              </option>
            ))}
          </select>

          <span className="hidden text-xs text-slate-600 sm:inline">
            {userEmail}
          </span>

          <button
            type="button"
            data-testid="logout-button"
            onClick={onLogout}
            className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-800 hover:bg-slate-50"
          >
            Sign out
          </button>
        </div>
      </div>
    </header>
  );
}
