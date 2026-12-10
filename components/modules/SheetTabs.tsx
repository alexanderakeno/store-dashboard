"use client";

import { useState, type ReactNode } from "react";

export interface SheetTab {
  key: string;
  label: string;
  color: string;
}

/**
 * Phone view of a wide sheet table: one column group at a time, picked with the
 * buttons. Cells carry `data-g="<key>"`; CSS (globals, .kpi-tabbed) hides the
 * other groups below 640px. On desktop the buttons are hidden and everything shows.
 */
export function SheetTabs({ tabs, children }: { tabs: SheetTab[]; children: ReactNode }) {
  const [show, setShow] = useState(tabs[0]?.key ?? "");
  return (
    <div className="kpi-tabbed" data-show={show}>
      <div className="kpi-tabs" role="tablist" aria-label="Pilih kategori">
        {tabs.map((t) => (
          <button
            key={t.key}
            type="button"
            role="tab"
            aria-selected={show === t.key}
            onClick={() => setShow(t.key)}
            style={show === t.key ? { background: t.color, borderColor: t.color, color: "#fff" } : { borderColor: t.color }}
          >
            {t.label}
          </button>
        ))}
      </div>
      {children}
    </div>
  );
}
