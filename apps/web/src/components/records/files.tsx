import { IMAGE_TYPES, MAX_FILES_PER_CELL, type Attachment, type CellValue } from '@gridbase/shared';
import { File, FileText, Image as ImageIcon, Upload, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import { api } from '@/lib/api';
import { useSettings } from '@/lib/settings';
import { cn } from '@/lib/utils';

export const filesOf = (value: CellValue) => (Array.isArray(value) ? value : []);

const isImage = ({ type }: Attachment) => IMAGE_TYPES.includes(type);
const addressOf = ({ id, url }: Attachment) => url ?? `/api/files/${encodeURIComponent(id)}`;

const units = [
  [1_000_000, 'MB'],
  [1000, 'KB'],
  [1, 'bytes'],
] as const;

function sizeOf(bytes: number) {
  const [unit, name] = units.find(([size]) => bytes >= size) ?? units[2];
  return `${(bytes / unit).toLocaleString('en', { maximumFractionDigits: 1 })} ${name}`;
}

function TypeIcon({ file, className }: { file: Attachment; className?: string }) {
  const Icon = isImage(file) ? ImageIcon : file.type === 'application/pdf' ? FileText : File;
  return <Icon aria-hidden className={cn('shrink-0 text-muted-foreground', className)} />;
}

/** The names of files, for places with little room. */
export function FileChips({ files }: { files: Attachment[] }) {
  return (
    <span className="flex max-w-full min-w-0 gap-1 overflow-hidden">
      {files.map((file) => (
        <span
          key={file.id}
          className="flex h-6 max-w-44 min-w-0 shrink-0 items-center gap-1.5 rounded-md border bg-background px-1.5 text-[0.8rem]"
        >
          <TypeIcon file={file} className="size-3.5" />
          <span className="truncate">{file.name}</span>
        </span>
      ))}
    </span>
  );
}

interface FileListProps {
  files: Attachment[];
  onRemove?: (file: Attachment) => void;
}

/** Files to open or download, with a small picture of each image. */
export function FileList({ files, onRemove }: FileListProps) {
  return (
    <ul className="flex w-full flex-col gap-2">
      {files.map((file) => (
        <li key={file.id} className="flex items-center gap-3 rounded-lg border p-2">
          <span className="grid size-12 shrink-0 place-items-center overflow-hidden rounded-md bg-muted">
            {isImage(file) ? (
              // eslint-disable-next-line @next/next/no-img-element -- only opens with the login
              <img
                src={addressOf(file)}
                alt=""
                loading="lazy"
                decoding="async"
                className="size-full object-cover"
              />
            ) : (
              <TypeIcon file={file} className="size-5" />
            )}
          </span>
          <span className="min-w-0 flex-1">
            <a
              href={addressOf(file)}
              target="_blank"
              className="block truncate font-medium underline-offset-4 hover:underline"
            >
              {file.name}
            </a>
            <span className="text-xs text-muted-foreground">{sizeOf(file.size)}</span>
          </span>
          {onRemove && (
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label={`Remove ${file.name}`}
              onClick={() => onRemove(file)}
            >
              <X />
            </Button>
          )}
        </li>
      ))}
    </ul>
  );
}

interface FilesInputProps {
  /** Of the button that chooses files. */
  id: string;
  tableId: string;
  value: CellValue;
  onChange: (value: CellValue) => void;
}

export function FilesInput({ id, tableId, value, onChange }: FilesInputProps) {
  const maxBytes = useSettings()?.maxFileBytes;
  const [uploading, setUploading] = useState<string>();
  const [error, setError] = useState<string>();
  const [over, setOver] = useState(false);
  const files = filesOf(value);
  // Files can be added and removed while others are still on their way.
  const latest = useRef({ files, onChange });
  useEffect(() => {
    latest.current = { files, onChange };
  });

  function change(next: Attachment[]) {
    latest.current.files = next;
    latest.current.onChange(next.length > 0 ? next : null);
  }

  async function add(chosen: globalThis.File[]) {
    if (!maxBytes || uploading || chosen.length === 0) return;
    setError(undefined);
    try {
      if (files.length + chosen.length > MAX_FILES_PER_CELL) {
        throw new Error(`A record can have up to ${MAX_FILES_PER_CELL} files here.`);
      }
      const large = chosen.find(({ size }) => size > maxBytes);
      if (large) throw new Error(`“${large.name}” is larger than ${sizeOf(maxBytes)}.`);
      for (const file of chosen) {
        setUploading(file.name);
        const uploaded = await api.uploadFile(tableId, file);
        change([...latest.current.files, uploaded]);
      }
    } catch (reason) {
      setError((reason as Error).message);
    }
    setUploading(undefined);
  }

  return (
    <>
      {files.length > 0 && (
        <FileList
          files={files}
          onRemove={({ id: removed }) =>
            change(latest.current.files.filter((file) => file.id !== removed))
          }
        />
      )}
      {maxBytes === null ? (
        <p className="text-muted-foreground">This server has no storage for files.</p>
      ) : (
        <label
          className={cn(
            'flex w-full cursor-pointer items-center gap-2.5 rounded-lg border border-dashed px-3 py-2.5 text-muted-foreground hover:bg-accent has-focus-visible:border-ring has-focus-visible:ring-3 has-focus-visible:ring-ring/50',
            over && 'border-ring bg-accent',
          )}
          onDragOver={(event) => {
            event.preventDefault();
            setOver(true);
          }}
          onDragLeave={() => setOver(false)}
          onDrop={(event) => {
            event.preventDefault();
            setOver(false);
            void add([...event.dataTransfer.files]);
          }}
        >
          <Upload aria-hidden className="size-4 shrink-0" />
          <span role="status" className="min-w-0 truncate">
            {uploading
              ? `Uploading ${uploading}…`
              : `Choose files${maxBytes ? ` of up to ${sizeOf(maxBytes)}` : ''}, or drop them here`}
          </span>
          <input
            id={id}
            type="file"
            multiple
            disabled={!maxBytes || uploading !== undefined}
            className="sr-only"
            onChange={(event) => {
              void add([...(event.target.files ?? [])]);
              // So the same file can be chosen again.
              event.target.value = '';
            }}
          />
        </label>
      )}
      {error && (
        <p role="alert" className="text-destructive">
          {error}
        </p>
      )}
    </>
  );
}
