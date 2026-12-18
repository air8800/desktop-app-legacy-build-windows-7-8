export type PrinterGroup = 'ready' | 'not-ready' | 'virtual';

export interface GroupablePrinter {
  name: string;
  status?: string;
  isVirtual?: boolean;
}

export function printerGroup(printer: GroupablePrinter): PrinterGroup {
  if (printer.isVirtual) return 'virtual';
  return String(printer.status || '').toLowerCase() === 'ready' ? 'ready' : 'not-ready';
}

export function countPrinterGroups(printers: GroupablePrinter[]) {
  const counts: Record<PrinterGroup, number> = { ready: 0, 'not-ready': 0, virtual: 0 };
  for (const printer of printers) {
    counts[printerGroup(printer)] += 1;
  }
  return counts;
}

export function printersInGroup<T extends GroupablePrinter>(printers: T[], group: PrinterGroup): T[] {
  return printers.filter((printer) => printerGroup(printer) === group);
}

export function preferredPrinterGroup(printers: GroupablePrinter[]): PrinterGroup {
  const counts = countPrinterGroups(printers);
  if (counts.ready > 0) return 'ready';
  if (counts['not-ready'] > 0) return 'not-ready';
  return 'virtual';
}
