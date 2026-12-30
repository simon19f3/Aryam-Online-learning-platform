const { existsSync } = require('node:fs');
const { join } = require('node:path');
const { spawnSync } = require('node:child_process');

// Prisma's Windows postinstall can leave the engines in @prisma/engines
// while the CLI tries to download another copy. Reuse the installed pair.
if (process.platform === 'win32') {
  const dir = join(__dirname, '..', 'node_modules', '@prisma', 'engines');
  const library = join(dir, 'query_engine-windows.dll.node');
  const binary = join(dir, 'schema-engine-windows.exe');
  if (existsSync(library) && existsSync(binary)) {
    process.env.PRISMA_QUERY_ENGINE_LIBRARY ??= library;
    process.env.PRISMA_SCHEMA_ENGINE_BINARY ??= binary;
  }
}

const result = spawnSync(process.execPath, ['node_modules/prisma/build/index.js', 'generate', ...process.argv.slice(2)], {
  stdio: 'inherit',
});
if (result.error) throw result.error;
process.exitCode = result.status ?? 1;
