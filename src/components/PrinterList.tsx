import React, { useEffect, useState } from 'react';
import { Printer } from '../types';
import { Printer as PrinterIcon, RefreshCw } from 'lucide-react';
import { PrinterGroupNav, VirtualPrinterFold } from './PrinterGroupNav';
import { PrinterGroup, countPrinterGroups, preferredPrinterGroup, printersInGroup } from '../utils/printerGroups';

interface PrinterListProps {
  printers: Printer[];
  isLoading: boolean;
  onRefresh: () => void;
}

const PrinterList: React.FC<PrinterListProps> = ({ printers, isLoading, onRefresh }) => {
  const [group, setGroup] = useState<PrinterGroup>('ready');
  const [groupTouched, setGroupTouched] = useState(false);

  useEffect(() => {
    if (groupTouched || printers.length === 0) return;
    setGroup(preferredPrinterGroup(printers));
  }, [printers, groupTouched]);

  const counts = countPrinterGroups(printers);
  const visible = printersInGroup(printers, group);

  const cards = (
    <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3.5">
      {visible.map((printer, index) => {
        const isReady = !printer.isVirtual && printer.status === 'Ready';
        const isNotReady = !printer.isVirtual && !isReady;
        return (
          <div
            key={`${printer.name}-${index}`}
            className={`relative rounded-xl border p-4 transition-colors ${
              printer.default
                ? 'border-blue-300 dark:border-blue-600 bg-blue-50/40 dark:bg-blue-950/20'
                : 'border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800/60 hover:border-gray-300 dark:hover:border-gray-600'
            }`}
          >
            {printer.default && (
              <span className="absolute top-3 right-3 text-[11px] font-semibold px-2 py-0.5 rounded-full bg-blue-600 text-white">
                Default
              </span>
            )}
            <div className="flex items-start gap-3 pr-14">
              <div className={`w-10 h-10 rounded-lg flex items-center justify-center shrink-0 ${
                printer.default
                  ? 'bg-blue-600 text-white'
                  : 'bg-slate-100 dark:bg-gray-700 text-slate-600 dark:text-gray-300'
              }`}>
                <PrinterIcon className="h-5 w-5" />
              </div>
              <div className="min-w-0 flex-1">
                <h3 className="font-semibold text-sm text-gray-900 dark:text-white truncate" title={printer.name}>
                  {printer.name}
                </h3>
                <div className="flex flex-wrap items-center gap-1.5 mt-2">
                  {printer.isVirtual ? (
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-medium bg-purple-50 text-purple-700 dark:bg-purple-900/30 dark:text-purple-300">
                      <span className="w-1.5 h-1.5 rounded-full bg-purple-500" />
                      Virtual
                    </span>
                  ) : (
                    <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-medium ${
                      isReady
                        ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-900/30 dark:text-emerald-300'
                        : 'bg-amber-50 text-amber-700 dark:bg-amber-900/30 dark:text-amber-300'
                    }`}>
                      <span className={`w-1.5 h-1.5 rounded-full ${isReady ? 'bg-emerald-500' : 'bg-amber-500'}`} />
                      {isNotReady ? 'Not ready' : 'Ready'}
                    </span>
                  )}
                  {printer.supportsColor ? (
                    <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-medium bg-indigo-50 text-indigo-700 dark:bg-indigo-900/30 dark:text-indigo-300">
                      Color + B&W Capable
                    </span>
                  ) : (
                    <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-medium bg-slate-100 text-slate-600 dark:bg-gray-700 dark:text-gray-300">
                      B&W
                    </span>
                  )}
                </div>
              </div>
            </div>
          </div>
        );
      })}
    </div>
  );

  return (
    <div className="bg-white dark:bg-gray-800 rounded-xl border border-gray-200 dark:border-gray-700 shadow-sm p-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between mb-4">
        <div>
          <h2 className="text-base font-semibold text-gray-900 dark:text-white">Detected Printers</h2>
          <p className="text-xs text-gray-500 dark:text-gray-400 mt-0.5">
            Every queue on this computer, including custom names. Real printers are Ready or Not ready. Software printers are Virtual.
          </p>
        </div>
        <button
          type="button"
          onClick={onRefresh}
          disabled={isLoading}
          className="btn-secondary text-sm py-2 px-3.5 disabled:opacity-50 shrink-0"
        >
          <RefreshCw className={`h-4 w-4 mr-2 ${isLoading ? 'animate-spin' : ''}`} />
          {isLoading ? 'Scanning…' : 'Refresh List'}
        </button>
      </div>

      <PrinterGroupNav
        value={group}
        counts={counts}
        onChange={(next) => {
          setGroupTouched(true);
          setGroup(next);
        }}
      />

      <div className="mt-4">
        {printers.length === 0 ? (
          <div className="text-center py-12 text-gray-500 dark:text-gray-400 rounded-xl border border-dashed border-gray-200 dark:border-gray-700">
            {isLoading ? (
              <div className="flex flex-col items-center">
                <div className="w-10 h-10 border-2 border-blue-600 border-t-transparent rounded-full animate-spin mb-4" />
                <p className="font-medium text-gray-700 dark:text-gray-300">Scanning for printers…</p>
              </div>
            ) : (
              <div className="flex flex-col items-center">
                <PrinterIcon className="h-12 w-12 mb-3 text-gray-300 dark:text-gray-600" />
                <p className="font-medium text-gray-700 dark:text-gray-300">No printers found</p>
                <p className="text-sm mt-1 max-w-sm">Connect a printer to this PC, then tap Refresh list.</p>
              </div>
            )}
          </div>
        ) : visible.length === 0 ? (
          <div className="text-center py-10 text-sm text-gray-500 dark:text-gray-400 rounded-xl border border-dashed border-gray-200 dark:border-gray-700">
            {group === 'ready' && 'No real printers are ready.'}
            {group === 'not-ready' && 'No real printers are offline or not ready.'}
            {group === 'virtual' && 'No virtual printers found.'}
          </div>
        ) : group === 'virtual' ? (
          <VirtualPrinterFold count={visible.length}>{cards}</VirtualPrinterFold>
        ) : (
          cards
        )}
      </div>
    </div>
  );
};

export default PrinterList;
