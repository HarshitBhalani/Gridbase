export interface Position {
  row: number;
  col: number;
}

/** `active` is the cell being edited; the selection reaches from there to `end`. */
export interface Selection {
  active: Position;
  end: Position;
}

export interface Range {
  top: number;
  bottom: number;
  left: number;
  right: number;
}

export const single = (position: Position): Selection => ({ active: position, end: position });

export const toRange = ({ active, end }: Selection): Range => ({
  top: Math.min(active.row, end.row),
  bottom: Math.max(active.row, end.row),
  left: Math.min(active.col, end.col),
  right: Math.max(active.col, end.col),
});

export const clamp = (value: number, max: number) => Math.max(0, Math.min(value, max));

/** Where a navigation key leads, or undefined for any other key. */
export function moveBy(
  event: { key: string; ctrlKey: boolean; metaKey: boolean },
  from: Position,
  { rows, cols, page }: { rows: number; cols: number; page: number },
): Position | undefined {
  const jump = event.ctrlKey || event.metaKey;
  const last = { row: rows - 1, col: cols - 1 };
  const to = (row: number, col: number) => ({
    row: clamp(row, last.row),
    col: clamp(col, last.col),
  });
  switch (event.key) {
    case 'ArrowUp':
      return to(jump ? 0 : from.row - 1, from.col);
    case 'ArrowDown':
      return to(jump ? last.row : from.row + 1, from.col);
    case 'ArrowLeft':
      return to(from.row, jump ? 0 : from.col - 1);
    case 'ArrowRight':
      return to(from.row, jump ? last.col : from.col + 1);
    case 'Home':
      return to(jump ? 0 : from.row, 0);
    case 'End':
      return to(jump ? last.row : from.row, last.col);
    case 'PageUp':
      return to(from.row - page, from.col);
    case 'PageDown':
      return to(from.row + page, from.col);
  }
}
