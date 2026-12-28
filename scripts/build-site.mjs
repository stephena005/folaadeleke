#!/usr/bin/env node
// Copies the published files (scripts/lib/publish-list.mjs) into dist/,
// which wrangler.jsonc deploys. Only tracked files are copied, so nothing
// local or gitignored can reach the site.
//
//   node scripts/build-site.mjs

import { execFileSync } from 'node:child_process';
import { copyFileSync, mkdirSync, rmSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { classify } from './lib/publish-list.mjs';

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const out = join(repoRoot, 'dist');
const tracked = execFileSync('git', ['ls-files', '-z'], { cwd: repoRoot, encoding: 'utf8', maxBuffer: 64 << 20 })
  .split('\0').filter(Boolean);

rmSync(out, { recursive: true, force: true });
let published = 0;
for (const path of tracked) {
  if (classify(path) !== 'publish') continue;
  mkdirSync(dirname(join(out, path)), { recursive: true });
  copyFileSync(join(repoRoot, path), join(out, path));
  published++;
}
console.log(`build-site: ${published} of ${tracked.length} tracked files copied to dist/.`);
