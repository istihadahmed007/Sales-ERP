import {
  generateRecordCode,
  normalizeEmail,
  normalizePhone,
  parseCsvToObjects,
  sanitizeFileName,
} from './normalization';

describe('CRM Normalization Utilities', () => {
  it('normalizes emails and phone numbers consistently for duplicate matching', () => {
    expect(normalizeEmail('  Alice.Smith@Example.COM  ')).toBe('alice.smith@example.com');
    expect(normalizeEmail('   ')).toBeNull();
    expect(normalizePhone('+1 (415) 555-0199')).toBe('14155550199');
    expect(normalizePhone('123')).toBeNull();
  });

  it('sanitizes unsafe filenames and generates prefixed record codes', () => {
    expect(sanitizeFileName('../../etc/passwd?bad*file.pdf')).toBe('._._etc_passwd_bad_file.pdf');
    expect(generateRecordCode('LD')).toMatch(/^LD-[A-Z0-9]+$/);
  });

  it('parses RFC-style CSV rows including quoted fields with commas and escaped quotes', () => {
    const csv = [
      'title,fullName,companyName,email,expectedValue',
      '"Retail POS Rollout, Phase 1","John ""Jack"" Doe","Acme, Inc.",john@acme.example,15000',
      'Tour Group Booking,Maria Lopez,Sun Travel,maria@sun.example,9200',
    ].join('\n');

    const rows = parseCsvToObjects(csv);
    expect(rows).toHaveLength(2);
    expect(rows[0]).toEqual({
      title: 'Retail POS Rollout, Phase 1',
      fullName: 'John "Jack" Doe',
      companyName: 'Acme, Inc.',
      email: 'john@acme.example',
      expectedValue: '15000',
    });
    expect(rows[1]?.email).toBe('maria@sun.example');
  });
});
