#!/usr/bin/env node
'use strict';

/**
 * Builds a ready-to-run VortexFree folder from an installed official
 * Vortex 2.12.0 (Windows x64) directory.
 *
 *   node scripts/build.cjs "<official Vortex install dir>" "<new output dir>"
 *
 * The script:
 *   1. copies the official install (minus its app.asar / app.asar.unpacked),
 *   2. extracts the official resources/app.asar to a temp folder,
 *   3. applies the VortexFree patches (patches/apply-vortexfree.cjs),
 *   4. repacks the patched app into <output>/resources/app.asar (with the
 *      same unpacked directories) and drops the launchers in <output>.
 *
 * The output directory must not exist yet (or be empty) so nothing official
 * gets overwritten.
 */

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createPackageWithOptions, extractAll } = require('@electron/asar');
const { applyToDir } = require('../patches/apply-vortexfree.cjs');

const UNPACK_DIRS = '{assets,bundledPlugins,duckdb-extensions,node_modules}';
const LAUNCHERS = ['VortexFree.cmd', 'VortexFree-ForceFreeFlow.cmd'];

function fail(message) {
  console.error(`Error: ${message}`);
  process.exit(1);
}

async function main() {
  const [sourceArg, outArg] = process.argv.slice(2);
  if (!sourceArg || !outArg) {
    console.error('Usage: node scripts/build.cjs "<official Vortex install dir>" "<new output dir>"');
    process.exit(1);
  }

  const sourceDir = path.resolve(sourceArg);
  const outDir = path.resolve(outArg);
  const sourceAsar = path.join(sourceDir, 'resources', 'app.asar');

  if (!fs.existsSync(sourceAsar)) {
    fail(`resources/app.asar not found in ${sourceDir}. Point this at an installed Vortex 2.12.0 folder.`);
  }
  if (outDir === sourceDir || sourceDir.startsWith(outDir + path.sep) || outDir.startsWith(sourceDir + path.sep)) {
    fail('the output directory must be separate from the official Vortex directory');
  }
  if (fs.existsSync(outDir) && fs.readdirSync(outDir).length > 0) {
    fail(`output directory already exists and is not empty: ${outDir}`);
  }

  console.log(`Official Vortex source : ${sourceDir}`);
  console.log(`VortexFree output      : ${outDir}`);

  // 1. Extract the official app.asar into a staging dir and patch it.
  const staging = fs.mkdtempSync(path.join(os.tmpdir(), 'vortexfree-build-'));
  try {
    console.log('Extracting official app.asar...');
    await extractAll(sourceAsar, staging);
    applyToDir(staging);
    console.log('Patches applied.');

    // 2. Copy the official install without the original asar payloads.
    console.log('Copying official Vortex files...');
    fs.mkdirSync(outDir, { recursive: true });
    const skip = (src) => {
      const rel = path.relative(sourceDir, src).split(path.sep).join('/');
      if (rel === 'resources/app' || rel === 'resources/app.asar' || rel === 'resources/app.asar.unpacked') return false;
      if (rel.startsWith('resources/app.asar.unpacked/')) return false;
      return true;
    };
    fs.cpSync(sourceDir, outDir, { recursive: true, filter: skip });

    // 3. Repack the patched app in the same layout the official 2.12.0 build
    //    needs (root code inside app.asar; assets/plugins/native modules unpacked).
    const outResources = path.join(outDir, 'resources');
    fs.mkdirSync(outResources, { recursive: true });
    console.log('Repacking patched app.asar...');
    await createPackageWithOptions(staging, path.join(outResources, 'app.asar'), {
      unpackDir: UNPACK_DIRS,
    });

    // 4. Drop in the launchers.
    const launcherDir = path.join(__dirname, '..', 'launchers');
    for (const name of LAUNCHERS) {
      fs.copyFileSync(path.join(launcherDir, name), path.join(outDir, name));
    }

    console.log('');
    console.log('Done. Run VortexFree from:');
    console.log(`  ${path.join(outDir, 'VortexFree.cmd')}`);
    console.log('or launch the Vortex.exe in that folder.');
  } finally {
    fs.rmSync(staging, { recursive: true, force: true });
  }
}

main().catch((err) => fail(err && err.message ? err.message : String(err)));
