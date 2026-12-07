import { BadRequestException } from '@nestjs/common';
import { StatementFileFormat, StatementSourceType, TransactionDirection } from '@prisma/client';
import Decimal from 'decimal.js';
import { inflateRawSync } from 'node:zlib';

export interface ColumnMapping {
  date?: string;
  reference?: string;
  description?: string;
  amount?: string;
  inflow?: string;
  outflow?: string;
  direction?: string;
}

export interface ParsedStatementRow {
  rowNumber: number;
  transactionDate: Date;
  reference: string | null;
  description: string;
  amount: Decimal;
  direction: TransactionDirection;
  rawRow: Record<string, string>;
}

export interface RowValidationError {
  rowNumber: number;
  message: string;
}

export interface StatementParseResult {
  headers: string[];
  rows: ParsedStatementRow[];
  errors: RowValidationError[];
  totalRawRows: number;
}

const DATE_ALIASES = [
  'transaction date',
  'completion time',
  'date',
  'value date',
  'posting date',
  'trans date',
];
const REF_ALIASES = [
  'receipt no.',
  'receipt no',
  'reference',
  'ref',
  'transaction id',
  'mpesa ref',
  'cheque no',
  'doc no',
];
const DESC_ALIASES = ['details', 'description', 'narration', 'particulars', 'memo', 'notes'];
const INFLOW_ALIASES = ['paid in', 'credit', 'deposit', 'inflow', 'money in', 'cr'];
const OUTFLOW_ALIASES = ['withdrawn', 'debit', 'withdrawal', 'outflow', 'money out', 'dr'];
const AMOUNT_ALIASES = ['amount', 'value', 'transaction amount'];
const DIRECTION_ALIASES = ['direction', 'type', 'dr/cr', 'txn type'];

export function detectFileFormat(fileName: string, buffer: Buffer): StatementFileFormat {
  const lower = fileName.trim().toLowerCase();
  const isZipMagic = buffer.length >= 4 && buffer[0] === 0x50 && buffer[1] === 0x4b;

  if (lower.endsWith('.xlsx')) {
    if (!isZipMagic) {
      throw new BadRequestException('Invalid XLSX file: missing ZIP/XLSX signature.');
    }
    return StatementFileFormat.XLSX;
  }
  if (lower.endsWith('.csv')) {
    if (isZipMagic) {
      throw new BadRequestException('Invalid CSV file: binary ZIP/XLSX content detected.');
    }
    return StatementFileFormat.CSV;
  }
  throw new BadRequestException('Unsupported statement format. Only CSV and XLSX files are allowed.');
}

export function parseStatementBuffer(
  buffer: Buffer,
  format: StatementFileFormat,
  _sourceType: StatementSourceType,
  explicitMapping?: ColumnMapping,
): StatementParseResult {
  const table =
    format === StatementFileFormat.CSV
      ? parseCsvTable(buffer.toString('utf8'))
      : parseXlsxTable(buffer);

  if (table.length < 2) {
    throw new BadRequestException('Statement file must contain a header row and at least one data row.');
  }

  const headers = table[0].map((h) => h.trim());
  const nonEmptyHeaders = headers.filter(Boolean);
  if (nonEmptyHeaders.length === 0) {
    throw new BadRequestException('Statement header row is empty.');
  }

  const mapping = resolveColumnMapping(headers, explicitMapping);
  if (!mapping.date) {
    throw new BadRequestException(
      `Could not identify transaction date column. Found headers: ${nonEmptyHeaders.join(', ')}`,
    );
  }
  if (!mapping.amount && !mapping.inflow && !mapping.outflow) {
    throw new BadRequestException(
      `Could not identify amount or debit/credit columns. Found headers: ${nonEmptyHeaders.join(', ')}`,
    );
  }

  const rows: ParsedStatementRow[] = [];
  const errors: RowValidationError[] = [];

  for (let i = 1; i < table.length; i++) {
    const rawCells = table[i];
    if (rawCells.every((c) => !c.trim())) {
      continue;
    }

    const rowNumber = i + 1;
    const rawRow: Record<string, string> = {};
    for (let col = 0; col < headers.length; col++) {
      const key = headers[col] || `col_${col + 1}`;
      rawRow[key] = (rawCells[col] ?? '').trim();
    }

    const rawDate = rawRow[mapping.date] ?? '';
    const parsedDate = parseFlexibleDate(rawDate);
    if (!parsedDate) {
      errors.push({ rowNumber, message: `Invalid or missing transaction date: "${rawDate}".` });
      continue;
    }

    const parsedAmountDir = extractAmountAndDirection(rawRow, mapping);
    if ('error' in parsedAmountDir) {
      errors.push({ rowNumber, message: parsedAmountDir.error });
      continue;
    }

    const referenceRaw = mapping.reference ? (rawRow[mapping.reference] ?? '').trim() : '';
    const descRaw = mapping.description ? (rawRow[mapping.description] ?? '').trim() : '';
    const description = descRaw || referenceRaw || `Statement entry row ${rowNumber}`;

    rows.push({
      rowNumber,
      transactionDate: parsedDate,
      reference: referenceRaw || null,
      description,
      amount: parsedAmountDir.amount,
      direction: parsedAmountDir.direction,
      rawRow,
    });
  }

  return {
    headers: nonEmptyHeaders,
    rows,
    errors,
    totalRawRows: table.length - 1,
  };
}

function resolveColumnMapping(headers: string[], explicit?: ColumnMapping): ColumnMapping {
  const findCol = (explicitName: string | undefined, aliases: string[]): string | undefined => {
    if (explicitName) {
      const exact = headers.find((h) => h.toLowerCase() === explicitName.trim().toLowerCase());
      if (exact) return exact;
    }
    return headers.find((h) => aliases.includes(h.toLowerCase()));
  };

  return {
    date: findCol(explicit?.date, DATE_ALIASES),
    reference: findCol(explicit?.reference, REF_ALIASES),
    description: findCol(explicit?.description, DESC_ALIASES),
    amount: findCol(explicit?.amount, AMOUNT_ALIASES),
    inflow: findCol(explicit?.inflow, INFLOW_ALIASES),
    outflow: findCol(explicit?.outflow, OUTFLOW_ALIASES),
    direction: findCol(explicit?.direction, DIRECTION_ALIASES),
  };
}

function extractAmountAndDirection(
  rawRow: Record<string, string>,
  mapping: ColumnMapping,
): { amount: Decimal; direction: TransactionDirection } | { error: string } {
  if (mapping.inflow || mapping.outflow) {
    const inVal = mapping.inflow ? parseMoneyCell(rawRow[mapping.inflow] ?? '') : new Decimal(0);
    const outVal = mapping.outflow ? parseMoneyCell(rawRow[mapping.outflow] ?? '') : new Decimal(0);

    if (inVal === null || outVal === null) {
      return { error: 'Invalid numeric amount in inflow/outflow column.' };
    }
    if (inVal.greaterThan(0) && outVal.greaterThan(0)) {
      return { error: 'Row cannot have both positive inflow and positive outflow.' };
    }
    if (inVal.greaterThan(0)) {
      return { amount: inVal.toDecimalPlaces(4), direction: TransactionDirection.INFLOW };
    }
    if (outVal.greaterThan(0)) {
      return { amount: outVal.toDecimalPlaces(4), direction: TransactionDirection.OUTFLOW };
    }
    if (outVal.isNegative()) {
      return { amount: outVal.abs().toDecimalPlaces(4), direction: TransactionDirection.OUTFLOW };
    }
    if (!mapping.amount) {
      return { error: 'Amount must be greater than zero.' };
    }
  }

  if (mapping.amount) {
    const raw = (rawRow[mapping.amount] ?? '').trim();
    const val = parseMoneyCell(raw);
    if (val === null || val.isZero()) {
      return { error: `Invalid or zero amount: "${raw}".` };
    }

    let direction: TransactionDirection = val.isNegative()
      ? TransactionDirection.OUTFLOW
      : TransactionDirection.INFLOW;

    if (mapping.direction) {
      const dirText = (rawRow[mapping.direction] ?? '').trim().toUpperCase();
      if (['OUTFLOW', 'DEBIT', 'DR', 'WITHDRAWAL', 'EXPENSE', 'OUT'].includes(dirText)) {
        direction = TransactionDirection.OUTFLOW;
      } else if (['INFLOW', 'CREDIT', 'CR', 'DEPOSIT', 'IN'].includes(dirText)) {
        direction = TransactionDirection.INFLOW;
      }
    }

    return { amount: val.abs().toDecimalPlaces(4), direction };
  }

  return { error: 'No valid amount found in row.' };
}

function parseMoneyCell(raw: string): Decimal | null {
  const cleaned = raw
    .replace(/KES|KSH|USD|\s|,/gi, '')
    .replace(/^\((.+)\)$/, '-$1')
    .trim();
  if (!cleaned) {
    return new Decimal(0);
  }
  try {
    const d = new Decimal(cleaned);
    return d.isFinite() ? d : null;
  } catch {
    return null;
  }
}

export function parseFlexibleDate(raw: string): Date | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;

  // Excel serial date number (e.g. 45996 or 45996.5)
  if (/^\d{5}(\.\d+)?$/.test(trimmed)) {
    const serial = Number(trimmed);
    if (serial > 20000 && serial < 90000) {
      const utcMs = Math.round((serial - 25569) * 86400 * 1000);
      const d = new Date(utcMs);
      return Number.isNaN(d.getTime()) ? null : d;
    }
  }

  // DD/MM/YYYY or DD-MM-YYYY (common in Kenyan bank & M-Pesa exports)
  const dmy = trimmed.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{4})(?:\s+(\d{1,2}):(\d{2})(?::(\d{2}))?)?$/);
  if (dmy) {
    const day = Number(dmy[1]);
    const month = Number(dmy[2]);
    const year = Number(dmy[3]);
    const hour = Number(dmy[4] ?? '0');
    const min = Number(dmy[5] ?? '0');
    const sec = Number(dmy[6] ?? '0');
    if (month >= 1 && month <= 12 && day >= 1 && day <= 31) {
      const d = new Date(Date.UTC(year, month - 1, day, hour, min, sec));
      if (!Number.isNaN(d.getTime())) return d;
    }
  }

  const parsed = new Date(trimmed);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

export function parseCsvTable(text: string): string[][] {
  const input = text.replace(/^\uFEFF/, '');
  const rows: string[][] = [];
  let currentRow: string[] = [];
  let currentCell = '';
  let inQuotes = false;

  for (let i = 0; i < input.length; i++) {
    const ch = input[i];
    const next = input[i + 1];

    if (inQuotes) {
      if (ch === '"' && next === '"') {
        currentCell += '"';
        i++;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        currentCell += ch;
      }
      continue;
    }

    if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      currentRow.push(currentCell);
      currentCell = '';
    } else if (ch === '\r' && next === '\n') {
      currentRow.push(currentCell);
      rows.push(currentRow);
      currentRow = [];
      currentCell = '';
      i++;
    } else if (ch === '\n' || ch === '\r') {
      currentRow.push(currentCell);
      rows.push(currentRow);
      currentRow = [];
      currentCell = '';
    } else {
      currentCell += ch;
    }
  }

  if (currentCell.length > 0 || currentRow.length > 0) {
    currentRow.push(currentCell);
    rows.push(currentRow);
  }

  return rows;
}

/**
 * Zero-dependency XLSX parser using Node's built-in zlib to extract
 * xl/sharedStrings.xml and the first worksheet XML from the ZIP archive.
 */
export function parseXlsxTable(buffer: Buffer): string[][] {
  const entries = readZipEntries(buffer);
  const sharedStringsEntry = entries.get('xl/sharedStrings.xml');
  const sharedStrings = sharedStringsEntry ? parseSharedStringsXml(sharedStringsEntry.toString('utf8')) : [];

  let sheetEntry: Buffer | undefined;
  for (const [name, data] of entries.entries()) {
    if (/^xl\/worksheets\/sheet1\.xml$/i.test(name)) {
      sheetEntry = data;
      break;
    }
  }
  if (!sheetEntry) {
    for (const [name, data] of entries.entries()) {
      if (/^xl\/worksheets\/sheet\d+\.xml$/i.test(name)) {
        sheetEntry = data;
        break;
      }
    }
  }
  if (!sheetEntry) {
    throw new BadRequestException('Invalid XLSX file: no worksheet found.');
  }

  return parseWorksheetXml(sheetEntry.toString('utf8'), sharedStrings);
}

function readZipEntries(buffer: Buffer): Map<string, Buffer> {
  const files = new Map<string, Buffer>();
  // Locate End of Central Directory (0x06054b50)
  let eocdOffset = -1;
  for (let i = buffer.length - 22; i >= Math.max(0, buffer.length - 65557); i--) {
    if (buffer.readUInt32LE(i) === 0x06054b50) {
      eocdOffset = i;
      break;
    }
  }
  if (eocdOffset === -1) {
    throw new BadRequestException('Invalid XLSX archive: central directory not found.');
  }

  const cdOffset = buffer.readUInt32LE(eocdOffset + 16);
  const totalEntries = buffer.readUInt16LE(eocdOffset + 10);
  let cursor = cdOffset;

  for (let idx = 0; idx < totalEntries; idx++) {
    if (cursor + 46 > buffer.length || buffer.readUInt32LE(cursor) !== 0x02014b50) {
      break;
    }
    const compressionMethod = buffer.readUInt16LE(cursor + 10);
    const compressedSize = buffer.readUInt32LE(cursor + 20);
    const fileNameLen = buffer.readUInt16LE(cursor + 28);
    const extraLen = buffer.readUInt16LE(cursor + 30);
    const commentLen = buffer.readUInt16LE(cursor + 32);
    const localHeaderOffset = buffer.readUInt32LE(cursor + 42);
    const fileName = buffer.toString('utf8', cursor + 46, cursor + 46 + fileNameLen);

    cursor += 46 + fileNameLen + extraLen + commentLen;

    if (localHeaderOffset + 30 > buffer.length || buffer.readUInt32LE(localHeaderOffset) !== 0x04034b50) {
      continue;
    }
    const localNameLen = buffer.readUInt16LE(localHeaderOffset + 26);
    const localExtraLen = buffer.readUInt16LE(localHeaderOffset + 28);
    const dataStart = localHeaderOffset + 30 + localNameLen + localExtraLen;
    const compressedSlice = buffer.subarray(dataStart, dataStart + compressedSize);

    if (compressionMethod === 0) {
      files.set(fileName, compressedSlice);
    } else if (compressionMethod === 8) {
      files.set(fileName, inflateRawSync(compressedSlice));
    }
  }

  return files;
}

function parseSharedStringsXml(xml: string): string[] {
  const strings: string[] = [];
  const siMatches = xml.match(/<si\b[^>]*>[\s\S]*?<\/si>/g) ?? [];
  for (const si of siMatches) {
    const tMatches = si.match(/<t\b[^>]*>([\s\S]*?)<\/t>/g) ?? [];
    const combined = tMatches
      .map((t) => decodeXmlEntities(t.replace(/<t\b[^>]*>|<\/t>/g, '')))
      .join('');
    strings.push(combined);
  }
  return strings;
}

function parseWorksheetXml(xml: string, sharedStrings: string[]): string[][] {
  const rows: string[][] = [];
  const rowMatches = xml.match(/<row\b[^>]*>[\s\S]*?<\/row>/g) ?? [];

  for (const rowXml of rowMatches) {
    const rowCells: string[] = [];
    const cellMatches = rowXml.match(/<c\b[^>]*>[\s\S]*?<\/c>|<c\b[^>]*\/>/g) ?? [];

    for (const cellXml of cellMatches) {
      const refMatch = cellXml.match(/\br="([A-Z]+)\d+"/);
      const colIndex = refMatch ? columnLettersToIndex(refMatch[1]) : rowCells.length;
      const typeMatch = cellXml.match(/\bt="([^"]+)"/);
      const cellType = typeMatch ? typeMatch[1] : 'n';

      let value = '';
      if (cellType === 'inlineStr') {
        const tMatch = cellXml.match(/<t\b[^>]*>([\s\S]*?)<\/t>/);
        value = tMatch ? decodeXmlEntities(tMatch[1]) : '';
      } else {
        const vMatch = cellXml.match(/<v\b[^>]*>([\s\S]*?)<\/v>/);
        const rawVal = vMatch ? decodeXmlEntities(vMatch[1]) : '';
        if (cellType === 's') {
          const idx = Number.parseInt(rawVal, 10);
          value = sharedStrings[idx] ?? '';
        } else {
          value = rawVal;
        }
      }

      while (rowCells.length <= colIndex) {
        rowCells.push('');
      }
      rowCells[colIndex] = value;
    }

    if (rowCells.length > 0) {
      rows.push(rowCells);
    }
  }

  return rows;
}

function columnLettersToIndex(letters: string): number {
  let index = 0;
  for (let i = 0; i < letters.length; i++) {
    index = index * 26 + (letters.charCodeAt(i) - 64);
  }
  return index - 1;
}

function decodeXmlEntities(str: string): string {
  return str
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'");
}
