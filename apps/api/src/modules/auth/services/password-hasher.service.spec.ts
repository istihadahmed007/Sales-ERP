import { PasswordHasherService } from './password-hasher.service';

describe('PasswordHasherService', () => {
  const hasher = new PasswordHasherService();

  it('hashes passwords with Argon2id PHC format and verifies accurately', async () => {
    const hash = await hasher.hashPassword('SecurePass#2026');
    expect(hash.startsWith('$argon2id$v=19$m=65536,t=3,p=1$')).toBe(true);
    await expect(hasher.verifyPassword('SecurePass#2026', hash)).resolves.toBe(true);
    await expect(hasher.verifyPassword('WrongPass#2026', hash)).resolves.toBe(false);
    await expect(hasher.verifyPassword('SecurePass#2026', 'malformed-hash')).resolves.toBe(false);
  });

  it('produces high-entropy opaque tokens and constant-time SHA-256 verification', () => {
    const t1 = hasher.generateOpaqueToken();
    const t2 = hasher.generateOpaqueToken();
    expect(t1).not.toBe(t2);
    expect(t1.length).toBeGreaterThanOrEqual(40);

    const h1 = hasher.hashToken(t1);
    const h2 = hasher.hashToken(t2);
    expect(hasher.timingSafeEqualHex(h1, h1)).toBe(true);
    expect(hasher.timingSafeEqualHex(h1, h2)).toBe(false);
  });
});
