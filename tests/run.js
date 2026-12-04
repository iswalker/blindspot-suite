#!/usr/bin/env node
// Runs every *_test.js suite in this folder one after another (each starts its own server on its own port) and
// prints a summary. Usage: node run.js [name-filter]   e.g. `node run.js tax_cg`
// Exit code is non-zero if any case fails or any suite crashes / times out.
const fs = require('fs'), path = require('path'), { spawnSync } = require('child_process');
const filter = process.argv[2] || '';
const suites = fs.readdirSync(__dirname).filter(f => /_test\.js$/.test(f) && f.indexOf(filter) !== -1).sort();
let pass = 0, fail = 0, broken = [];
const started = Date.now();
suites.forEach(f => {
  const r = spawnSync(process.execPath, [path.join(__dirname, f)], { encoding: 'utf8', timeout: 300000, cwd: __dirname });
  const out = (r.stdout || '') + (r.stderr || '');
  const p = (out.match(/^PASS /gm) || []).length, x = (out.match(/^FAIL /gm) || []).length;
  pass += p; fail += x;
  const crashed = r.status !== 0 && x === 0;       // died before reporting (exception, timeout)
  if (crashed) broken.push(f);
  console.log((x || crashed ? 'FAIL ' : 'ok   ') + f.padEnd(34) + p + ' passed' + (x ? ', ' + x + ' FAILED' : '') + (crashed ? '  (crashed or timed out)' : ''));
  if (x || crashed) out.split('\n').filter(l => /^FAIL |Error|error:/.test(l)).slice(0, 8).forEach(l => console.log('       ' + l.slice(0, 220)));
});
console.log('\n' + suites.length + ' suites, ' + pass + ' passed, ' + fail + ' failed' + (broken.length ? ', ' + broken.length + ' crashed' : '') + ' in ' + Math.round((Date.now() - started) / 1000) + 's');
process.exit(fail || broken.length ? 1 : 0);
