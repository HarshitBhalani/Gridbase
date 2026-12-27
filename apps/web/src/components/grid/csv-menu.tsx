import {
  CSV_START,
  formatCell,
  toCsvLines,
  type RecordView,
  type TableDetail,
} from '@gridbase/shared';
import { ChevronDown } from 'lucide-react';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { api } from '@/lib/api';
import { ImportDialog } from './import-dialog';
import type { OpenView } from './open-view';
import type { TableEditor } from './table-editor';

interface CsvMenuProps {
  table: TableDetail;
  can: OpenView['can'];
  /** The search, filter and sort order on screen. */
  view: RecordView;
  editor: TableEditor;
  reloadTable: () => Promise<unknown>;
  onNotice: (text: string) => void;
  /** Opens the import dialog right away. */
  importNow: boolean;
}

export function CsvMenu({
  table,
  can,
  view,
  editor,
  reloadTable,
  onNotice,
  importNow,
}: CsvMenuProps) {
  const [importing, setImporting] = useState(importNow);
  const [exporting, setExporting] = useState(false);

  async function exportCsv() {
    setExporting(true);
    try {
      await editor.idle();
      const count = await downloadCsv(table, view, (done, total) =>
        onNotice(`Exporting ${done.toLocaleString()} of ${total.toLocaleString()} records…`),
      );
      onNotice(`Exported ${count.toLocaleString()} ${count === 1 ? 'record' : 'records'}.`);
    } catch (error) {
      onNotice(`Not exported. ${error instanceof Error ? error.message : 'Try again.'}`);
    } finally {
      setExporting(false);
    }
  }

  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger render={<Button variant="ghost" size="sm" disabled={exporting} />}>
          CSV
          <ChevronDown />
        </DropdownMenuTrigger>
        <DropdownMenuContent className="w-auto">
          {can.edit && (
            <DropdownMenuItem onClick={() => setImporting(true)}>Import a file</DropdownMenuItem>
          )}
          <DropdownMenuItem disabled={table.fields.length === 0} onClick={() => void exportCsv()}>
            Export {JSON.stringify(view) === '{}' ? 'all records' : 'the records shown'}
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      <ImportDialog
        open={importing}
        onOpenChange={setImporting}
        table={table}
        canBuild={can.build}
        editor={editor}
        reloadTable={reloadTable}
        onDone={(count) =>
          onNotice(`Imported ${count.toLocaleString()} ${count === 1 ? 'record' : 'records'}.`)
        }
      />
    </>
  );
}

/** Reads the records page by page, so that a large table is no strain on the server. */
async function downloadCsv(
  table: TableDetail,
  view: RecordView,
  onProgress: (done: number, total: number) => void,
): Promise<number> {
  const parts = [CSV_START, toCsvLines([table.fields.map(({ name }) => name)])];
  let cursor: string | null = null;
  let done = 0;
  let total = 0;
  do {
    const page = await api.queryRecords(table.id, view, cursor);
    if (page.records.length > 0) {
      parts.push(
        toCsvLines(
          page.records.map(({ values }) =>
            table.fields.map((field) => formatCell(field, values[field.id] ?? null)),
          ),
        ),
      );
    }
    done += page.records.length;
    total = page.total ?? total;
    cursor = page.nextCursor;
    onProgress(done, total);
  } while (cursor);

  const url = URL.createObjectURL(new Blob(parts, { type: 'text/csv;charset=utf-8' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = `${table.name.replaceAll(/[\\/:*?"<>|]/g, '_')}.csv`;
  link.click();
  // The browser needs the address until the download has started.
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
  return done;
}
