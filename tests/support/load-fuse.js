/**
 * Test-only loader for the real vendored Fuse.js bundle.
 *
 * `src/vendor/fuse.min.js` is a minified UMD file: it is not an ES module, and it only assigns to
 * the global object when it detects neither CommonJS nor AMD. It is therefore evaluated with
 * `node:vm` instead of being imported.
 *
 * The module under test reads `window.Fuse`, so the loaded constructor is exposed through a
 * `window` global that the tests install explicitly.
 */

import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const VENDOR_PATH = fileURLToPath(new URL('../../src/vendor/fuse.min.js', import.meta.url));

/**
 * Evaluate the vendored UMD bundle and return its `Fuse` export.
 * The vendor file is read as-is, never copied or modified.
 *
 * Two details matter:
 * - The bundle runs in this realm (`vm.runInThisContext`, not a separate sandbox), so the arrays
 *   Fuse returns share this realm's `Array` prototype and can be compared with `deepStrictEqual`.
 * - It is wrapped in a function whose `exports`, `module` and `define` are shadowed, so the UMD
 *   header always takes its global-assignment branch and its top-level `var` declarations stay out
 *   of the global scope.
 * @returns {Function}
 */
export function loadVendoredFuse() {
  const source = readFileSync(VENDOR_PATH, 'utf8');
  const wrapped = `(function () { var exports, module, define;\n${source}\n}).call(globalThis);`;

  vm.runInThisContext(wrapped, { filename: VENDOR_PATH });

  const Fuse = globalThis.Fuse;

  if (typeof Fuse !== 'function') {
    throw new Error(
      `Could not load the vendored Fuse from ${VENDOR_PATH}: no global "Fuse" export was produced.`
    );
  }

  return Fuse;
}

/**
 * Make `window.Fuse` visible to the module under test.
 * @param {Function} Fuse
 */
export function installWindowFuse(Fuse) {
  globalThis.window = { Fuse };
}

/**
 * Expose a `window` that exists but carries no `Fuse`, which is how the failure looks in a browser
 * when the vendor script tag is missing.
 */
export function installWindowWithoutFuse() {
  globalThis.window = {};
}
