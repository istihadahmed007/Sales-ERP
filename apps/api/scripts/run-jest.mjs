import { createRequire } from 'node:module';

process.env.NODE_ENV = process.env.NODE_ENV || 'test';

const require = createRequire(import.meta.url);
const jestBin = require.resolve('jest/bin/jest');

process.argv = [process.argv[0], jestBin, ...process.argv.slice(2)];
require(jestBin);
