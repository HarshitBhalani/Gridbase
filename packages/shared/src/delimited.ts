/** Tables as text: tab-separated on the clipboard, comma-separated in CSV files. */
export function toDelimited(rows: string[][], delimiter: string, lineBreak = '\n'): string {
  const quote = (cell: string) =>
    cell.includes(delimiter) || /["\n\r]/.test(cell) ? `"${cell.replaceAll('"', '""')}"` : cell;
  return rows.map((row) => row.map(quote).join(delimiter)).join(lineBreak);
}

export function parseDelimited(text: string, delimiter: string): string[][] {
  const rows: string[][] = [[]];
  const endOfCell = new RegExp(`[${delimiter}\\r\\n]|$`, 'g');
  let position = 0;
  while (position <= text.length) {
    let cell = '';
    if (text[position] === '"') {
      const end = closingQuote(text, position, delimiter);
      if (end > 0) {
        cell = text.slice(position + 1, end).replaceAll('""', '"');
        position = end + 1;
      }
    }
    endOfCell.lastIndex = position;
    const end = endOfCell.exec(text)!.index;
    cell += text.slice(position, end);
    position = end;
    rows.at(-1)!.push(cell);

    if (position >= text.length) break;
    if (text[position] === delimiter) {
      position++;
      continue;
    }
    position += text.startsWith('\r\n', position) ? 2 : 1;
    // Spreadsheets end the last row with a line break too.
    if (position >= text.length) break;
    rows.push([]);
  }
  return rows;
}

/** Where the quoted cell that starts at `start` ends, or -1 if the quote is part of its text. */
function closingQuote(text: string, start: number, delimiter: string): number {
  let position = text.indexOf('"', start + 1);
  while (text[position + 1] === '"' && position > 0) position = text.indexOf('"', position + 2);
  if (position < 0) return -1;
  const next = text[position + 1];
  return next === undefined || [delimiter, '\r', '\n'].includes(next) ? position : -1;
}
