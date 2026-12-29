'use strict';

// Static + behavioural checks for the Organisation & Tasks navigation
// performance work. Run: node scripts/check-navigation-performance.js

const fs = require('fs');
const path = require('path');
const vm = require('vm');

const root = path.resolve(__dirname, '..');
const code = fs.readFileSync(path.join(root, 'Code.gs'), 'utf8');
const index = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
const board = fs.readFileSync(path.join(root, 'board.html'), 'utf8');

const checks = [];
function check(name, condition) { checks.push({ name: name, ok: !!condition }); }

// ---- Server: combined bootstrap + bulk reads --------------------------------
const combinedMatch = code.match(/function getOrgModuleBootstrap\(\) \{[\s\S]*?\n\}/);
const combined = combinedMatch ? combinedMatch[0] : '';
check('Code.gs exposes getOrgModuleBootstrap()', combined.length > 0);
check('combined bootstrap reads snapshot from already-read tables', /buildOrgSnapshotFromTables_\(/.test(combined) && /assembleOperationalTasks_\(/.test(combined));
check('combined bootstrap returns tasks in same response', /tasks:\s*jsonSafe_\(views\)/.test(combined));
check('org snapshot has a from-tables helper', /function buildOrgSnapshotFromTables_\(/.test(code));
check('task assembly has a from-tables helper', /function assembleOperationalTasks_\(/.test(code));

// ---- Client: OrgModule uses one cached call, lazy projects -----------------
const orgStart = index.indexOf('function OrgModule(');
const orgEnd = index.indexOf('function OrgTaskTable(', orgStart);
const orgModule = index.slice(orgStart, orgEnd);
check('OrgModule loads via single getOrgModuleBootstrap cache call',
  /serverCache\.call\("getOrgModuleBootstrap"/.test(orgModule));
check('OrgModule no longer sequentially calls bootstrap/tasks/projects',
  !/callServer\("getOrganisationBootstrap"\)/.test(orgModule) &&
  !/callServer\("getOperationalTasks"/.test(orgModule) &&
  !/callServer\("getProjectOptions"/.test(orgModule));
check('project options are loaded lazily with cache',
  /ensureProjects/.test(orgModule) && /serverCache\.call\("getProjectOptions"/.test(orgModule));
check('OrgModule has stale-load guard', /loadSeqRef/.test(orgModule));
check('task detail has stale-response guard', /taskDetailSeqRef/.test(orgModule));
check('refresh invalidates cache and forces fresh load',
  /serverCache\.invalidate\(\);/.test(orgModule) && /load\(\{ force: true \}\)/.test(orgModule));
check('new instruction refresh path stays wired', /onCreated=\{async function \(\) \{ setTaskForm\(null\); await refresh\(\); \}\}/.test(orgModule));

// ---- Client: Activity panel states -----------------------------------------
const posStart = index.indexOf('function PositionDrawer(');
const posEnd = index.indexOf('function OrgTaskForm(', posStart);
const posDrawer = index.slice(posStart, posEnd);
check('PositionDrawer shows local loading status with exact text',
  /Memuatkan aktiviti…/.test(posDrawer) && /role="status"/.test(posDrawer) && /aria-live="polite"/.test(posDrawer) && /aria-busy="true"/.test(posDrawer));
check('PositionDrawer distinguishes failure state and retry',
  /Gagal memuatkan aktiviti\./.test(posDrawer) && /role="alert"/.test(posDrawer) && /onClick=\{onRetry\}/.test(posDrawer) && />Cuba lagi</.test(posDrawer));
check('PositionDrawer keeps tabs and empty state',
  /"Diterima"/.test(posDrawer) && /"Dikeluarkan"/.test(posDrawer) && /"Selesai"/.test(posDrawer) && /Tiada rekod\./.test(posDrawer));
check('PositionDrawer close remains in shared Drawer',
  /aria-label="Tutup"/.test(index) && /<Drawer title=\{node\.position/.test(posDrawer));
check('OrgModule passes loading/error/retry into PositionDrawer',
  /loading=\{tasksLoading && !tasksLoaded\}/.test(orgModule) && /error=\{!tasksLoaded \? tasksError : ""\}/.test(orgModule) && /onRetry=\{function \(\) \{ load\(\{ force: true \}\); \}\}/.test(orgModule));

// ---- Client: shared cache layer --------------------------------------------
['index.html', 'board.html'].forEach(function (name) {
  const html = name === 'index.html' ? index : board;
  check(name + ': has shared session cache with in-flight dedupe',
    /const serverCache = \(function \(\)/.test(html) && /pending\.has\(key\)/.test(html) && /pending\.set\(key, request\)/.test(html));
  check(name + ': cache invalidates version on mutation/refresh',
    /version \+= 1/.test(html) && /startedAtVersion === version/.test(html));
});
check('board loads combined bootstrap through cache (single RPC)',
  /serverCache\.call\("getOrgModuleBootstrap"/.test(board) &&
  !/callServer\("getOrganisationBootstrap"\)/.test(board) &&
  !/callServer\("getOperationalTasks"/.test(board) &&
  !/callServer\("getProjectOptions"\)/.test(board));
check('board has stale-load and detail-response guards',
  /loadSeqRef/.test(board) && /detailSeqRef/.test(board));
check('board refresh invalidates cache and forces reload',
  /serverCache\.invalidat(?:e|ion)\(/.test(board) && /load\(\{ force: true \}\)/.test(board));
check('Overview + Calendar reuse cached read pattern',
  /serverCache\.call\("getOperationalTaskSummary"/.test(index) && /serverCache\.call\("getOperationalTasks"/.test(index));
check('admin bootstrap reads use cache and force after mutations',
  /serverCache\.call\("getOrganisationBootstrap", \[\], \{ ttl: 60000 \}\)/.test(index) &&
  /serverCache\.call\("getOrganisationBootstrap", \[\], \{ force: !!force, ttl: 60000 \}\)/.test(index));
check('counts are memoized to reduce re-render work',
  /const countsByNode = useMemo/.test(index) && /const countsByNode = useMemo/.test(board));

// ---- Behavioural test of the actual serverCache implementation -------------
function extractCache(html) {
  const start = html.indexOf('const SERVER_CACHE_TTL_MS = 30000;');
  const end = html.indexOf('})();', start);
  if (start < 0 || end < 0) throw new Error('serverCache block not found');
  return html.slice(start, end + 5) + '\nserverCache;';
}

async function testCache(html, label) {
  let calls = 0;
  let resolvers = [];
  let shouldFail = false;
  const context = {
    JSON: JSON,
    Date: Date,
    Map: Map,
    Array: Array,
    Promise: Promise,
    setTimeout: setTimeout,
    clearTimeout: clearTimeout,
    callServer: function (name, args) {
      calls += 1;
      return new Promise(function (resolve, reject) {
        resolvers.push({ resolve: resolve, reject: reject, name: name });
        if (!shouldFail) {
          // resolved manually by tests; see flush
        }
      });
    }
  };
  vm.createContext(context);
  const cache = vm.runInContext(extractCache(html), context);

  // 1. In-flight dedupe: two identical calls share one request.
  const p1 = cache.call('demo', [1]);
  const p2 = cache.call('demo', [1]);
  check(label + ': concurrent duplicate call shares one request', calls === 1 && p1 === p2);
  resolvers.shift().resolve({ value: 1 });
  const r1 = await p1;
  const r2 = await p2;
  check(label + ': both callers receive same result', r1.value === 1 && r2.value === 1);

  // 2. Fresh cache hit avoids another request.
  const r3 = await cache.call('demo', [1]);
  check(label + ': fresh cache hit avoids network call', calls === 1 && r3.value === 1);

  // 3. Force bypasses cache.
  const pf = cache.call('demo', [1], { force: true });
  check(label + ': force starts fresh request', calls === 2);
  resolvers.shift().resolve({ value: 2 });
  const rf = await pf;
  check(label + ': force result replaces cache', rf.value === 2 && (await cache.call('demo', [1])).value === 2);

  // 4. Error is not cached and can be retried.
  const pe = cache.call('fail', []);
  resolvers.shift().reject(new Error('boom'));
  let failed = false;
  try { await pe; } catch (e) { failed = /boom/.test(e.message); }
  const pretry = cache.call('fail', []);
  check(label + ': failed response is not cached and retry issues new request', failed && calls === 4);
  resolvers.shift().resolve({ ok: true });
  const rr = await pretry;
  check(label + ': retry succeeds after failure', rr.ok === true);

  // 5. Invalidate prevents late response from repopulating cache.
  const pold = cache.call('stale', []);
  cache.invalidate();
  resolvers.shift().resolve({ value: 'old' });
  await pold;
  const pnew = cache.call('stale', []);
  check(label + ': late response after invalidate is not cached', calls === 6);
  resolvers.shift().resolve({ value: 'new' });
  const rn = await pnew;
  check(label + ': new request after invalidate returns fresh value', rn.value === 'new');

  // 6. Peek returns fresh value and expires later.
  check(label + ': peek exposes fresh cache value', cache.peek('stale', []).value === 'new');
}

(async function main() {
  await testCache(index, 'index serverCache');
  await testCache(board, 'board serverCache');
  checks.forEach(function (item) { console.log((item.ok ? 'PASS' : 'FAIL') + ' - ' + item.name); });
  const failed = checks.filter(function (item) { return !item.ok; });
  if (failed.length) {
    console.error(failed.length + ' navigation performance check(s) failed');
    process.exit(1);
  }
  console.log('All ' + checks.length + ' navigation performance checks passed.');
})().catch(function (error) {
  console.error(error);
  process.exit(1);
});
