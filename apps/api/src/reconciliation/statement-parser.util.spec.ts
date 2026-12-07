import { BadRequestException } from '@nestjs/common';
import { StatementFileFormat, StatementSourceType, TransactionDirection } from '@prisma/client';
import Decimal from 'decimal.js';
import { deflateRawSync } from 'node:zlib';
import { detectFileFormat, parseStatementBuffer } from './statement-parser.util';

function buildMinimalXlsx(sharedStrings: string[], sheetXml: string): Buffer {
  const ssXml =
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
    `<sst xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" count="${sharedStrings.length}" uniqueCount="${sharedStrings.length}">` +
    sharedStrings.map((s) => `<si><t>${s}</t></si>`).join('') +
    `</sst>`;

  const entries: Array<{ name: string; data: Buffer }> = [
    { name: 'xl/sharedStrings.xml', data: Buffer.from(ssXml, 'utf8') },
    { name: 'xl/worksheets/sheet1.xml', data: Buffer.from(sheetXml, 'utf8') },
  ];

  const localParts: Buffer[] = [];
  const centralParts: Buffer[] = [];
  let offset = 0;

  for (const entry of entries) {
    const nameBuf = Buffer.from(entry.name, 'utf8');
    const compressed = deflateRawSync(entry.data);

    const localHeader = Buffer.alloc(30);
    localHeader.writeUInt32LE(0x04034b50, 0);
    localHeader.writeUInt16LE(20, 4);
    localHeader.writeUInt16LE(0, 6);
    localHeader.writeUInt16LE(8, 8);
    localHeader.writeUInt32LE(0, 14);
    localHeader.writeUInt32LE(compressed.length, 18);
    localHeader.writeUInt32LE(entry.data.length, 22);
    localHeader.writeUInt16LE(nameBuf.length, 26);
    localHeader.writeUInt16LE(0, 28);

    const centralHeader = Buffer.alloc(46);
    centralHeader.writeUInt32LE(0x02014b50, 0);
    centralHeader.writeUInt16LE(20, 4);
    centralHeader.writeUInt16LE(20, 6);
    centralHeader.writeUInt16LE(8, 10);
    centralHeader.writeUInt32LE(compressed.length, 20);
    centralHeader.writeUInt32LE(entry.data.length, 24);
    centralHeader.writeUInt16LE(nameBuf.length, 28);
    centralHeader.writeUInt32LE(offset, 42);

    localParts.push(localHeader, nameBuf, compressed);
    centralParts.push(centralHeader, nameBuf);
    offset += localHeader.length + nameBuf.length + compressed.length;
  }

  const centralDir = Buffer.concat(centralParts);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(entries.length, 8);
  eocd.writeUInt16LE(entries.length, 10);
  eocd.writeUInt32LE(centralDir.length, 12);
  eocd.writeUInt32LE(offset, 16);

  return Buffer.concat([...localParts, centralDir, eocd]);
}

describe('statement-parser.util', () => {
  it('parses M-Pesa CSV statements with BOM, quoted fields, and Paid In/Withdrawn columns', () => {
    const csv =
      '\uFEFFCompletion Time,Receipt No.,Details,Paid In,Withdrawn\r\n' +
      '05/12/2026 10:30:00,UJK123ABC,"Paybill from Amina, Wanjiku",5000.00,\r\n' +
      '05/12/2026 11:00:00,UJK124DEF,Bank transfer fee,,150.00\r\n' +
      'bad-date,UJK125GHI,Broken row,100.00,\r\n';

    const buf = Buffer.from(csv, 'utf8');
    const format = detectFileFormat('mpesa-dec.csv', buf);
    expect(format).toBe(StatementFileFormat.CSV);

    const parsed = parseStatementBuffer(buf, format, StatementSourceType.MPESA);
    expect(parsed.rows).toHaveLength(2);
    expect(parsed.errors).toHaveLength(1);
    expect(parsed.errors[0].rowNumber).toBe(4);

    expect(parsed.rows[0].reference).toBe('UJK123ABC');
    expect(parsed.rows[0].description).toBe('Paybill from Amina, Wanjiku');
    expect(parsed.rows[0].direction).toBe(TransactionDirection.INFLOW);
    expect(parsed.rows[0].amount.equals(new Decimal('5000.00'))).toBe(true);

    expect(parsed.rows[1].direction).toBe(TransactionDirection.OUTFLOW);
    expect(parsed.rows[1].amount.equals(new Decimal('150.00'))).toBe(true);
  });

  it('parses XLSX bank statements with shared strings and Excel serial dates', () => {
    const shared = ['Date', 'Reference', 'Description', 'Credit', 'Debit', 'BNK-001', 'Member Deposit'];
    const sheetXml =
      `<?xml version="1.0" encoding="UTF-8"?>` +
      `<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>` +
      `<row r="1"><c r="A1" t="s"><v>0</v></c><c r="B1" t="s"><v>1</v></c><c r="C1" t="s"><v>2</v></c><c r="D1" t="s"><v>3</v></c><c r="E1" t="s"><v>4</v></c></row>` +
      `<row r="2"><c r="A2"><v>45996</v></c><c r="B2" t="s"><v>5</v></c><c r="C2" t="s"><v>6</v></c><c r="D2"><v>12500.50</v></c><c r="E2"><v>0</v></c></row>` +
      `</sheetData></worksheet>`;

    const xlsxBuf = buildMinimalXlsx(shared, sheetXml);
    const format = detectFileFormat('bank-dec.xlsx', xlsxBuf);
    expect(format).toBe(StatementFileFormat.XLSX);

    const parsed = parseStatementBuffer(xlsxBuf, format, StatementSourceType.BANK);
    expect(parsed.errors).toHaveLength(0);
    expect(parsed.rows).toHaveLength(1);
    expect(parsed.rows[0].reference).toBe('BNK-001');
    expect(parsed.rows[0].description).toBe('Member Deposit');
    expect(parsed.rows[0].direction).toBe(TransactionDirection.INFLOW);
    expect(parsed.rows[0].amount.equals(new Decimal('12500.50'))).toBe(true);
  });

  it('rejects unsupported file extensions and mismatched magic bytes', () => {
    expect(() => detectFileFormat('statement.pdf', Buffer.from('%PDF-1.4'))).toThrow(
      BadRequestException,
    );
    expect(() => detectFileFormat('fake.xlsx', Buffer.from('a,b,c\n1,2,3'))).toThrow(
      BadRequestException,
    );
  });

  it('rejects empty files and files missing required date or amount columns', () => {
    expect(() =>
      parseStatementBuffer(
        Buffer.from('Date,Reference,Description,Amount\n', 'utf8'),
        StatementFileFormat.CSV,
        StatementSourceType.BANK,
      ),
    ).toThrow(BadRequestException);

    expect(() =>
      parseStatementBuffer(
        Buffer.from('Reference,Description,Amount\nREF-1,Fee,100.00\n', 'utf8'),
        StatementFileFormat.CSV,
        StatementSourceType.BANK,
      ),
    ).toThrow(BadRequestException);

    expect(() =>
      parseStatementBuffer(
        Buffer.from('Date,Reference,Description\n2026-12-05,REF-1,Fee\n', 'utf8'),
        StatementFileFormat.CSV,
        StatementSourceType.BANK,
      ),
    ).toThrow(BadRequestException);
  });

  it('parses signed amounts and explicit Direction column, and reports invalid/malformed amounts', () => {
    const csv =
      'Date,Ref,Narration,Amount,Type\n' +
      '2026-12-05,R1,Deposit,"KES 2,500.00",CR\n' +
      '2026-12-06,R2,Withdrawal,(750.50),\n' +
      '2026-12-07,R3,Bad amount,not-a-number,\n' +
      '2026-12-08,R4,Zero amount,0.00,\n';

    const parsed = parseStatementBuffer(
      Buffer.from(csv, 'utf8'),
      StatementFileFormat.CSV,
      StatementSourceType.BANK,
    );

    expect(parsed.rows).toHaveLength(2);
    expect(parsed.errors).toHaveLength(2);
    expect(parsed.rows[0].direction).toBe(TransactionDirection.INFLOW);
    expect(parsed.rows[0].amount.equals(new Decimal('2500.00'))).toBe(true);
    expect(parsed.rows[1].direction).toBe(TransactionDirection.OUTFLOW);
    expect(parsed.rows[1].amount.equals(new Decimal('750.50'))).toBe(true);
  });
});
