'use strict';

// Automated checks for the read-only Beban Penyeliaan module.
// Uses synthetic fixtures only: no real names, identity numbers or raw source rows.
// Run: node scripts/check-supervision-beban.js

const fs = require('fs');
const path = require('path');
const vm = require('vm');

const root = path.resolve(__dirname, '..');
const server = fs.readFileSync(path.join(root, 'Supervision.gs'), 'utf8');
const index = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
const clientMatch = index.match(/\/\* supervision-view:start \*\/([\s\S]*?)\/\* supervision-view:end \*\//);
const client = clientMatch ? clientMatch[1] : '';
const code = fs.readFileSync(path.join(root, 'Code.gs'), 'utf8');

const checks = [];
function check(name, condition) { checks.push({ name: name, ok: !!condition }); }

/* ------------------------------------------------------------------ *
 * Load server code into a sandbox for pure + entry-point tests
 * ------------------------------------------------------------------ */
const hooks = {
  identityCalls: 0,
  openCalls: 0,
  scriptProps: {},
  openError: null,
  identityError: null,
  spreadsheet: null,
  openById: function (id) {
    hooks.openCalls += 1;
    if (hooks.openError) throw hooks.openError;
    if (!hooks.spreadsheet) throw new Error('missing fake spreadsheet');
    return hooks.spreadsheet;
  },
  response_: function (payload) { return Object.assign({ ok: true }, payload); },
  jsonSafe_: function (value) { return JSON.parse(JSON.stringify(value === undefined ? null : value)); },
  orgIdentity_: function () {
    hooks.identityCalls += 1;
    if (hooks.identityError) throw hooks.identityError;
    return { identity: { email: 'synthetic@unisia.example' }, role: 'STAFF' };
  },
  PropertiesService: {
    getScriptProperties: function () {
      return {
        getProperty: function (key) { return Object.prototype.hasOwnProperty.call(hooks.scriptProps, key) ? hooks.scriptProps[key] : null; }
      };
    }
  },
  SpreadsheetApp: {
    openById: function (id) { return hooks.openById(id); }
  },
  HtmlService: {
    createHtmlOutputFromFile: function () { return { getContent: function () { return ''; } }; }
  }
};

const sandbox = {
  console: console,
  JSON: JSON,
  Math: Math,
  Date: Date,
  Object: Object,
  Array: Array,
  Number: Number,
  String: String,
  Boolean: Boolean,
  RegExp: RegExp,
  isFinite: isFinite,
  isNaN: isNaN,
  response_: hooks.response_,
  jsonSafe_: hooks.jsonSafe_,
  orgIdentity_: hooks.orgIdentity_,
  PropertiesService: hooks.PropertiesService,
  SpreadsheetApp: hooks.SpreadsheetApp,
  HtmlService: hooks.HtmlService
};
vm.createContext(sandbox);
vm.runInContext(
  server + '\nthis.__supervision = { buildSupervisionBebanFromSource_: buildSupervisionBebanFromSource_, getSupervisionBeban: getSupervisionBeban, supervisionParseCount_: supervisionParseCount_, supervisionSanitizeFilters_: supervisionSanitizeFilters_ };',
  sandbox
);
const api = sandbox.__supervision;

/* ------------------------------------------------------------------ *
 * Synthetic fixtures
 * ------------------------------------------------------------------ */
function primaryRow(key, faculty, nec, total, main, co, status) {
  return ['', key, '', faculty, nec, total, main, co, status];
}
const primaryHeaders = ['', ' NOKP/PASSPORT ', 'NAMA PENYELIA', 'FAKULTI ', 'NEC', 'BIL PENYELIAAN AKTIF ', 'BIL PENYELIA UTAMA', 'BIL PENYELIA BERSAMA', 'STATUS STAF '];
const primaryRows = [
  ['', '', '', '', '', '', '', '', ''],
  primaryRow(' SYN-A ', ' Fakulti Alfa ', ' Bidang, Dengan Koma ', ' 5 ', ' 3 ', '2', 'AKTIF '),
  primaryRow('SYN-A', 'Fakulti Alfa', 'NEC Kedua', '2', '2', '0', 'AKTIF'),
  primaryRow('SYN-B', 'Fakulti Alfa', '', ' 3', '1', '2', 'AKTIF'),
  primaryRow('SYN-C', 'Fakulti Beta', 'Bidang, Dengan Koma', '5', '1', '4', 'TIDAK AKTIF'),
  primaryRow('SYN-D', 'Fakulti Beta', 'NEC Kedua', '0', '0', '0', 'AKTIF'),
  primaryRow('SYN-E', 'Fakulti Gama', 'NEC Ketiga', '4', '3', '1', 'AKTIF'),
  primaryRow('SYN-E', 'Fakulti Gama', 'NEC Ketiga', '9', '9', '0', 'AKTIF'), // duplicate key -> excluded
  primaryRow('SYN-F', 'Fakulti Alfa', 'NEC Ketiga', 'abc', '1', '1', 'AKTIF'), // invalid count -> excluded
  primaryRow('SYN-G', 'Fakulti Alfa', 'NEC Ketiga', '-2', '0', '0', 'AKTIF'), // negative -> excluded
  primaryRow('SYN-H', 'Fakulti Beta', 'NEC Ketiga', '4', '3', '0', 'AKTIF') // total vs role mismatch -> flagged, included
];
const rosterHeaders = ['', 'NOKP/PASSPORT', 'NAMA STAF AKADEMIK', 'FAKULTI'];
const rosterRows = [
  ['', 'SYN-A', '', 'Fakulti Alfa'],
  ['', 'SYN-A', '', 'Fakulti Alfa'], // duplicate roster row ignored
  ['', 'SYN-B', '', 'Fakulti Alfa'],
  ['', 'SYN-C', '', 'Fakulti Alfa'], // roster faculty differs from source -> conflict
  ['', 'SYN-X', '', 'Fakulti Alfa'], // no assignments
  ['', 'SYN-D', '', 'Fakulti Beta'], // zero recorded assignments
  ['', 'SYN-H', '', 'Fakulti Beta'],
  ['', 'SYN-E', '', 'Fakulti Gama'],
  ['', 'SYN-Z', '', 'Fakulti Gama'], // no assignments
  ['', 'SYN-Q', '', 'Fakulti Delta'] // roster-only faculty, no source rows
];
const referenceHeaders = ['', 'NOKP/PASSPORT', 'NAMA PENYELIA', 'FAKULTI', 'BIL PENYELIAAN AKTIF', 'BIL PENYELIA UTAMA', 'BIL PENYELIA BERSAMA', 'STATUS STAF'];
const referenceRows = [
  ['', 'REF-1', '', 'Fakulti Rujukan', '23', '13', '9', 'AKTIF']
];

function buildSource(overrides) {
  return Object.assign({
    primary: { headers: primaryHeaders, rows: primaryRows },
    roster: { headers: rosterHeaders, rows: rosterRows },
    reference: { headers: referenceHeaders, rows: referenceRows }
  }, overrides || {});
}

/* ------------------------------------------------------------------ *
 * Pure builder checks
 * ------------------------------------------------------------------ */
const base = api.buildSupervisionBebanFromSource_(buildSource(), { metric: 'all', status: '', faculty: '', nec: '' });
check('trimmed header mapping + numeric text counts + blank NEC + comma NEC label',
  base.state === 'ready' && base.options.necs.indexOf('Bidang, Dengan Koma') !== -1 && base.options.necs.indexOf('NEC tidak dinyatakan') !== -1);
check('all assignments reconcile across faculty heatmap and NEC matrix (synthetic)',
  base.summary.assignments === 23 &&
  base.facultyHeatmap.reduce(function (sum, row) { return sum + row.count; }, 0) === 23 &&
  base.necHeatmap.grandTotal === 23 &&
  base.necHeatmap.rowTotals.reduce(function (a, b) { return a + b; }, 0) === 23 &&
  base.necHeatmap.colTotals.reduce(function (a, b) { return a + b; }, 0) === 23);
check('faculty and NEC counts match synthetic expected values',
  base.summary.faculties === 3 && base.summary.necs === 4 &&
  JSON.stringify(base.facultyHeatmap.map(function (r) { return [r.faculty, r.count]; })) === JSON.stringify([['Fakulti Alfa', 10], ['Fakulti Beta', 9], ['Fakulti Gama', 4]]) &&
  JSON.stringify(base.necHeatmap.colTotals) === JSON.stringify([10, 2, 8, 3]) &&
  base.necHeatmap.max === 5);
check('role totals reconcile with synthetic fixture',
  base.summary.roleTotals.all === 23 && base.summary.roleTotals.main === 13 && base.summary.roleTotals.co === 9);
check('duplicate key, invalid count, discrepancy and blank NEC flags are reported',
  base.quality.rowsRead === 10 && base.quality.validRows === 7 &&
  base.quality.excludedDuplicateKeyRows === 1 &&
  base.quality.excludedInvalidCountRows === 2 &&
  base.quality.totalRoleMismatchRows === 1 &&
  base.quality.blankNecRows === 1);
check('invalid count rows and duplicate-key rows are excluded from totals',
  base.facultyHeatmap.filter(function (r) { return r.faculty === 'Fakulti Gama'; })[0].count === 4 &&
  base.summary.roleTotals.all === 23);
check('same person across multiple NEC rows counts once as a unique supervisor',
  base.summary.uniqueSupervisors === 6 &&
  base.roster.matchedSupervisors === 6);
check('roster metrics: roster faculty used for matched staff, conflict flagged, zeros counted',
  base.roster.available === true &&
  base.roster.activeStaff === 9 &&
  base.roster.conflictSupervisors === 1 &&
  base.roster.duplicateRows === 1 &&
  base.roster.facultyCount === 4 &&
  base.roster.facultiesOnlyInRoster === 1 &&
  JSON.stringify(base.facultyHeatmap.map(function (r) { return [r.activeStaff, r.averageAssignments, r.zeroAssignmentStaff]; })) === JSON.stringify([[4, 3.75, 1], [2, 2, 1], [2, 2, 1]]));
check('faculty roster numerator uses roster faculty for conflicted staff (Alfa numerator 15)',
  base.facultyHeatmap[0].rosterAssignments === 15 && base.facultyHeatmap[1].rosterAssignments === 4);
check('reference tab is reconciliation only and matched in synthetic fixture',
  base.reconciliation.available === true && base.reconciliation.matched === true &&
  base.reconciliation.primary.total === 23 && base.reconciliation.reference.total === 23 &&
  base.summary.assignments === base.reconciliation.primary.total);
const mismatchReference = api.buildSupervisionBebanFromSource_(buildSource({
  reference: { headers: referenceHeaders, rows: [['', 'REF-1', '', 'Fakulti Rujukan', '24', '13', '9', 'AKTIF']] }
}), {});
check('reconciliation mismatch is flagged with delta and does not change dashboard total',
  mismatchReference.reconciliation.available === true && mismatchReference.reconciliation.matched === false &&
  mismatchReference.reconciliation.delta.total === -1 && mismatchReference.summary.assignments === 23);

const mainResult = api.buildSupervisionBebanFromSource_(buildSource(), { metric: 'main' });
check('Penyelia Utama metric uses BIL PENYELIA UTAMA',
  mainResult.summary.assignments === 13 && mainResult.facultyHeatmap[0].count === 6);
const coResult = api.buildSupervisionBebanFromSource_(buildSource(), { metric: 'co' });
check('Penyelia Bersama metric uses BIL PENYELIA BERSAMA',
  coResult.summary.assignments === 9 && coResult.facultyHeatmap[1].count === 4);

const aktif = api.buildSupervisionBebanFromSource_(buildSource(), { status: 'AKTIF' });
check('Status Staf filter AKTIF narrows totals and keeps roster metrics independent',
  aktif.summary.assignments === 18 && aktif.summary.uniqueSupervisors === 5 &&
  aktif.facultyHeatmap[1].count === 4 &&
  aktif.facultyHeatmap[0].averageAssignments === 3.75 && aktif.facultyHeatmap[2].zeroAssignmentStaff === 1);
const tidakAktif = api.buildSupervisionBebanFromSource_(buildSource(), { status: 'TIDAK AKTIF' });
check('Status Staf filter TIDAK AKTIF is separate from metric and roles',
  tidakAktif.summary.assignments === 5 && tidakAktif.summary.uniqueSupervisors === 1 &&
  tidakAktif.summary.roleTotals.all === 5 && tidakAktif.summary.roleTotals.main === 1 && tidakAktif.summary.roleTotals.co === 4 &&
  tidakAktif.facultyHeatmap[0].averageAssignments === 3.75);
const facultyBeta = api.buildSupervisionBebanFromSource_(buildSource(), { faculty: 'Fakulti Beta' });
check('faculty filter narrows both heatmaps and roster metrics scope',
  facultyBeta.summary.faculties === 1 && facultyBeta.facultyHeatmap.length === 1 &&
  facultyBeta.facultyHeatmap[0].faculty === 'Fakulti Beta' && facultyBeta.facultyHeatmap[0].count === 9 &&
  facultyBeta.facultyHeatmap[0].activeStaff === 2 && facultyBeta.facultyHeatmap[0].averageAssignments === 2 &&
  facultyBeta.necHeatmap.rows.length === 1 && facultyBeta.necHeatmap.grandTotal === 9);
const necFiltered = api.buildSupervisionBebanFromSource_(buildSource(), { nec: 'Bidang, Dengan Koma' });
check('NEC filter preserves full label with comma, narrows matrix and leaves roster metrics independent',
  necFiltered.summary.necs === 1 && necFiltered.necHeatmap.necs[0] === 'Bidang, Dengan Koma' &&
  necFiltered.summary.assignments === 10 && necFiltered.necHeatmap.grandTotal === 10 &&
  necFiltered.facultyHeatmap[0].averageAssignments === 3.75);
const noRows = api.buildSupervisionBebanFromSource_(buildSource(), { status: 'TIADA' });
check('no-results filter returns ready noResults state with zero summary',
  noRows.state === 'ready' && noRows.noResults === true && noRows.summary.assignments === 0);

const noRoster = api.buildSupervisionBebanFromSource_(buildSource({ roster: null }), {});
check('missing roster labels coverage unavailable with null (not zero) metrics',
  noRoster.state === 'ready' && noRoster.roster.available === false && noRoster.roster.reason === 'missing_tab' &&
  noRoster.roster.activeStaff === null && noRoster.roster.matchedSupervisors === null &&
  noRoster.facultyHeatmap.every(function (row) {
    return row.rosterCoverage === 'unavailable' && row.activeStaff === null && row.averageAssignments === null && row.zeroAssignmentStaff === null;
  }));

const emptyNull = api.buildSupervisionBebanFromSource_({ primary: null }, {});
const emptyRows = api.buildSupervisionBebanFromSource_({ primary: { headers: primaryHeaders, rows: [['', '', '', '', '', '', '', '', '']] } }, {});
check('empty source or empty primary rows yields exact unavailable message',
  emptyNull.state === 'empty' && emptyNull.message === 'Data penyeliaan belum disediakan' &&
  emptyRows.state === 'empty' && emptyRows.message === 'Data penyeliaan belum disediakan');
const missingHeader = api.buildSupervisionBebanFromSource_({
  primary: { headers: ['', 'NOKP/PASSPORT', 'FAKULTI'], rows: [['', 'SYN-A', 'Fakulti Alfa']] }
}, {});
check('missing required headers yields schema_error with missing header names',
  missingHeader.state === 'schema_error' && missingHeader.message === 'Data penyeliaan belum disediakan' &&
  missingHeader.missingHeaders.indexOf('BIL PENYELIAAN AKTIF') !== -1);

check('count parser accepts numeric text, trims, blank=0 and rejects negative/decimal/text',
  api.supervisionParseCount_(' 12 ').ok && api.supervisionParseCount_(' 12 ').value === 12 &&
  api.supervisionParseCount_('').ok && api.supervisionParseCount_('').value === 0 &&
  api.supervisionParseCount_('   ').ok && api.supervisionParseCount_('   ').value === 0 &&
  !api.supervisionParseCount_('-1').ok && !api.supervisionParseCount_('1.5').ok && !api.supervisionParseCount_('12a').ok);

check('server response contains aggregate counts only (no synthetic staff keys or raw rows)',
  JSON.stringify(base).indexOf('SYN-') === -1 &&
  JSON.stringify(base).indexOf('NOKP') === -1 &&
  JSON.stringify(base).indexOf('PASSPORT') === -1 &&
  JSON.stringify(base).indexOf('NAMA') === -1);

/* ------------------------------------------------------------------ *
 * Entry-point checks with fake read-only sheets
 * ------------------------------------------------------------------ */
let getRangeCalls = 0;
function makeFakeSheet(grid, address) {
  function width() {
    return grid.reduce(function (max, row) { return Math.max(max, row ? row.length : 0); }, 0);
  }
  return {
    getLastRow: function () { return grid.length; },
    getLastColumn: function () { return width(); },
    getRange: function (row, col, numRows, numCols) {
      getRangeCalls += 1;
      return {
        getDisplayValues: function () {
          const result = [];
          for (let r = row - 1; r < row - 1 + numRows; r++) {
            const source = grid[r] || [];
            const line = [];
            for (let c = col - 1; c < col - 1 + numCols; c++) {
              line.push(source[c] === undefined || source[c] === null ? '' : String(source[c]));
            }
            result.push(line);
          }
          return result;
        }
      };
    },
    __address: address
  };
}
function fakeSpreadsheet(sheets) {
  return {
    getSheetByName: function (name) { return Object.prototype.hasOwnProperty.call(sheets, name) ? sheets[name] : null; }
  };
}
function gridFrom(headerRow, headers, rows) {
  const grid = [];
  for (let r = 1; r < headerRow; r++) grid.push([]);
  grid.push(headers);
  rows.forEach(function (row) { grid.push(row); });
  return grid;
}

const fullSheets = {};
fullSheets['Bil Penyeliaan Aktif New'] = makeFakeSheet(gridFrom(2, primaryHeaders, primaryRows), 'primary');
fullSheets['BIl Staf Akademik Aktif'] = makeFakeSheet(gridFrom(3, rosterHeaders, rosterRows), 'roster');
fullSheets['Bil Penyeliaan Aktif'] = makeFakeSheet(gridFrom(3, referenceHeaders, referenceRows), 'reference');

hooks.scriptProps = { SUPERVISION_SPREADSHEET_ID: 'synthetic-source-id' };
hooks.spreadsheet = fakeSpreadsheet(fullSheets);
hooks.identityCalls = 0;
hooks.openCalls = 0;
getRangeCalls = 0;
const entry = api.getSupervisionBeban({ metric: 'all', status: '', faculty: '', nec: '' });
check('entry point enforces orgIdentity_ access on data request and reads configured property',
  hooks.identityCalls === 1 && hooks.openCalls === 1 && entry.ok === true && entry.state === 'ready' && entry.summary.assignments === 23);
check('entry point reads source tabs in batched getRange calls and contains no staff keys',
  getRangeCalls >= 4 && JSON.stringify(entry).indexOf('SYN-') === -1);
api.getSupervisionBeban({});
check('access rule runs on every subsequent request', hooks.identityCalls === 2);

hooks.identityError = new Error('Akaun bukan akaun @unisza.edu.my');
let accessThrew = false;
const openBefore = hooks.openCalls;
try { api.getSupervisionBeban({}); } catch (error) { accessThrew = true; }
hooks.identityError = null;
check('access denial throws before opening source spreadsheet', accessThrew && hooks.openCalls === openBefore);

hooks.scriptProps = {};
const missingConfig = api.getSupervisionBeban({});
check('missing SUPERVISION_SPREADSHEET_ID returns configuration state without opening source',
  missingConfig.state === 'not_configured' && /SUPERVISION_SPREADSHEET_ID/.test(missingConfig.message));

hooks.scriptProps = { SUPERVISION_SPREADSHEET_ID: 'synthetic-source-id' };
hooks.openError = new Error('permission denied');
const sourceDenied = api.getSupervisionBeban({});
hooks.openError = null;
check('source spreadsheet access failure returns data_access state',
  sourceDenied.state === 'data_access' && /SUPERVISION_SPREADSHEET_ID|akses/i.test(sourceDenied.message));

hooks.spreadsheet = fakeSpreadsheet({});
const missingTab = api.getSupervisionBeban({});
check('missing required primary tab returns exact empty message',
  missingTab.state === 'empty' && missingTab.message === 'Data penyeliaan belum disediakan');

hooks.spreadsheet = fakeSpreadsheet({
  'Bil Penyeliaan Aktif New': makeFakeSheet(gridFrom(2, primaryHeaders, []), 'primary')
});
const emptyTab = api.getSupervisionBeban({});
check('primary tab with no data rows returns exact empty message',
  emptyTab.state === 'empty' && emptyTab.message === 'Data penyeliaan belum disediakan');

hooks.spreadsheet = fakeSpreadsheet({
  'Bil Penyeliaan Aktif New': makeFakeSheet(gridFrom(2, primaryHeaders, primaryRows), 'primary')
});
const rosterMissingEntry = api.getSupervisionBeban({});
check('entry point treats missing roster tab as unavailable coverage, not an error',
  rosterMissingEntry.state === 'ready' && rosterMissingEntry.roster.available === false &&
  rosterMissingEntry.roster.reason === 'missing_tab' && rosterMissingEntry.facultyHeatmap[0].averageAssignments === null);

/* ------------------------------------------------------------------ *
 * Frontend helper checks (heatmap ties, zero vs missing)
 * ------------------------------------------------------------------ */
const heatStart = client.indexOf('/* supervision-heat-helpers:start */');
const heatEnd = client.indexOf('/* supervision-heat-helpers:end */');
const heatCode = heatStart >= 0 && heatEnd > heatStart ? client.slice(heatStart, heatEnd) : '';
const heatSandbox = {};
vm.createContext(heatSandbox);
vm.runInContext(heatCode + '\nthis.__heat = { supervisionHeatStyle: supervisionHeatStyle, supervisionFormatNumber: supervisionFormatNumber, supervisionAverageText: supervisionAverageText };', heatSandbox);
const heat = heatSandbox.__heat;
const tieA = heat.supervisionHeatStyle(5, 10);
const tieB = heat.supervisionHeatStyle(5, 10);
const low = heat.supervisionHeatStyle(1, 10);
const high = heat.supervisionHeatStyle(10, 10);
const zero = heat.supervisionHeatStyle(0, 10);
const missing = heat.supervisionHeatStyle(null, 10);
check('frontend heat scale gives identical shade for ties and differs low-to-high',
  tieA.background === tieB.background && tieA.color === tieB.color &&
  low.background !== high.background && tieA.background !== low.background);
check('frontend distinguishes explicit zero from missing roster data',
  zero.zero === true && zero.missing === false && missing.missing === true && missing.zero === false &&
  zero.background !== missing.background && zero.border !== missing.border);

/* ------------------------------------------------------------------ *
 * Static integration / documentation-of-behaviour checks
 * ------------------------------------------------------------------ */
check('Code.gs route allows penyeliaan view', /APP_VIEWS_ = \[[^\]]*'penyeliaan'/.test(code));
check('index.html inlines Supervision component and navigation entry',
  client.trim().length > 1000 &&
  /\{ key: "penyeliaan", label: "Beban Penyeliaan"/.test(index) &&
  /view === "penyeliaan" && <SupervisionModule \/>/.test(index) &&
  /penyeliaan: \["Beban Penyeliaan"/.test(index));
check('server keeps existing SPREADSHEET_ID and uses separate SUPERVISION_SPREADSHEET_ID property',
  /getProperty\('SPREADSHEET_ID'\)/.test(code) &&
  /getProperty\(SUPERVISION_PROPERTY_\)/.test(server) &&
  /SUPERVISION_PROPERTY_ = 'SUPERVISION_SPREADSHEET_ID'/.test(server) &&
  !new RegExp('1C56XB_8jqZ28PiMJaY1ybQFRcudrX5AR7hUMmYU1pXQ').test(server + client + index));
check('server maps exact source tab names and header rows',
  /primary: 'Bil Penyeliaan Aktif New'/.test(server) &&
  /roster: 'BIl Staf Akademik Aktif'/.test(server) &&
  /reference: 'Bil Penyeliaan Aktif'/.test(server) &&
  /SUPERVISION_HEADER_ROWS_ = \{ primary: 2, roster: 3 \}/.test(server));
check('reference co-supervisor tabs are never read or aggregated',
  !/getSheetByName\([^)]*Penyelia Bersama/.test(server) &&
  server.indexOf('Penyelia Bersama Unisza') === -1 &&
  server.indexOf('Penyelia Bersama Luar Unisza') === -1);
check('server is read-only: no spreadsheet writes, property writes or logging calls',
  !/appendRow|setValues|setValue\(|clearContent|deleteRow|insertSheet|deleteSheet|setProperty|setProperties|Logger\.|console\./.test(server));
check('server reads source in batches with display text',
  /for \(let start = headerRow \+ 1; start <= lastRow; start \+= size\)/.test(server) &&
  /getDisplayValues\(\)/.test(server) && /SUPERVISION_BATCH_SIZE_ = 500/.test(server));
check('server emits aggregate-only response fields (no name/identity/raw row fields)',
  !/staffKey:\s*row\.staffKey|supervisorName|staffName|nokp:\s*|passport:\s*/i.test(server) &&
  /return response_\(jsonSafe_\(result\)\)/.test(server));
['Beban Penyeliaan Mengikut Fakulti', 'Beban Penyeliaan Mengikut Bidang NEC', 'Status Staf',
  'Semua status staf', 'Penyelia Utama', 'Penyelia Bersama', 'tugasan penyeliaan',
  'Skala relatif kepada pilihan semasa', 'Data penyeliaan belum disediakan',
  'Tiada hasil untuk penapis semasa.', 'Konfigurasi belum lengkap',
  'Akses data penyeliaan tidak tersedia', 'Liputan roster tidak tersedia',
  'Purata / Staf Aktif', 'Staf Tiada Tugasan', 'Staf Aktif (Roster)'].forEach(function (label) {
  check('client displays required label/state: ' + label, client.indexOf(label) !== -1);
});
check('client heatmap has sortable rows, accessible counts and roster unavailable fallback',
  /aria-sort=/.test(client) && /SupervisionSortButton/.test(client) &&
  /row\.count/.test(client) && /Liputan roster tidak tersedia/.test(client) && /rosterCoverage/.test(client));
check('NEC heatmap shows full faculty/NEC/count on hover and keyboard focus with horizontal scroll',
  /onMouseEnter=/.test(client) && /onFocus=/.test(client) &&
  /aria-label=\{label\}/.test(client) && /title=\{label\}/.test(client) &&
  /overflow-auto/.test(client) && /overflow-x-auto/.test(client) &&
  /label = row\.faculty \+ " · " \+ nec/.test(client));
check('client handles loading, error, configuration, empty, no-results and initial access states',
  /LoadingBlock/.test(client) && /result\.state === "not_configured"/.test(client) &&
  /result\.state === "data_access"/.test(client) && /result\.state === "empty"/.test(client) &&
  /result\.noResults/.test(client) && /supervisionAccessMessage/.test(client));

/* ------------------------------------------------------------------ */
checks.forEach(function (item) { console.log((item.ok ? 'PASS' : 'FAIL') + ' - ' + item.name); });
const failed = checks.filter(function (item) { return !item.ok; });
if (failed.length) {
  console.error(failed.length + ' supervision check(s) failed');
  process.exit(1);
}
console.log('All ' + checks.length + ' Beban Penyeliaan checks passed.');
