import fs from 'node:fs';
import path from 'node:path';

const rootDir = process.cwd();
const rootTemplate = path.join(rootDir, '.env.example');
const rootEnv = path.join(rootDir, '.env');
const apiEnv = path.join(rootDir, 'apps', 'api', '.env');
const webEnv = path.join(rootDir, 'apps', 'web', '.env.local');
const webDevTemplate = path.join(rootDir, 'apps', 'web', '.env.development.example');

function copyIfMissing(src, dest, overwrite = false) {
  if (!fs.existsSync(src)) {
    console.warn(`[env:init] Source template missing: ${src}`);
    return;
  }
  if (!overwrite && fs.existsSync(dest)) {
    console.log(`[env:init] Exists, skipping: ${path.relative(rootDir, dest)}`);
    return;
  }
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  fs.copyFileSync(src, dest);
  console.log(`[env:init] ${overwrite ? 'Updated' : 'Created'}: ${path.relative(rootDir, dest)}`);
}

const force = process.argv.includes('--force');
copyIfMissing(rootTemplate, rootEnv, force);
copyIfMissing(rootTemplate, apiEnv, force);
copyIfMissing(webDevTemplate, webEnv, force);
