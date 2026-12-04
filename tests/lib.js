// Shared helpers for the Playwright suites in this folder.
const fs = require('fs'), os = require('os'), path = require('path');

// playwright: a local install, else the global one (`npm root -g`).
function loadPlaywright() {
  try { return require('playwright'); } catch (e) {}
  try { return require(path.join(require('child_process').execSync('npm root -g', { encoding: 'utf8' }).trim(), 'playwright')); } catch (e) {}
  throw new Error('Playwright is not installed: run `npm install` in tests/ (or install it globally).');
}

const INDEX = path.resolve(__dirname, '..', 'index.html');

// The app as the suites serve it, with the page's clock pinned so "this year" is 2026 whatever day the tests run.
const CLOCK = '(function(){var R=Date,base=R.UTC(2026,11,4,12,0,0),t0=R.now();'
  + 'function D(){var a=arguments;if(!(this instanceof D))return new R(base+(R.now()-t0)).toString();'
  + 'return a.length===0?new R(base+(R.now()-t0)):new (Function.prototype.bind.apply(R,[null].concat([].slice.call(a))))();}'
  + 'D.prototype=R.prototype;D.UTC=R.UTC;D.parse=R.parse;D.now=function(){return base+(R.now()-t0);};window.Date=D;})();';
function readApp() { return fs.readFileSync(INDEX, 'utf8').replace('<head>', '<head><script>' + CLOCK + '</script>'); }

// Screenshots the suites take for eyeballing go to the temp folder, not the repo.
const shot = (name) => path.join(os.tmpdir(), 'blindspot-tests-' + name);

module.exports = { playwright: loadPlaywright(), INDEX, readApp, shot, fixtures: path.join(__dirname, 'fixtures') };
