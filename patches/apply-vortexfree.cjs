#!/usr/bin/env node
'use strict';

/**
 * Applies the VortexFree edits to an extracted Vortex 2.12.0 app directory.
 *
 * Expected input: a directory that contains main.cjs, preload.cjs and
 * renderer.js from the official Vortex 2.12.0 Windows build (for example
 * the result of extracting resources/app.asar).
 *
 * The edits are exact-string replacements against the compiled 2.12.0
 * bundle, so they are version specific on purpose. Each anchor must match
 * exactly once or the script aborts without writing anything.
 */

const fs = require('node:fs');
const path = require('node:path');

const SNIPPET_DIR = path.join(__dirname, 'snippets');
const snippet = (name) => fs.readFileSync(path.join(SNIPPET_DIR, name), 'utf8');

function replaceOnce(source, search, replacement, label) {
  const first = source.indexOf(search);
  if (first === -1) {
    throw new Error(`anchor not found for ${label} (is this a Vortex 2.12.0 bundle?)`);
  }
  if (source.indexOf(search, first + search.length) !== -1) {
    throw new Error(`anchor matched more than once for ${label}`);
  }
  return source.replace(search, () => replacement);
}

function patchMain(source) {
  const withHelpers = replaceOnce(
    source,
    'function Uo(e){',
    snippet('main-helpers.txt') + 'function Uo(e){',
    'main helpers',
  );
  return replaceOnce(
    withHelpers,
    snippet('main-handler-old.txt'),
    snippet('main-handler-new.txt'),
    'main IPC handler',
  );
}

function patchPreload(source) {
  return replaceOnce(
    source,
    snippet('preload-old.txt'),
    snippet('preload-new.txt'),
    'preload shell.openUrlInApp',
  );
}

function patchRenderer(source) {
  const withDownload = replaceOnce(
    source,
    snippet('renderer-download-old.txt'),
    snippet('renderer-download-new.txt'),
    'renderer onDownload handler',
  );
  return replaceOnce(
    withDownload,
    snippet('renderer-effect-old.txt'),
    snippet('renderer-effect-new.txt'),
    'renderer queue-head auto-open effect',
  );
}

function applyToDir(dir) {
  const targets = [
    { file: 'main.cjs', patch: patchMain },
    { file: 'preload.cjs', patch: patchPreload },
    { file: 'renderer.js', patch: patchRenderer },
  ];

  // Compute everything first so a failed anchor never leaves a half-patched dir.
  const outputs = targets.map(({ file, patch }) => {
    const fullPath = path.join(dir, file);
    const original = fs.readFileSync(fullPath, 'utf8');
    return { fullPath, patched: patch(original) };
  });

  for (const { fullPath, patched } of outputs) {
    fs.writeFileSync(fullPath, patched);
  }

  return outputs.map(({ fullPath }) => fullPath);
}

module.exports = { applyToDir, patchMain, patchPreload, patchRenderer };

if (require.main === module) {
  const input = process.argv[2];
  if (!input) {
    console.error('Usage: node patches/apply-vortexfree.cjs <extracted-app-dir>');
    process.exit(1);
  }
  const dir = path.resolve(input);
  try {
    applyToDir(dir);
    console.log(`Patched Vortex 2.12.0 files in ${dir}`);
  } catch (err) {
    console.error(`Patch failed: ${err.message}`);
    process.exit(1);
  }
}
