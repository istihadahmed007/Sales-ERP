import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

const rootDir = process.cwd();
const devTemplate = path.join(rootDir, '.env.development.example');
const testTemplate = path.join(rootDir, '.env.test.example');
const webDevTemplate = path.join(rootDir, 'apps', 'web', '.env.development.example');
const webTestTemplate = path.join(rootDir, 'apps', 'web', '.env.test.example');

function materializeEnvFile(src, dest, replacements, overwrite = false) {
  if (!fs.existsSync(src)) {
    console.warn(`[env:init] Source template missing: ${src}`);
    return;
  }
  if (!overwrite && fs.existsSync(dest)) {
    console.log(`[env:init] Exists, skipping: ${path.relative(rootDir, dest)}`);
    return;
  }

  let content = fs.readFileSync(src, 'utf8');
  for (const [placeholder, value] of Object.entries(replacements)) {
    content = content.split(placeholder).join(value);
  }

  fs.mkdirSync(path.dirname(dest), { recursive: true });
  fs.writeFileSync(dest, content, { encoding: 'utf8', mode: 0o600 });
  console.log(`[env:init] ${overwrite ? 'Updated' : 'Created'}: ${path.relative(rootDir, dest)}`);
}

const force = process.argv.includes('--force');

const devSecrets = {
  REPLACE_WITH_LOCAL_POSTGRES_PASSWORD: `sf_local_${crypto.randomBytes(12).toString('hex')}`,
  REPLACE_WITH_RANDOM_32_CHAR_LOCAL_ACCESS_SECRET: crypto.randomBytes(32).toString('hex'),
  REPLACE_WITH_RANDOM_32_CHAR_LOCAL_REFRESH_SECRET: crypto.randomBytes(32).toString('hex'),
};

const testSecrets = {
  REPLACE_WITH_LOCAL_POSTGRES_PASSWORD: devSecrets.REPLACE_WITH_LOCAL_POSTGRES_PASSWORD,
  REPLACE_WITH_RANDOM_32_CHAR_TEST_ACCESS_SECRET: crypto.randomBytes(32).toString('hex'),
  REPLACE_WITH_RANDOM_32_CHAR_TEST_REFRESH_SECRET: crypto.randomBytes(32).toString('hex'),
};

materializeEnvFile(devTemplate, path.join(rootDir, '.env'), devSecrets, force);
materializeEnvFile(devTemplate, path.join(rootDir, '.env.development'), devSecrets, force);
materializeEnvFile(devTemplate, path.join(rootDir, 'apps', 'api', '.env'), devSecrets, force);
materializeEnvFile(testTemplate, path.join(rootDir, '.env.test'), testSecrets, force);
materializeEnvFile(webDevTemplate, path.join(rootDir, 'apps', 'web', '.env.local'), {}, force);
materializeEnvFile(webDevTemplate, path.join(rootDir, 'apps', 'web', '.env.development'), {}, force);
materializeEnvFile(webTestTemplate, path.join(rootDir, 'apps', 'web', '.env.test'), {}, force);
