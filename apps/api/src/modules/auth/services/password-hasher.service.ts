import { Injectable } from '@nestjs/common';
import crypto from 'node:crypto';

const ARGON2_MEMORY_KIB = 65536;
const ARGON2_PASSES = 3;
const ARGON2_PARALLELISM = 1;
const ARGON2_TAG_LENGTH = 32;
const SALT_BYTES = 16;

@Injectable()
export class PasswordHasherService {
  async hashPassword(password: string): Promise<string> {
    const salt = crypto.randomBytes(SALT_BYTES);
    const derived = await this.deriveArgon2id(password, salt, {
      memory: ARGON2_MEMORY_KIB,
      passes: ARGON2_PASSES,
      parallelism: ARGON2_PARALLELISM,
      tagLength: ARGON2_TAG_LENGTH,
    });

    const saltB64 = salt.toString('base64').replace(/=+$/, '');
    const hashB64 = derived.toString('base64').replace(/=+$/, '');
    return `$argon2id$v=19$m=${ARGON2_MEMORY_KIB},t=${ARGON2_PASSES},p=${ARGON2_PARALLELISM}$${saltB64}$${hashB64}`;
  }

  async verifyPassword(password: string, encodedHash: string): Promise<boolean> {
    const parts = encodedHash.split('$');
    if (parts.length !== 6 || parts[1] !== 'argon2id') {
      return false;
    }

    const paramsStr = parts[3] ?? '';
    const saltStr = parts[4] ?? '';
    const hashStr = parts[5] ?? '';

    const params = Object.fromEntries(
      paramsStr.split(',').map((entry) => {
        const [k, v] = entry.split('=');
        return [k, Number(v)];
      }),
    );

    if (!params.m || !params.t || !params.p) {
      return false;
    }

    const salt = Buffer.from(saltStr, 'base64');
    const expected = Buffer.from(hashStr, 'base64');
    if (salt.length === 0 || expected.length === 0) {
      return false;
    }

    const actual = await this.deriveArgon2id(password, salt, {
      memory: params.m,
      passes: params.t,
      parallelism: params.p,
      tagLength: expected.length,
    });

    if (actual.length !== expected.length) {
      return false;
    }

    return crypto.timingSafeEqual(actual, expected);
  }

  generateOpaqueToken(bytes = 32): string {
    return crypto.randomBytes(bytes).toString('base64url');
  }

  hashToken(rawToken: string): string {
    return crypto.createHash('sha256').update(rawToken, 'utf8').digest('hex');
  }

  timingSafeEqualHex(a: string, b: string): boolean {
    if (a.length !== b.length) {
      return false;
    }
    const bufA = Buffer.from(a, 'hex');
    const bufB = Buffer.from(b, 'hex');
    if (bufA.length !== bufB.length || bufA.length === 0) {
      return false;
    }
    return crypto.timingSafeEqual(bufA, bufB);
  }

  private deriveArgon2id(
    password: string,
    nonce: Buffer,
    opts: { memory: number; passes: number; parallelism: number; tagLength: number },
  ): Promise<Buffer> {
    const argon2Fn = (
      crypto as unknown as {
        argon2: (
          algorithm: 'argon2id',
          parameters: {
            message: string;
            nonce: Buffer;
            memory: number;
            passes: number;
            parallelism: number;
            tagLength: number;
          },
          callback: (err: Error | null, key: Buffer) => void,
        ) => void;
      }
    ).argon2;

    if (typeof argon2Fn !== 'function') {
      return Promise.reject(
        new Error(
          `Node.js >= 24.7.0 with crypto.argon2 support is required (detected ${process.version})`,
        ),
      );
    }

    return new Promise((resolve, reject) => {
      argon2Fn(
        'argon2id',
        {
          message: password,
          nonce,
          memory: opts.memory,
          passes: opts.passes,
          parallelism: opts.parallelism,
          tagLength: opts.tagLength,
        },
        (err, key) => {
          if (err) {
            reject(err);
            return;
          }
          resolve(key);
        },
      );
    });
  }
}
