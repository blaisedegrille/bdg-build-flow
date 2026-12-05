import { safeFileName } from './file-storage.service.js';
import { sniffFileType } from './file-type.js';

const bytes = (...b: number[]) => Buffer.from(b);

describe('sniffFileType', () => {
  it('recognises images and PDF by content', () => {
    expect(sniffFileType(bytes(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0))?.mime).toBe(
      'image/png',
    );
    expect(sniffFileType(bytes(0xff, 0xd8, 0xff, 0xe0))?.mime).toBe('image/jpeg');
    expect(
      sniffFileType(
        Buffer.concat([Buffer.from('RIFF'), bytes(0, 0, 0, 0), Buffer.from('WEBPVP8 ')]),
      )?.mime,
    ).toBe('image/webp');
    expect(sniffFileType(Buffer.from('%PDF-1.7\n'))?.mime).toBe('application/pdf');
  });

  it('recognises Word and Excel files, but not macro-enabled ones or plain ZIPs', () => {
    const zip = (...entries: string[]) =>
      Buffer.concat([bytes(0x50, 0x4b, 0x03, 0x04), Buffer.from(entries.join('\0'))]);
    expect(sniffFileType(zip('[Content_Types].xml', 'word/document.xml'))?.ext).toBe('docx');
    expect(sniffFileType(zip('[Content_Types].xml', 'xl/workbook.xml'))?.ext).toBe('xlsx');
    expect(
      sniffFileType(zip('[Content_Types].xml', 'xl/workbook.xml', 'xl/vbaProject.bin')),
    ).toBeNull();
    expect(sniffFileType(zip('readme.txt'))).toBeNull();
  });

  it('rejects SVG, HTML and other content regardless of name', () => {
    expect(
      sniffFileType(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script/></svg>')),
    ).toBeNull();
    expect(sniffFileType(Buffer.from('<!doctype html><script>alert(1)</script>'))).toBeNull();
    expect(sniffFileType(Buffer.from('RIFF....AVI '))).toBeNull();
    expect(sniffFileType(Buffer.alloc(0))).toBeNull();
  });
});

describe('safeFileName', () => {
  it('keeps the base name and drops dangerous characters', () => {
    expect(safeFileName('C:\\Users\\x\\Árajánlat "2026".pdf')).toBe('Árajánlat 2026.pdf');
    expect(safeFileName('../../etc/passwd')).toBe('passwd');
    expect(safeFileName('a\r\nb.png')).toBe('ab.png');
    expect(safeFileName('')).toBe('file');
  });
});
