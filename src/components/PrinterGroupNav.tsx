import React, { useState } from 'react';
import { ChevronDown, ChevronRight } from 'lucide-react';
import { PrinterGroup } from '../utils/printerGroups';

const TABS: { id: PrinterGroup; label: string }[] = [
  { id: 'ready', label: 'Ready' },
  { id: 'not-ready', label: 'Not ready' },
  { id: 'virtual', label: 'Virtual' },
];

interface PrinterGroupNavProps {
  value: PrinterGroup;
  counts: Record<PrinterGroup, number>;
  onChange: (group: PrinterGroup) => void;
}

export const PrinterGroupNav: React.FC<PrinterGroupNavProps> = ({ value, counts, onChange }) => {
  return (
    <div className="border-b border-gray-200 dark:border-gray-700" role="tablist" aria-label="Printer groups">
      <div className="flex flex-wrap gap-2 sm:gap-6">
        {TABS.map((tab) => {
          const active = value === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => onChange(tab.id)}
              className={`inline-flex items-center gap-2 py-2.5 px-1 border-b-2 text-sm font-medium transition-colors cursor-pointer ${
                active
                  ? 'border-blue-600 text-blue-600 dark:border-blue-400 dark:text-blue-400'
                  : 'border-transparent text-gray-500 hover:text-gray-800 hover:border-gray-300 dark:text-gray-400 dark:hover:text-gray-200'
              }`}
            >
              <span>{tab.label}</span>
              <span className={`px-2 py-0.5 rounded-full text-[11px] font-semibold tabular-nums ${
                active
                  ? 'bg-blue-50 text-blue-700 dark:bg-blue-900/40 dark:text-blue-300'
                  : 'bg-gray-100 text-gray-600 dark:bg-gray-800 dark:text-gray-400'
              }`}>
                {counts[tab.id]}
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
};

interface VirtualPrinterFoldProps {
  count: number;
  children: React.ReactNode;
  defaultOpen?: boolean;
}

export const VirtualPrinterFold: React.FC<VirtualPrinterFoldProps> = ({ count, children, defaultOpen = false }) => {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <div className="rounded-xl border border-purple-200 dark:border-purple-800/70 bg-purple-50/40 dark:bg-purple-950/20">
      <button
        type="button"
        onClick={() => setOpen((current) => !current)}
        className="w-full flex items-center justify-between gap-3 px-4 py-3 text-left cursor-pointer"
        aria-expanded={open}
      >
        <span className="inline-flex items-center gap-2 text-sm font-semibold text-purple-900 dark:text-purple-100">
          {open ? <ChevronDown className="h-4 w-4" /> : <ChevronRight className="h-4 w-4" />}
          Virtual printers
        </span>
        <span className="px-2 py-0.5 rounded-full text-[11px] font-semibold bg-purple-100 text-purple-800 dark:bg-purple-900/50 dark:text-purple-200">
          {count}
        </span>
      </button>
      {open && <div className="px-4 pb-4">{children}</div>}
    </div>
  );
};
