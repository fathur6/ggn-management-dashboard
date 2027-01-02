/**
 * Beban Penyeliaan — read-only supervision workload module.
 *
 * Reads a dedicated Google Sheet configured through the server-side Script
 * Property SUPERVISION_SPREADSHEET_ID. The existing SPREADSHEET_ID remains
 * untouched and continues to serve the rest of the dashboard.
 *
 * Privacy/security:
 *  - Every request enforces the dashboard's existing access rules via
 *    orgIdentity_() before any source data is opened.
 *  - Source rows are read in batches on the server. Responses contain
 *    aggregate counts only: no names, no NOKP/PASSPORT values and no raw rows.
 *  - This module never writes to any spreadsheet, log or trigger.
 */

const SUPERVISION_PROPERTY_ = 'SUPERVISION_SPREADSHEET_ID';
const SUPERVISION_TABS_ = {
  primary: 'Bil Penyeliaan Aktif New',
  roster: 'BIl Staf Akademik Aktif',
  reference: 'Bil Penyeliaan Aktif'
};
const SUPERVISION_HEADER_ROWS_ = { primary: 2, roster: 3 };
const SUPERVISION_BATCH_SIZE_ = 500;
const SUPERVISION_UNIT_ = 'tugasan penyeliaan';
const SUPERVISION_NEC_BLANK_ = 'NEC tidak dinyatakan';
const SUPERVISION_STATUS_BLANK_ = 'TIDAK DINYATAKAN';
const SUPERVISION_EMPTY_MESSAGE_ = 'Data penyeliaan belum disediakan';

const SUPERVISION_HEADERS_ = {
  staffKey: 'NOKP/PASSPORT',
  name: 'NAMA PENYELIA',
  faculty: 'FAKULTI',
  nec: 'NEC',
  total: 'BIL PENYELIAAN AKTIF',
  main: 'BIL PENYELIA UTAMA',
  co: 'BIL PENYELIA BERSAMA',
  status: 'STATUS STAF'
};

const SUPERVISION_ROSTER_HEADERS_ = {
  staffKey: 'NOKP/PASSPORT',
  name: 'NAMA STAF AKADEMIK',
  faculty: 'FAKULTI'
};

const SUPERVISION_REFERENCE_HEADERS_ = {
  total: 'BIL PENYELIAAN AKTIF',
  main: 'BIL PENYELIA UTAMA',
  co: 'BIL PENYELIA BERSAMA'
};

const SUPERVISION_METRICS_ = [
  { value: 'all', label: 'Semua' },
  { value: 'main', label: 'Penyelia Utama' },
  { value: 'co', label: 'Penyelia Bersama' }
];

function supervisionText_(value) {
  return value === null || value === undefined ? '' : String(value);
}

function supervisionCell_(row, index) {
  if (!row || index === undefined || index === null || index < 0 || index >= row.length) return '';
  return supervisionText_(row[index]);
}

function supervisionNormHeader_(value) {
  return supervisionText_(value).trim().replace(/\s+/g, ' ');
}

function supervisionBlankRow_(row) {
  if (!row || !row.length) return true;
  for (let i = 0; i < row.length; i++) {
    if (supervisionText_(row[i]).trim() !== '') return false;
  }
  return true;
}

/** Maps headers by trimmed name (whitespace-only differences ignored). */
function supervisionHeaderMap_(headers, spec) {
  const byName = {};
  (headers || []).forEach(function(value, index) {
    const name = supervisionNormHeader_(value);
    if (name && byName[name] === undefined) byName[name] = index;
  });
  const map = {};
  const missing = [];
  Object.keys(spec).forEach(function(field) {
    const headerName = supervisionNormHeader_(spec[field]);
    if (byName[headerName] === undefined) missing.push(spec[field]);
    else map[field] = byName[headerName];
  });
  return { map: map, missing: missing };
}

/**
 * Parses a pre-aggregated count stored as text or number.
 * Blank/whitespace is treated as zero. Negative, decimal, non-numeric and
 * non-finite values are invalid. Valid text is a non-negative integer.
 */
function supervisionParseCount_(value) {
  if (value === null || value === undefined) return { ok: true, value: 0 };
  if (typeof value === 'number') {
    if (isFinite(value) && value >= 0 && Math.floor(value) === value) return { ok: true, value: value };
    return { ok: false, value: null };
  }
  const text = supervisionText_(value).trim();
  if (!text) return { ok: true, value: 0 };
  if (!/^\d+$/.test(text)) return { ok: false, value: null };
  const number = Number(text);
  if (!isFinite(number) || number < 0 || Math.floor(number) !== number) return { ok: false, value: null };
  return { ok: true, value: number };
}

function supervisionSanitizeFilters_(payload) {
  payload = payload || {};
  let metric = supervisionText_(payload.metric || 'all').toLowerCase();
  if (metric !== 'all' && metric !== 'main' && metric !== 'co') metric = 'all';
  return {
    metric: metric,
    status: supervisionText_(payload.status).trim(),
    faculty: supervisionText_(payload.faculty).trim(),
    nec: supervisionText_(payload.nec).trim()
  };
}

function supervisionSortLabels_(values) {
  return values.slice().sort(function(a, b) { return a < b ? -1 : a > b ? 1 : 0; });
}

function supervisionSortNecLabels_(values) {
  const normal = [];
  const blank = [];
  values.forEach(function(value) {
    if (value === SUPERVISION_NEC_BLANK_) blank.push(value);
    else normal.push(value);
  });
  return supervisionSortLabels_(normal).concat(blank);
}

function supervisionRowMetric_(row, metric) {
  if (metric === 'main') return row.main;
  if (metric === 'co') return row.co;
  return row.total;
}

function supervisionUnavailableResult_(state, message, filters, extra) {
  return Object.assign({
    state: state,
    message: message,
    filters: filters,
    unit: SUPERVISION_UNIT_
  }, extra || {});
}

function supervisionEmptySummary_() {
  return {
    assignments: 0,
    unit: SUPERVISION_UNIT_,
    faculties: 0,
    necs: 0,
    uniqueSupervisors: 0,
    matchedRows: 0,
    roleTotals: { all: 0, main: 0, co: 0 }
  };
}

/**
 * Pure aggregation from source grids. Grids contain display text as returned
 * by the batch reader; raw rows never leave this function except as counts.
 */
function buildSupervisionBebanFromSource_(source, payload) {
  source = source || {};
  const filters = supervisionSanitizeFilters_(payload);
  const primary = source.primary;

  if (!primary) {
    return supervisionUnavailableResult_('empty', SUPERVISION_EMPTY_MESSAGE_, filters);
  }

  const primaryRows = primary.rows || [];
  const hasPrimaryData = primaryRows.some(function(row) { return !supervisionBlankRow_(row); });
  if (!hasPrimaryData) {
    return supervisionUnavailableResult_('empty', SUPERVISION_EMPTY_MESSAGE_, filters);
  }

  const primaryHeaderInfo = supervisionHeaderMap_(primary.headers, SUPERVISION_HEADERS_);
  if (primaryHeaderInfo.missing.length) {
    return supervisionUnavailableResult_('schema_error', SUPERVISION_EMPTY_MESSAGE_, filters, {
      missingHeaders: primaryHeaderInfo.missing
    });
  }

  const quality = {
    rowsRead: 0,
    validRows: 0,
    excludedInvalidCountRows: 0,
    excludedMissingKeyRows: 0,
    excludedDuplicateKeyRows: 0,
    totalRoleMismatchRows: 0,
    blankNecRows: 0
  };

  const validRows = [];
  const seenKeys = {};
  const allFaculties = {};
  const allNecs = {};
  const allStatuses = {};

  primaryRows.forEach(function(row) {
    if (supervisionBlankRow_(row)) return;
    quality.rowsRead += 1;

    const staffKey = supervisionCell_(row, primaryHeaderInfo.map.staffKey).trim();
    const faculty = supervisionCell_(row, primaryHeaderInfo.map.faculty).trim();
    if (!staffKey || !faculty) {
      quality.excludedMissingKeyRows += 1;
      return;
    }

    const totalParsed = supervisionParseCount_(supervisionCell_(row, primaryHeaderInfo.map.total));
    const mainParsed = supervisionParseCount_(supervisionCell_(row, primaryHeaderInfo.map.main));
    const coParsed = supervisionParseCount_(supervisionCell_(row, primaryHeaderInfo.map.co));
    if (!totalParsed.ok || !mainParsed.ok || !coParsed.ok) {
      quality.excludedInvalidCountRows += 1;
      return;
    }

    let nec = supervisionCell_(row, primaryHeaderInfo.map.nec).trim();
    if (!nec) {
      nec = SUPERVISION_NEC_BLANK_;
      quality.blankNecRows += 1;
    }

    let status = supervisionCell_(row, primaryHeaderInfo.map.status).trim();
    if (!status) status = SUPERVISION_STATUS_BLANK_;

    const dedupeKey = staffKey + '\u0001' + faculty + '\u001f' + nec;
    if (Object.prototype.hasOwnProperty.call(seenKeys, dedupeKey)) {
      quality.excludedDuplicateKeyRows += 1;
      return;
    }
    seenKeys[dedupeKey] = true;

    const discrepant = totalParsed.value !== mainParsed.value + coParsed.value;
    if (discrepant) quality.totalRoleMismatchRows += 1;

    validRows.push({
      staffKey: staffKey,
      faculty: faculty,
      nec: nec,
      total: totalParsed.value,
      main: mainParsed.value,
      co: coParsed.value,
      status: status,
      statusUpper: status.toUpperCase(),
      discrepant: discrepant
    });

    allFaculties[faculty] = true;
    allNecs[nec] = true;
    allStatuses[status] = true;
  });

  quality.validRows = validRows.length;

  /* ---- Optional staff roster (matched by NOKP/PASSPORT as text) ---- */
  let rosterAvailable = false;
  let rosterReason = 'missing_tab';
  let rosterDuplicateRows = 0;
  let rosterInvalidRows = 0;
  let rosterInternalFacultyConflicts = 0;
  const rosterByKey = {};
  const rosterFacultyStaff = {};

  if (source.roster) {
    const rosterHeaderInfo = supervisionHeaderMap_(source.roster.headers, SUPERVISION_ROSTER_HEADERS_);
    if (rosterHeaderInfo.missing.length) {
      rosterReason = 'schema_error';
    } else {
      const rosterRows = source.roster.rows || [];
      let rosterAny = false;
      const rosterConflictedKeys = {};
      rosterRows.forEach(function(row) {
        if (supervisionBlankRow_(row)) return;
        rosterAny = true;
        const staffKey = supervisionCell_(row, rosterHeaderInfo.map.staffKey).trim();
        const faculty = supervisionCell_(row, rosterHeaderInfo.map.faculty).trim();
        if (!staffKey || !faculty) {
          rosterInvalidRows += 1;
          return;
        }
        if (rosterByKey[staffKey]) {
          if (rosterByKey[staffKey].faculty !== faculty) rosterConflictedKeys[staffKey] = true;
          rosterDuplicateRows += 1;
          return;
        }
        rosterByKey[staffKey] = { faculty: faculty };
      });
      rosterInternalFacultyConflicts = Object.keys(rosterConflictedKeys).length;
      if (!rosterAny) rosterReason = 'empty';
      else if (!Object.keys(rosterByKey).length) rosterReason = 'no_valid_staff';
      else {
        rosterAvailable = true;
        rosterReason = 'available';
      }
    }
  }

  if (rosterAvailable) {
    Object.keys(rosterByKey).forEach(function(staffKey) {
      const faculty = rosterByKey[staffKey].faculty;
      if (!rosterFacultyStaff[faculty]) rosterFacultyStaff[faculty] = {};
      rosterFacultyStaff[faculty][staffKey] = true;
    });
  }

  const staffWithAssignments = {};
  validRows.forEach(function(row) {
    if (row.total > 0) staffWithAssignments[row.staffKey] = true;
  });

  const rosterNumerator = {};
  const conflictKeys = {};
  const matchedRosterKeys = {};
  if (rosterAvailable) {
    validRows.forEach(function(row) {
      const rosterEntry = rosterByKey[row.staffKey];
      if (rosterEntry) {
        matchedRosterKeys[row.staffKey] = true;
        if (rosterEntry.faculty !== row.faculty) conflictKeys[row.staffKey] = true;
      }
      const effectiveFaculty = rosterEntry ? rosterEntry.faculty : row.faculty;
      rosterNumerator[effectiveFaculty] = (rosterNumerator[effectiveFaculty] || 0) + row.total;
    });
  }

  let rosterOnlyFacultyCount = 0;
  let rosterOnlyStaffCount = 0;
  if (rosterAvailable) {
    Object.keys(rosterFacultyStaff).forEach(function(faculty) {
      if (!allFaculties[faculty]) {
        rosterOnlyFacultyCount += 1;
        rosterOnlyStaffCount += Object.keys(rosterFacultyStaff[faculty]).length;
      }
    });
  }

  /* ---- Reference tab: reconciliation only, never aggregated ---- */
  const primaryBaseTotals = { total: 0, main: 0, co: 0 };
  validRows.forEach(function(row) {
    primaryBaseTotals.total += row.total;
    primaryBaseTotals.main += row.main;
    primaryBaseTotals.co += row.co;
  });

  const reconciliation = {
    available: false,
    matched: null,
    primary: primaryBaseTotals,
    reference: null,
    delta: null,
    skippedInvalidRows: 0
  };
  if (source.reference) {
    const referenceHeaderInfo = supervisionHeaderMap_(source.reference.headers, SUPERVISION_REFERENCE_HEADERS_);
    if (!referenceHeaderInfo.missing.length) {
      const referenceTotals = { total: 0, main: 0, co: 0 };
      let referenceAny = false;
      (source.reference.rows || []).forEach(function(row) {
        if (supervisionBlankRow_(row)) return;
        referenceAny = true;
        const t = supervisionParseCount_(supervisionCell_(row, referenceHeaderInfo.map.total));
        const m = supervisionParseCount_(supervisionCell_(row, referenceHeaderInfo.map.main));
        const c = supervisionParseCount_(supervisionCell_(row, referenceHeaderInfo.map.co));
        if (!t.ok || !m.ok || !c.ok) {
          reconciliation.skippedInvalidRows += 1;
          return;
        }
        referenceTotals.total += t.value;
        referenceTotals.main += m.value;
        referenceTotals.co += c.value;
      });
      if (referenceAny) {
        reconciliation.available = true;
        reconciliation.reference = referenceTotals;
        reconciliation.delta = {
          total: primaryBaseTotals.total - referenceTotals.total,
          main: primaryBaseTotals.main - referenceTotals.main,
          co: primaryBaseTotals.co - referenceTotals.co
        };
        reconciliation.matched = reconciliation.delta.total === 0 &&
          reconciliation.delta.main === 0 &&
          reconciliation.delta.co === 0;
      }
    }
  }

  /* ---- Filters ---- */
  const statusFilter = filters.status;
  const statusFilterUpper = statusFilter ? statusFilter.toUpperCase() : '';
  const facultyFilter = filters.faculty;
  const necFilter = filters.nec;

  const matchedRows = validRows.filter(function(row) {
    if (statusFilterUpper && row.statusUpper !== statusFilterUpper) return false;
    if (facultyFilter && row.faculty !== facultyFilter) return false;
    if (necFilter && row.nec !== necFilter) return false;
    return true;
  });

  const allFacultyList = supervisionSortLabels_(Object.keys(allFaculties));
  const allNecList = supervisionSortNecLabels_(Object.keys(allNecs));
  const allStatusList = supervisionSortLabels_(Object.keys(allStatuses));

  const facultiesInScope = facultyFilter
    ? (Object.prototype.hasOwnProperty.call(allFaculties, facultyFilter) ? [facultyFilter] : [])
    : allFacultyList;
  const necsInScope = necFilter
    ? (Object.prototype.hasOwnProperty.call(allNecs, necFilter) ? [necFilter] : [])
    : allNecList;

  const roleTotals = { all: 0, main: 0, co: 0 };
  const uniqueSupervisors = {};
  const facultyCounts = {};
  const matrixCounts = {};

  matchedRows.forEach(function(row) {
    roleTotals.all += row.total;
    roleTotals.main += row.main;
    roleTotals.co += row.co;
    uniqueSupervisors[row.staffKey] = true;

    const value = supervisionRowMetric_(row, filters.metric);
    facultyCounts[row.faculty] = (facultyCounts[row.faculty] || 0) + value;
    if (!matrixCounts[row.faculty]) matrixCounts[row.faculty] = {};
    matrixCounts[row.faculty][row.nec] = (matrixCounts[row.faculty][row.nec] || 0) + value;
  });

  const summaryAssignments = filters.metric === 'main'
    ? roleTotals.main
    : filters.metric === 'co'
      ? roleTotals.co
      : roleTotals.all;

  const facultyHeatmap = facultiesInScope.map(function(faculty) {
    const count = facultyCounts[faculty] || 0;
    let activeStaff = null;
    let averageAssignments = null;
    let zeroAssignmentStaff = null;
    let rosterAssignments = null;
    if (rosterAvailable) {
      const staffKeys = Object.keys(rosterFacultyStaff[faculty] || {});
      activeStaff = staffKeys.length;
      rosterAssignments = rosterNumerator[faculty] || 0;
      averageAssignments = activeStaff > 0 ? Math.round((rosterAssignments / activeStaff) * 100) / 100 : null;
      zeroAssignmentStaff = staffKeys.filter(function(staffKey) {
        return !staffWithAssignments[staffKey];
      }).length;
    }
    return {
      faculty: faculty,
      count: count,
      share: summaryAssignments > 0 ? count / summaryAssignments : 0,
      rosterCoverage: rosterAvailable ? 'available' : 'unavailable',
      activeStaff: activeStaff,
      averageAssignments: averageAssignments,
      zeroAssignmentStaff: zeroAssignmentStaff,
      rosterAssignments: rosterAssignments
    };
  });

  let facultyMax = 0;
  facultyHeatmap.forEach(function(row) { if (row.count > facultyMax) facultyMax = row.count; });

  const matrixRows = facultiesInScope.map(function(faculty) {
    const counts = necsInScope.map(function(nec) {
      return (matrixCounts[faculty] && matrixCounts[faculty][nec]) || 0;
    });
    const total = counts.reduce(function(sum, value) { return sum + value; }, 0);
    return { faculty: faculty, counts: counts, total: total };
  });
  const rowTotals = matrixRows.map(function(row) { return row.total; });
  const colTotals = necsInScope.map(function(_, columnIndex) {
    return matrixRows.reduce(function(sum, row) { return sum + row.counts[columnIndex]; }, 0);
  });
  const grandTotal = rowTotals.reduce(function(sum, value) { return sum + value; }, 0);
  let matrixMax = 0;
  matrixRows.forEach(function(row) {
    row.counts.forEach(function(value) { if (value > matrixMax) matrixMax = value; });
  });

  const rosterSummary = {
    available: rosterAvailable,
    reason: rosterReason,
    activeStaff: rosterAvailable ? Object.keys(rosterByKey).length : null,
    matchedSupervisors: rosterAvailable ? Object.keys(matchedRosterKeys).length : null,
    conflictSupervisors: rosterAvailable ? Object.keys(conflictKeys).length : null,
    duplicateRows: rosterDuplicateRows,
    invalidRows: rosterInvalidRows,
    internalFacultyConflicts: rosterInternalFacultyConflicts,
    facultyCount: rosterAvailable ? Object.keys(rosterFacultyStaff).length : null,
    facultiesOnlyInRoster: rosterAvailable ? rosterOnlyFacultyCount : null,
    staffInFacultiesOnlyInRoster: rosterAvailable ? rosterOnlyStaffCount : null,
    scope: 'Metrik roster menggunakan semua baris sah (semua status staf, peranan dan NEC) dalam skop fakulti; fakulti roster digunakan untuk staf yang sepadan.'
  };

  return {
    state: 'ready',
    noResults: matchedRows.length === 0,
    unit: SUPERVISION_UNIT_,
    filters: filters,
    options: {
      metrics: SUPERVISION_METRICS_.slice(),
      statuses: allStatusList,
      faculties: allFacultyList,
      necs: allNecList
    },
    summary: {
      assignments: summaryAssignments,
      unit: SUPERVISION_UNIT_,
      faculties: facultiesInScope.length,
      necs: necsInScope.length,
      uniqueSupervisors: Object.keys(uniqueSupervisors).length,
      matchedRows: matchedRows.length,
      roleTotals: roleTotals
    },
    facultyHeatmap: facultyHeatmap,
    facultyMax: facultyMax,
    necHeatmap: {
      faculties: facultiesInScope,
      necs: necsInScope,
      rows: matrixRows,
      rowTotals: rowTotals,
      colTotals: colTotals,
      grandTotal: grandTotal,
      max: matrixMax
    },
    quality: quality,
    roster: rosterSummary,
    reconciliation: reconciliation
  };
}

/**
 * Reads one tab in batches using display text so NOKP/PASSPORT is matched as
 * text (including leading zeros) and numeric counts stored as text remain
 * text until parsed. Only read methods are used.
 */
function supervisionReadTab_(sheet, headerRow, batchSize) {
  if (!sheet) return null;
  const lastRow = sheet.getLastRow();
  const lastColumn = sheet.getLastColumn();
  if (!lastRow || !lastColumn || lastRow < headerRow) {
    return { headerRow: headerRow, headers: [], rows: [] };
  }
  const headerValues = sheet.getRange(headerRow, 1, 1, lastColumn).getDisplayValues();
  const headers = (headerValues && headerValues[0]) || [];
  const rows = [];
  if (lastRow > headerRow) {
    const size = batchSize || SUPERVISION_BATCH_SIZE_;
    for (let start = headerRow + 1; start <= lastRow; start += size) {
      const count = Math.min(size, lastRow - start + 1);
      const values = sheet.getRange(start, 1, count, lastColumn).getDisplayValues();
      for (let i = 0; i < values.length; i++) rows.push(values[i]);
    }
  }
  return { headerRow: headerRow, headers: headers, rows: rows };
}

/** Locates the reference tab header within its first rows, read-only. */
function supervisionReadReferenceTab_(sheet) {
  if (!sheet) return null;
  const lastRow = sheet.getLastRow();
  const lastColumn = sheet.getLastColumn();
  if (!lastRow || !lastColumn) return null;
  const scanLimit = Math.min(lastRow, 6);
  let headerRow = 0;
  for (let row = 1; row <= scanLimit; row++) {
    const values = sheet.getRange(row, 1, 1, lastColumn).getDisplayValues()[0] || [];
    const names = values.map(supervisionNormHeader_);
    if (names.indexOf(SUPERVISION_HEADERS_.staffKey) !== -1 && names.indexOf(SUPERVISION_HEADERS_.total) !== -1) {
      headerRow = row;
      break;
    }
  }
  if (!headerRow) return null;
  return supervisionReadTab_(sheet, headerRow, SUPERVISION_BATCH_SIZE_);
}

/**
 * Server entry point for the Beban Penyeliaan dashboard.
 * Returns aggregate counts and quality metadata only.
 */
function getSupervisionBeban(payload) {
  // Enforce existing session/domain/active People access rules for every request.
  orgIdentity_();

  const filters = supervisionSanitizeFilters_(payload);
  const properties = PropertiesService.getScriptProperties();
  const spreadsheetId = supervisionText_(properties.getProperty(SUPERVISION_PROPERTY_)).trim();
  if (!spreadsheetId) {
    return response_({
      state: 'not_configured',
      message: 'Script Property SUPERVISION_SPREADSHEET_ID belum ditetapkan.',
      filters: filters,
      unit: SUPERVISION_UNIT_
    });
  }

  let spreadsheet;
  try {
    spreadsheet = SpreadsheetApp.openById(spreadsheetId);
  } catch (error) {
    return response_({
      state: 'data_access',
      message: 'Spreadsheet sumber penyeliaan tidak dapat dibuka. Semak SUPERVISION_SPREADSHEET_ID dan kebenaran akaun pelaksana.',
      filters: filters,
      unit: SUPERVISION_UNIT_
    });
  }

  try {
    const primarySheet = spreadsheet.getSheetByName(SUPERVISION_TABS_.primary);
    if (!primarySheet) {
      return response_(supervisionUnavailableResult_('empty', SUPERVISION_EMPTY_MESSAGE_, filters));
    }
    const primary = supervisionReadTab_(primarySheet, SUPERVISION_HEADER_ROWS_.primary, SUPERVISION_BATCH_SIZE_);
    const rosterSheet = spreadsheet.getSheetByName(SUPERVISION_TABS_.roster);
    const roster = rosterSheet
      ? supervisionReadTab_(rosterSheet, SUPERVISION_HEADER_ROWS_.roster, SUPERVISION_BATCH_SIZE_)
      : null;
    const referenceSheet = spreadsheet.getSheetByName(SUPERVISION_TABS_.reference);
    const reference = supervisionReadReferenceTab_(referenceSheet);
    const result = buildSupervisionBebanFromSource_({
      primary: primary,
      roster: roster,
      reference: reference
    }, filters);
    return response_(jsonSafe_(result));
  } catch (error) {
    return response_({
      state: 'data_access',
      message: 'Data penyeliaan tidak dapat dibaca daripada spreadsheet sumber. Semak kebenaran akses dan cuba lagi.',
      filters: filters,
      unit: SUPERVISION_UNIT_
    });
  }
}

function include(filename) {
  return HtmlService.createHtmlOutputFromFile(filename).getContent();
}
