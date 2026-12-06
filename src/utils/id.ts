export function createId(prefix: string): string {
  const random = Math.random().toString(36).slice(2, 7);
  const ts = Date.now().toString(36);
  return `${prefix}-${ts}-${random}`;
}

export function getNextDocumentNumber(
  prefix: string,
  existingNumbers: string[],
  year: number = new Date().getFullYear(),
): string {
  const pattern = new RegExp(`^${prefix}-${year}-(\\d+)$`);
  let maxSeq = 100;
  for (const num of existingNumbers) {
    const match = num.match(pattern);
    if (match) {
      const parsed = Number.parseInt(match[1], 10);
      if (parsed > maxSeq) maxSeq = parsed;
    }
  }
  return `${prefix}-${year}-${String(maxSeq + 1).padStart(4, '0')}`;
}

export function getNextAccountCode(existingCodes: string[]): string {
  const pattern = /^CUST-(\d+)$/;
  let maxSeq = 1000;
  for (const code of existingCodes) {
    const match = code.match(pattern);
    if (match) {
      const parsed = Number.parseInt(match[1], 10);
      if (parsed > maxSeq) maxSeq = parsed;
    }
  }
  return `CUST-${maxSeq + 1}`;
}
