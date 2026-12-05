import { crc32, inflateRawSync } from 'node:zlib';
import { columnName, escapeXml, writeXlsx } from './xlsx.js';

/** Reads a zip back through its central directory, checking every CRC. */
function unzip(buf: Buffer): Map<string, string> {
  const end = buf.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
  const count = buf.readUInt16LE(end + 10);
  let p = buf.readUInt32LE(end + 16);
  const files = new Map<string, string>();
  for (let i = 0; i < count; i++) {
    expect(buf.readUInt32LE(p)).toBe(0x02014b50);
    const crc = buf.readUInt32LE(p + 16);
    const size = buf.readUInt32LE(p + 20);
    const nameLength = buf.readUInt16LE(p + 28);
    const offset = buf.readUInt32LE(p + 42);
    const name = buf.subarray(p + 46, p + 46 + nameLength).toString('utf8');
    const localName = buf.readUInt16LE(offset + 26);
    const start = offset + 30 + localName;
    const data = inflateRawSync(buf.subarray(start, start + size));
    expect(crc32(data)).toBe(crc);
    files.set(name, data.toString('utf8'));
    p += 46 + nameLength;
  }
  return files;
}

describe('writeXlsx', () => {
  it('writes a valid package with exact numbers and escaped text', () => {
    const files = unzip(
      writeXlsx([
        {
          name: 'Költségvetés: 1/2',
          widths: [30, 12],
          rows: [
            [
              { text: 'Megnevezés', style: 'header' },
              { text: 'Összeg', style: 'header' },
            ],
            ['Gres <60×60> & fuga', { number: '12345678901.23' }],
            [null, { number: '0.1', style: 'quantity' }],
          ],
        },
      ]),
    );
    expect([...files.keys()]).toEqual([
      '[Content_Types].xml',
      '_rels/.rels',
      'xl/workbook.xml',
      'xl/_rels/workbook.xml.rels',
      'xl/styles.xml',
      'xl/worksheets/sheet1.xml',
    ]);
    expect(files.get('xl/workbook.xml')).toContain('name="Költségvetés  1 2"');
    const sheet = files.get('xl/worksheets/sheet1.xml')!;
    expect(sheet).toContain('<v>12345678901.23</v>');
    expect(sheet).toContain('Gres &lt;60×60&gt; &amp; fuga');
    expect(sheet).toContain('<c r="B3" s="5"><v>0.1</v></c>');
    expect(sheet).not.toContain('r="A3"');
  });

  it('refuses numbers that are not plain decimals', () => {
    expect(() => writeXlsx([{ name: 'x', rows: [[{ number: '1e5' }]] }])).toThrow(/decimal/);
  });

  it('names columns and strips characters XML cannot hold', () => {
    expect([0, 25, 26, 701, 702].map(columnName)).toEqual(['A', 'Z', 'AA', 'ZZ', 'AAA']);
    expect(escapeXml('a\u0001b"')).toBe('ab&quot;');
  });
});
