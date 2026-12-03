export interface ParsedCsvRow {
  rowNumber: number;
  data: Record<string, string>;
}

const MAX_CSV_ROWS = 5000;

function parseCsvLines(raw: string): string[][] {
  const input = raw.replace(/^\uFEFF/, '');
  const rows: string[][] = [];
  let currentRow: string[] = [];
  let currentField = '';
  let inQuotes = false;

  for (let i = 0; i < input.length; i += 1) {
    const ch = input[i]!;
    const next = input[i + 1];

    if (inQuotes) {
      if (ch === '"' && next === '"') {
        currentField += '"';
        i += 1;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        currentField += ch;
      }
      continue;
    }

    if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      currentRow.push(currentField.trim());
      currentField = '';
    } else if (ch === '\r' && next === '\n') {
      currentRow.push(currentField.trim());
      if (currentRow.some((cell) => cell !== '')) {
        rows.push(currentRow);
      }
      currentRow = [];
      currentField = '';
      i += 1;
    } else if (ch === '\n' || ch === '\r') {
      currentRow.push(currentField.trim());
      if (currentRow.some((cell) => cell !== '')) {
        rows.push(currentRow);
      }
      currentRow = [];
      currentField = '';
    } else {
      currentField += ch;
    }
  }

  currentRow.push(currentField.trim());
  if (currentRow.some((cell) => cell !== '')) {
    rows.push(currentRow);
  }

  return rows;
}

export function parseCsvRecords(rawCsv: string): { headers: string[]; rows: ParsedCsvRow[] } {
  const matrix = parseCsvLines(rawCsv);
  if (matrix.length < 2) {
    return { headers: matrix[0] ?? [], rows: [] };
  }

  if (matrix.length - 1 > MAX_CSV_ROWS) {
    throw new Error(`CSV exceeds maximum allowed ${MAX_CSV_ROWS} data rows.`);
  }

  const headers = matrix[0]!.map((h) => h.trim().toLowerCase());
  const rows: ParsedCsvRow[] = [];

  for (let r = 1; r < matrix.length; r += 1) {
    const cells = matrix[r]!;
    const record: Record<string, string> = {};
    for (let c = 0; c < headers.length; c += 1) {
      const header = headers[c];
      if (header) {
        record[header] = (cells[c] ?? '').trim();
      }
    }
    rows.push({ rowNumber: r + 1, data: record });
  }

  return { headers, rows };
}
