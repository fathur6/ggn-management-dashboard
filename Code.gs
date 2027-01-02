/**
 * GGN Management Dashboard execution backend.
 * Deploy as "User accessing the web app" so Session identity is available.
 */
/**
 * Spreadsheet id is resolved from the SPREADSHEET_ID script property so the
 * production id is not stored in this repository.
 *
 * DEPRECATED fallback: kept only until the script property is configured on the
 * Apps Script project (Project Settings > Script properties). Remove this
 * constant once SPREADSHEET_ID is verified in production.
 */
const LEGACY_EXECUTION_SPREADSHEET_ID_ = '1tmSzIXIfeKG9NWjqtk6fLkEuEw5X2-VPwcrOdRxakuU';

function getExecutionSpreadsheetId_() {
  const configured = PropertiesService.getScriptProperties().getProperty('SPREADSHEET_ID');
  const spreadsheetId = (configured || LEGACY_EXECUTION_SPREADSHEET_ID_ || '').trim();
  if (!spreadsheetId) {
    throw new Error('Execution workspace is not configured. Add a SPREADSHEET_ID script property (Apps Script > Project Settings > Script properties) pointing to the GGN database spreadsheet.');
  }
  return spreadsheetId;
}

function openExecutionSpreadsheet_() {
  return SpreadsheetApp.openById(getExecutionSpreadsheetId_());
}
const ALLOWED_DOMAIN_ = 'unisza.edu.my';
const ROLES_ = ['PPS_ADMIN', 'DEPARTMENT_LEAD', 'STAFF', 'VIEWER'];
const TASK_STATUSES_ = ['Draft', 'Planned', 'In Progress', 'Blocked', 'At Risk', 'Submitted', 'Accepted', 'Closed'];
const SHEETS_ = {
  People: ['personId', 'email', 'displayName', 'role', 'department', 'active', 'createdAt', 'updatedAt', 'version'],
  Objectives: ['objectiveId', 'title', 'description', 'department', 'ownerEmail', 'status', 'archived', 'createdAt', 'createdBy', 'updatedAt', 'updatedBy', 'version'],
  Initiatives: ['initiativeId', 'objectiveId', 'title', 'description', 'department', 'ownerEmail', 'status', 'archived', 'createdAt', 'createdBy', 'updatedAt', 'updatedBy', 'version'],
  Milestones: ['milestoneId', 'initiativeId', 'title', 'description', 'department', 'ownerEmail', 'baselineFinish', 'forecastFinish', 'actualFinish', 'status', 'archived', 'createdAt', 'createdBy', 'updatedAt', 'updatedBy', 'version'],
  Tasks: ['taskId', 'initiativeId', 'milestoneId', 'title', 'description', 'department', 'accountableOwnerEmail', 'assigneeEmail', 'status', 'dueDate', 'baselineFinish', 'originalBaselineFinish', 'forecastFinish', 'actualFinish', 'rebaselineReason', 'closureEvidence', 'approvedBy', 'approvedAt', 'closedBy', 'closedAt', 'archived', 'createdAt', 'createdBy', 'updatedAt', 'updatedBy', 'version'],
  AuditLog: ['auditId', 'entityType', 'entityId', 'action', 'previousVersion', 'newVersion', 'actorEmail', 'actorRole', 'timestamp', 'detailsJson']
};

/**
 * Google sign-in gate.
 *
 * The web app runs as the deploying account (USER_DEPLOYING) and is open to
 * anyone, so the signed-in Google account is the only identity source. No
 * password, no directory dropdown and no OAuth client secret are stored.
 * Only accounts in the UniSZA Workspace domain reach the workspace.
 */
function signedInEmail_() {
  let email = '';
  try { email = Session.getActiveUser().getEmail(); } catch (error) { email = ''; }
  return clean_(email).toLowerCase();
}

function isAllowedEmail_(email) {
  const value = clean_(email).toLowerCase();
  return value.slice(-(ALLOWED_DOMAIN_.length + 1)) === '@' + ALLOWED_DOMAIN_;
}

function resolveAccess_() {
  const email = signedInEmail_();
  if (!email) {
    return {
      ok: false,
      reason: 'no_session',
      message: 'Pelayar ini tidak memberikan identiti Google. Buka pautan sistem dalam pelayar yang sudah log masuk dengan akaun @' + ALLOWED_DOMAIN_ + '.'
    };
  }
  if (!isAllowedEmail_(email)) {
    return { ok: false, reason: 'wrong_domain', email: email, message: 'Akaun ' + email + ' bukan akaun @' + ALLOWED_DOMAIN_ + '.' };
  }
  try {
    const sheet = openExecutionSpreadsheet_().getSheetByName('People');
    if (sheet) {
      const person = findPerson_(sheet, email);
      if (person && person.active === false) {
        return { ok: false, reason: 'inactive', email: email, message: 'Akaun ' + email + ' tidak aktif dalam ruang kerja PPS. Hubungi PPS Admin.' };
      }
    }
  } catch (error) {
    // Workspace not initialised yet: let the app show its setup screen.
  }
  return { ok: true, email: email };
}

const APP_VIEWS_ = ['ringkasan', 'projek', 'org', 'penyeliaan', 'timeline', 'pencapaian', 'kalendar', 'tetapan'];

function doGet(event) {
  const access = resolveAccess_();
  if (!access.ok) return renderAccessDenied_(access);
  const params = (event && event.parameter) || {};
  if (clean_(params.board) === '1') {
    return HtmlService.createTemplateFromFile('board').evaluate()
      .setTitle('Papan Organisasi & Tugasan — PPS GGN')
      .addMetaTag('viewport', 'width=device-width, initial-scale=1')
      .setXFrameOptionsMode(HtmlService.XFrameOptionsMode.DEFAULT);
  }
  const requested = clean_(params.view).toLowerCase();
  const initialView = APP_VIEWS_.indexOf(requested) === -1 ? 'ringkasan' : requested;
  const template = HtmlService.createTemplateFromFile('index');
  template.initialView = initialView;
  return template.evaluate()
    .setTitle('Pelan Taktikal PPS')
    .addMetaTag('viewport', 'width=device-width, initial-scale=1')
    .setXFrameOptionsMode(HtmlService.XFrameOptionsMode.DEFAULT);
}

/**
 * Read-only Leave Calendar embed URL (GGN Leave Tracking) from the private
 * Script Property LEAVE_CALENDAR_EMBED_URL. Never hardcode the deployment
 * URL or ID in source code.
 */
function getLeaveCalendarEmbedUrl() {
  orgIdentity_();
  return configuredLeaveCalendarUrl_();
}

function configuredLeaveCalendarUrl_() {
  let base = PropertiesService.getScriptProperties().getProperty('LEAVE_CALENDAR_EMBED_URL');
  if (!base) return '';
  base = String(base).trim();
  if (!base || !/^https:\/\//i.test(base)) return '';
  if (base.indexOf('embed=calendar') !== -1) return base;
  return base + (base.indexOf('?') === -1 ? '?' : '&') + 'embed=calendar&lang=my';
}

function renderAccessDenied_(access) {
  const deploymentUrl = ScriptApp.getService().getUrl();
  const template = HtmlService.createTemplateFromFile('AccessDenied');
  template.title = access.reason === 'no_session' ? 'Sesi Google tidak dikesan'
    : access.reason === 'inactive' ? 'Akaun tidak aktif'
    : 'Akaun tidak dibenarkan';
  template.message = access.message;
  template.email = access.email || '';
  template.retryUrl = deploymentUrl;
  template.signInUrl = 'https://accounts.google.com/AccountChooser?continue=' + encodeURIComponent(deploymentUrl);
  return template.evaluate()
    .setTitle('Pelan Taktikal PPS — Akses')
    .addMetaTag('viewport', 'width=device-width, initial-scale=1')
    .setXFrameOptionsMode(HtmlService.XFrameOptionsMode.DEFAULT);
}

/**
 * Creates the controlled data model. This is intentionally the only API that
 * creates sheets; reads never alter the spreadsheet.
 */
function initializeExecutionWorkspace() {
  const identity = getSessionIdentity_();
  const configuredAdmins = getConfiguredAdminEmails_();
  if (!configuredAdmins.length) {
    throw new Error('Workspace is not configured. Set Script Property ADMIN_EMAILS to one or more administrator email addresses before initialization.');
  }
  const lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    const ss = openExecutionSpreadsheet_();
    const peopleSheet = ss.getSheetByName('People');
    const actor = peopleSheet ? findPerson_(peopleSheet, identity.email) : null;
    const isConfiguredAdmin = configuredAdmins.indexOf(identity.email) !== -1;
    if (peopleSheet && (!actor || actor.role !== 'PPS_ADMIN' || !actor.active)) {
      throw new Error('Only an active PPS administrator may initialize the workspace.');
    }
    if (!peopleSheet && !isConfiguredAdmin) {
      throw new Error('Only an email configured in Script Property ADMIN_EMAILS may perform first initialization.');
    }
    Object.keys(SHEETS_).forEach(function(name) { ensureSheet_(ss, name); });
    const initializedPeople = ensureConfiguredAdmins_(ss.getSheetByName('People'), configuredAdmins, identity);
    writeAudit_(ss, 'Workspace', getExecutionSpreadsheetId_(), 'INITIALIZED', '', '', identity, {
      configuredAdminCount: configuredAdmins.length,
      initializedPeople: initializedPeople
    });
    return response_({ initialized: true, initializedPeople: initializedPeople });
  } finally {
    lock.releaseLock();
  }
}

/** Returns the caller, role, and read-only copies of all execution tables. */
function getExecutionBootstrap() {
  const identity = getSessionIdentity_();
  const ss = openExecutionSpreadsheet_();
  const missingSheets = Object.keys(SHEETS_).filter(function(name) { return !ss.getSheetByName(name); });
  if (missingSheets.length) {
    return response_({ initialized: false, bootstrapRequired: true, missingSheets: missingSheets, user: { email: identity.email, role: null, department: null } });
  }
  const person = findPerson_(ss.getSheetByName('People'), identity.email);
  if (!person || !person.active) {
    throw new Error('Your Google account is not an active execution workspace user. Ask a PPS administrator to add your People record.');
  }
  assertRole_(person.role);
  return response_({
    initialized: true,
    user: { email: identity.email, role: person.role, department: person.department, displayName: person.displayName },
    legacyProjects: readLegacyProjects_(ss),
    tables: Object.keys(SHEETS_).reduce(function(result, name) {
      // AuditLog is large and never used by the UI; leaving it out keeps the
      // google.script.run payload well under the serialisation limit.
      if (name !== 'AuditLog') result[name] = readTable_(ss.getSheetByName(name));
      return result;
    }, {})
  });
}

function createObjective(objective) {
  const identity = getSessionIdentity_();
  return withWorkspaceLock_(identity, function(ss, actor) {
    objective = objective || {};
    const department = required_(objective.department, 'department');
    assertManagementAuthority_(actor, department, 'create objectives');
    const now = now_();
    const record = {
      objectiveId: newId_('OBJECTIVE'), title: required_(objective.title, 'title'), description: clean_(objective.description), department: department,
      ownerEmail: optionalEmail_(objective.ownerEmail, 'ownerEmail'), status: clean_(objective.status) || 'Draft', archived: false,
      createdAt: now, createdBy: identity.email, updatedAt: now, updatedBy: identity.email, version: 1
    };
    appendRecord_(ss.getSheetByName('Objectives'), record);
    writeAudit_(ss, 'Objective', record.objectiveId, 'CREATED', '', record.version, identity, { objective: record });
    return response_({ objective: record });
  });
}

function updateObjective(objective) {
  const identity = getSessionIdentity_();
  return withWorkspaceLock_(identity, function(ss, actor) {
    objective = objective || {};
    const sheet = ss.getSheetByName('Objectives');
    const located = findById_(sheet, 'objectiveId', required_(objective.objectiveId, 'objectiveId'));
    assertVersion_(located.record, objective.version);
    const department = objective.department === undefined ? located.record.department : required_(objective.department, 'department');
    assertManagementAuthority_(actor, department, 'update objectives');
    const updated = Object.assign({}, located.record, {
      title: objective.title === undefined ? located.record.title : required_(objective.title, 'title'),
      description: objective.description === undefined ? located.record.description : clean_(objective.description), department: department,
      ownerEmail: objective.ownerEmail === undefined ? located.record.ownerEmail : optionalEmail_(objective.ownerEmail, 'ownerEmail'),
      status: objective.status === undefined ? located.record.status : required_(objective.status, 'status'),
      archived: objective.archived === undefined ? located.record.archived : boolean_(objective.archived, 'archived'),
      updatedAt: now_(), updatedBy: identity.email, version: Number(located.record.version) + 1
    });
    replaceRecord_(sheet, located.row, updated);
    writeAudit_(ss, 'Objective', updated.objectiveId, 'UPDATED', located.record.version, updated.version, identity, { before: located.record, after: updated });
    return response_({ objective: updated });
  });
}

function createInitiative(initiative) {
  const identity = getSessionIdentity_();
  return withWorkspaceLock_(identity, function(ss, actor) {
    initiative = initiative || {};
    const department = required_(initiative.department, 'department');
    assertManagementAuthority_(actor, department, 'create initiatives');
    const objectiveId = clean_(initiative.objectiveId);
    assertObjectiveDepartment_(ss, objectiveId, department);
    const now = now_();
    const record = {
      initiativeId: newId_('INITIATIVE'), objectiveId: objectiveId, title: required_(initiative.title, 'title'), description: clean_(initiative.description), department: department,
      ownerEmail: optionalEmail_(initiative.ownerEmail, 'ownerEmail'), status: clean_(initiative.status) || 'Draft', archived: false,
      createdAt: now, createdBy: identity.email, updatedAt: now, updatedBy: identity.email, version: 1
    };
    appendRecord_(ss.getSheetByName('Initiatives'), record);
    writeAudit_(ss, 'Initiative', record.initiativeId, 'CREATED', '', record.version, identity, { initiative: record });
    return response_({ initiative: record });
  });
}

function updateInitiative(initiative) {
  const identity = getSessionIdentity_();
  return withWorkspaceLock_(identity, function(ss, actor) {
    initiative = initiative || {};
    const sheet = ss.getSheetByName('Initiatives');
    const located = findById_(sheet, 'initiativeId', required_(initiative.initiativeId, 'initiativeId'));
    assertVersion_(located.record, initiative.version);
    const department = initiative.department === undefined ? located.record.department : required_(initiative.department, 'department');
    assertManagementAuthority_(actor, department, 'update initiatives');
    const objectiveId = initiative.objectiveId === undefined ? located.record.objectiveId : clean_(initiative.objectiveId);
    assertObjectiveDepartment_(ss, objectiveId, department);
    const updated = Object.assign({}, located.record, {
      objectiveId: objectiveId, title: initiative.title === undefined ? located.record.title : required_(initiative.title, 'title'),
      description: initiative.description === undefined ? located.record.description : clean_(initiative.description), department: department,
      ownerEmail: initiative.ownerEmail === undefined ? located.record.ownerEmail : optionalEmail_(initiative.ownerEmail, 'ownerEmail'),
      status: initiative.status === undefined ? located.record.status : required_(initiative.status, 'status'),
      archived: initiative.archived === undefined ? located.record.archived : boolean_(initiative.archived, 'archived'),
      updatedAt: now_(), updatedBy: identity.email, version: Number(located.record.version) + 1
    });
    replaceRecord_(sheet, located.row, updated);
    writeAudit_(ss, 'Initiative', updated.initiativeId, 'UPDATED', located.record.version, updated.version, identity, { before: located.record, after: updated });
    return response_({ initiative: updated });
  });
}

function createMilestone(milestone) {
  const identity = getSessionIdentity_();
  return withWorkspaceLock_(identity, function(ss, actor) {
    milestone = milestone || {};
    const department = required_(milestone.department, 'department');
    assertManagementAuthority_(actor, department, 'create milestones');
    const initiativeId = required_(milestone.initiativeId, 'initiativeId');
    assertInitiativeDepartment_(ss, initiativeId, department);
    const now = now_();
    const record = {
      milestoneId: newId_('MILESTONE'), initiativeId: initiativeId, title: required_(milestone.title, 'title'), description: clean_(milestone.description), department: department,
      ownerEmail: optionalEmail_(milestone.ownerEmail, 'ownerEmail'), baselineFinish: optionalIsoDate_(milestone.baselineFinish, 'baselineFinish'), forecastFinish: optionalIsoDate_(milestone.forecastFinish, 'forecastFinish'), actualFinish: optionalIsoDate_(milestone.actualFinish, 'actualFinish'),
      status: clean_(milestone.status) || 'Draft', archived: false, createdAt: now, createdBy: identity.email, updatedAt: now, updatedBy: identity.email, version: 1
    };
    appendRecord_(ss.getSheetByName('Milestones'), record);
    writeAudit_(ss, 'Milestone', record.milestoneId, 'CREATED', '', record.version, identity, { milestone: record });
    return response_({ milestone: record });
  });
}

function updateMilestone(milestone) {
  const identity = getSessionIdentity_();
  return withWorkspaceLock_(identity, function(ss, actor) {
    milestone = milestone || {};
    const sheet = ss.getSheetByName('Milestones');
    const located = findById_(sheet, 'milestoneId', required_(milestone.milestoneId, 'milestoneId'));
    assertVersion_(located.record, milestone.version);
    const department = milestone.department === undefined ? located.record.department : required_(milestone.department, 'department');
    assertManagementAuthority_(actor, department, 'update milestones');
    const initiativeId = milestone.initiativeId === undefined ? located.record.initiativeId : required_(milestone.initiativeId, 'initiativeId');
    assertInitiativeDepartment_(ss, initiativeId, department);
    const updated = Object.assign({}, located.record, {
      initiativeId: initiativeId, title: milestone.title === undefined ? located.record.title : required_(milestone.title, 'title'),
      description: milestone.description === undefined ? located.record.description : clean_(milestone.description), department: department,
      ownerEmail: milestone.ownerEmail === undefined ? located.record.ownerEmail : optionalEmail_(milestone.ownerEmail, 'ownerEmail'),
      baselineFinish: milestone.baselineFinish === undefined ? located.record.baselineFinish : optionalIsoDate_(milestone.baselineFinish, 'baselineFinish'),
      forecastFinish: milestone.forecastFinish === undefined ? located.record.forecastFinish : optionalIsoDate_(milestone.forecastFinish, 'forecastFinish'),
      actualFinish: milestone.actualFinish === undefined ? located.record.actualFinish : optionalIsoDate_(milestone.actualFinish, 'actualFinish'),
      status: milestone.status === undefined ? located.record.status : required_(milestone.status, 'status'),
      archived: milestone.archived === undefined ? located.record.archived : boolean_(milestone.archived, 'archived'),
      updatedAt: now_(), updatedBy: identity.email, version: Number(located.record.version) + 1
    });
    replaceRecord_(sheet, located.row, updated);
    writeAudit_(ss, 'Milestone', updated.milestoneId, 'UPDATED', located.record.version, updated.version, identity, { before: located.record, after: updated });
    return response_({ milestone: updated });
  });
}

function createPerson(person) {
  const identity = getSessionIdentity_();
  return withWorkspaceLock_(identity, function(ss, actor) {
    if (actor.role !== 'PPS_ADMIN') throw new Error('Only a PPS administrator may create People records.');
    person = person || {};
    const sheet = ss.getSheetByName('People');
    const email = email_(person.email, 'email');
    if (findPerson_(sheet, email)) throw new Error('A People record already exists for ' + email + '.');
    const record = buildPersonRecord_(person, { personId: newId_('PERSON'), createdAt: now_(), updatedAt: now_(), version: 1 });
    appendRecord_(sheet, record);
    writeAudit_(ss, 'Person', record.personId, 'CREATED', '', record.version, identity, { person: record });
    return response_({ person: record });
  });
}

function updatePerson(person) {
  const identity = getSessionIdentity_();
  return withWorkspaceLock_(identity, function(ss, actor) {
    if (actor.role !== 'PPS_ADMIN') throw new Error('Only a PPS administrator may update People records.');
    person = person || {};
    const sheet = ss.getSheetByName('People');
    const located = findById_(sheet, 'personId', required_(person.personId, 'personId'));
    assertVersion_(located.record, person.version);
    const updated = buildPersonRecord_(Object.assign({}, located.record, person), {
      personId: located.record.personId, createdAt: located.record.createdAt, updatedAt: now_(), version: Number(located.record.version) + 1
    });
    const existing = findPerson_(sheet, updated.email);
    if (existing && existing.personId !== updated.personId) throw new Error('A People record already exists for ' + updated.email + '.');
    replaceRecord_(sheet, located.row, updated);
    writeAudit_(ss, 'Person', updated.personId, 'UPDATED', located.record.version, updated.version, identity, { before: located.record, after: updated });
    return response_({ person: updated });
  });
}

function migrateLegacyProjectsToInitiatives() {
  const identity = getSessionIdentity_();
  return withWorkspaceLock_(identity, function(ss, actor) {
    if (actor.role !== 'PPS_ADMIN') throw new Error('Only a PPS administrator may migrate legacy projects.');
    const initiativesSheet = ss.getSheetByName('Initiatives');
    const existing = readTable_(initiativesSheet);
    const results = readLegacyProjects_(ss).map(function(project) {
      if (!project.migratable) {
        writeAudit_(ss, 'LegacyProject', project.sourceId, 'MIGRATION_SKIPPED_INVALID', '', '', identity, { reason: project.reason });
        return { sourceId: project.sourceId, title: project.title, migrated: false, reason: project.reason };
      }
      const duplicate = existing.some(function(initiative) {
        return clean_(initiative.title).toLowerCase() === project.title.toLowerCase() && clean_(initiative.department).toLowerCase() === project.department.toLowerCase();
      });
      if (duplicate) {
        writeAudit_(ss, 'LegacyProject', project.sourceId, 'MIGRATION_SKIPPED_DUPLICATE', '', '', identity, { title: project.title, department: project.department });
        return { sourceId: project.sourceId, title: project.title, migrated: false, reason: 'duplicate' };
      }
      const now = now_();
      const record = {
        initiativeId: newId_('INITIATIVE'), objectiveId: '', title: project.title, description: legacyDescription_(project), department: project.department,
        ownerEmail: '', status: 'Legacy', archived: false, createdAt: now, createdBy: identity.email, updatedAt: now, updatedBy: identity.email, version: 1
      };
      appendRecord_(initiativesSheet, record);
      existing.push(record);
      writeAudit_(ss, 'Initiative', record.initiativeId, 'MIGRATED_LEGACY_PROJECT', '', record.version, identity, { sourceId: project.sourceId, title: project.title, department: project.department });
      return { sourceId: project.sourceId, title: project.title, initiativeId: record.initiativeId, migrated: true };
    });
    return response_({ migration: results });
  });
}

function createTask(task) {
  const identity = getSessionIdentity_();
  return withWorkspaceLock_(identity, function(ss, actor) {
    task = task || {};
    assertTaskAuthority_(actor, task.department, task.accountableOwnerEmail, task.assigneeEmail, 'create');
    const now = now_();
    const record = {
      taskId: newId_('TASK'), initiativeId: required_(task.initiativeId, 'initiativeId'), milestoneId: clean_(task.milestoneId),
      title: required_(task.title, 'title'), description: clean_(task.description), department: required_(task.department, 'department'),
      accountableOwnerEmail: email_(task.accountableOwnerEmail, 'accountableOwnerEmail'), assigneeEmail: email_(task.assigneeEmail, 'assigneeEmail'),
      status: task.status || 'Draft', dueDate: isoDate_(task.dueDate, 'dueDate'), baselineFinish: isoDate_(task.baselineFinish, 'baselineFinish'),
      originalBaselineFinish: '', forecastFinish: isoDate_(task.forecastFinish, 'forecastFinish'), actualFinish: optionalIsoDate_(task.actualFinish, 'actualFinish'),
      rebaselineReason: '', closureEvidence: clean_(task.closureEvidence), approvedBy: '', approvedAt: '', closedBy: '', closedAt: '', archived: false,
      createdAt: now, createdBy: identity.email, updatedAt: now, updatedBy: identity.email, version: 1
    };
    if (TASK_STATUSES_.indexOf(record.status) === -1 || record.status !== 'Draft') {
      throw new Error('Tasks must be created in Draft status. Use transitionTask to change lifecycle status.');
    }
    assertTaskParents_(ss, record.initiativeId, record.milestoneId, record.department);
    record.originalBaselineFinish = record.baselineFinish;
    appendRecord_(ss.getSheetByName('Tasks'), record);
    writeAudit_(ss, 'Task', record.taskId, 'CREATED', '', record.version, identity, { task: record });
    return response_({ task: record });
  });
}

function updateTask(task) {
  const identity = getSessionIdentity_();
  return withWorkspaceLock_(identity, function(ss, actor) {
    task = task || {};
    const sheet = ss.getSheetByName('Tasks');
    const located = findById_(sheet, 'taskId', required_(task.taskId, 'taskId'));
    assertVersion_(located.record, task.version);
    if (task.status && task.status !== located.record.status) throw new Error('Task status may only be changed with transitionTask.');
    const nextDepartment = task.department === undefined ? located.record.department : required_(task.department, 'department');
    const nextOwner = task.accountableOwnerEmail === undefined ? located.record.accountableOwnerEmail : email_(task.accountableOwnerEmail, 'accountableOwnerEmail');
    const nextAssignee = task.assigneeEmail === undefined ? located.record.assigneeEmail : email_(task.assigneeEmail, 'assigneeEmail');
    assertTaskAuthority_(actor, nextDepartment, nextOwner, nextAssignee, 'update');
    const nextBaseline = task.baselineFinish === undefined ? located.record.baselineFinish : isoDate_(task.baselineFinish, 'baselineFinish');
    if (nextBaseline !== located.record.baselineFinish && !clean_(task.rebaselineReason)) {
      throw new Error('Changing baselineFinish requires a rebaselineReason. The original baseline is retained.');
    }
    const updated = Object.assign({}, located.record, {
      initiativeId: task.initiativeId === undefined ? located.record.initiativeId : clean_(task.initiativeId),
      milestoneId: task.milestoneId === undefined ? located.record.milestoneId : clean_(task.milestoneId),
      title: task.title === undefined ? located.record.title : required_(task.title, 'title'),
      description: task.description === undefined ? located.record.description : clean_(task.description), department: nextDepartment,
      accountableOwnerEmail: nextOwner, assigneeEmail: nextAssignee,
      dueDate: task.dueDate === undefined ? located.record.dueDate : isoDate_(task.dueDate, 'dueDate'), baselineFinish: nextBaseline,
      forecastFinish: task.forecastFinish === undefined ? located.record.forecastFinish : isoDate_(task.forecastFinish, 'forecastFinish'),
      actualFinish: task.actualFinish === undefined ? located.record.actualFinish : optionalIsoDate_(task.actualFinish, 'actualFinish'),
      rebaselineReason: nextBaseline !== located.record.baselineFinish ? clean_(task.rebaselineReason) : located.record.rebaselineReason,
      closureEvidence: task.closureEvidence === undefined ? located.record.closureEvidence : clean_(task.closureEvidence),
      updatedAt: now_(), updatedBy: identity.email, version: Number(located.record.version) + 1
    });
    assertTaskParents_(ss, updated.initiativeId, updated.milestoneId, updated.department);
    replaceRecord_(sheet, located.row, updated);
    writeAudit_(ss, 'Task', updated.taskId, 'UPDATED', located.record.version, updated.version, identity, { before: located.record, after: updated });
    return response_({ task: updated });
  });
}

function transitionTask(taskId, expectedVersion, nextStatus, details) {
  const identity = getSessionIdentity_();
  return withWorkspaceLock_(identity, function(ss, actor) {
    const sheet = ss.getSheetByName('Tasks');
    const located = findById_(sheet, 'taskId', required_(taskId, 'taskId'));
    assertVersion_(located.record, expectedVersion);
    details = details || {};
    nextStatus = required_(nextStatus, 'nextStatus');
    const current = located.record.status;
    if (!isAllowedTransition_(current, nextStatus)) throw new Error('Transition from ' + current + ' to ' + nextStatus + ' is not allowed.');
    assertTaskAuthority_(actor, located.record.department, located.record.accountableOwnerEmail, located.record.assigneeEmail, 'transition');
    if (nextStatus === 'Accepted') {
      if (!(actor.role === 'PPS_ADMIN' || (actor.role === 'DEPARTMENT_LEAD' && actor.department === located.record.department))) {
        throw new Error('Only a PPS administrator or Department Lead for the task department may accept a submitted task.');
      }
      if (!clean_(details.closureEvidence || located.record.closureEvidence)) throw new Error('closureEvidence is required before a submitted task can be accepted.');
      if (!optionalIsoDate_(details.actualFinish || located.record.actualFinish, 'actualFinish')) throw new Error('actualFinish is required before a submitted task can be accepted.');
    }
    if (nextStatus === 'Closed' && actor.role !== 'PPS_ADMIN') throw new Error('Only a PPS administrator may close an accepted task.');
    const now = now_();
    const updated = Object.assign({}, located.record, {
      status: nextStatus,
      forecastFinish: details.forecastFinish === undefined ? located.record.forecastFinish : isoDate_(details.forecastFinish, 'forecastFinish'),
      actualFinish: details.actualFinish === undefined ? located.record.actualFinish : optionalIsoDate_(details.actualFinish, 'actualFinish'),
      closureEvidence: details.closureEvidence === undefined ? located.record.closureEvidence : clean_(details.closureEvidence),
      approvedBy: nextStatus === 'Accepted' ? identity.email : located.record.approvedBy,
      approvedAt: nextStatus === 'Accepted' ? now : located.record.approvedAt,
      closedBy: nextStatus === 'Closed' ? identity.email : located.record.closedBy,
      closedAt: nextStatus === 'Closed' ? now : located.record.closedAt,
      updatedAt: now, updatedBy: identity.email, version: Number(located.record.version) + 1
    });
    replaceRecord_(sheet, located.row, updated);
    writeAudit_(ss, 'Task', updated.taskId, 'TRANSITIONED', located.record.version, updated.version, identity, { from: current, to: nextStatus, details: details });
    return response_({ task: updated });
  });
}

function withWorkspaceLock_(identity, operation) {
  const lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    const ss = openExecutionSpreadsheet_();
    assertWorkspaceReady_(ss);
    const actor = findPerson_(ss.getSheetByName('People'), identity.email);
    if (!actor || !actor.active) throw new Error('Your Google account is not an active execution workspace user.');
    assertRole_(actor.role);
    return operation(ss, actor);
  } finally {
    lock.releaseLock();
  }
}

function assertTaskAuthority_(actor, department, ownerEmail, assigneeEmail, action) {
  if (actor.role === 'PPS_ADMIN') return;
  if (actor.role === 'DEPARTMENT_LEAD' && actor.department === department) return;
  if (actor.role === 'STAFF' && actor.department === department && ownerEmail === actor.email && assigneeEmail === actor.email) return;
  throw new Error('You are not authorized to ' + action + ' this task for the selected department and ownership.');
}

function assertManagementAuthority_(actor, department, action) {
  if (actor.role === 'PPS_ADMIN') return;
  if (actor.role === 'DEPARTMENT_LEAD' && actor.department === department) return;
  throw new Error('You are not authorized to ' + action + ' for the selected department.');
}

function assertObjectiveDepartment_(ss, objectiveId, department) {
  if (!objectiveId) return;
  const objective = findById_(ss.getSheetByName('Objectives'), 'objectiveId', objectiveId).record;
  if (objective.department !== department) throw new Error('The selected objective belongs to a different department.');
}

function assertInitiativeDepartment_(ss, initiativeId, department) {
  const initiative = findById_(ss.getSheetByName('Initiatives'), 'initiativeId', required_(initiativeId, 'initiativeId')).record;
  if (initiative.department !== department) throw new Error('The selected initiative belongs to a different department.');
  return initiative;
}

function assertTaskParents_(ss, initiativeId, milestoneId, department) {
  assertInitiativeDepartment_(ss, initiativeId, department);
  if (!milestoneId) return;
  const milestone = findById_(ss.getSheetByName('Milestones'), 'milestoneId', milestoneId).record;
  if (milestone.initiativeId !== initiativeId) throw new Error('The selected milestone does not belong to the selected initiative.');
  if (milestone.department !== department) throw new Error('The selected milestone belongs to a different department.');
}

function buildPersonRecord_(person, fixed) {
  const role = required_(person.role, 'role');
  assertRole_(role);
  const department = clean_(person.department);
  if ((role === 'DEPARTMENT_LEAD' || role === 'STAFF') && !department) throw new Error('department is required for ' + role + ' People records.');
  return {
    personId: fixed.personId, email: email_(person.email, 'email'), displayName: clean_(person.displayName), role: role, department: department,
    active: person.active === undefined ? true : boolean_(person.active, 'active'), createdAt: fixed.createdAt, updatedAt: fixed.updatedAt, version: fixed.version
  };
}

function readLegacyProjects_(ss) {
  const sheet = ss.getSheetByName('Status Projek PPS');
  if (!sheet || sheet.getLastRow() < 2) return [];
  const rows = readTable_(sheet);
  return rows.map(function(row, index) {
    const title = clean_(legacyValue_(row, ['tajuk projek', 'nama projek', 'projek', 'project title', 'project']));
    const department = clean_(legacyValue_(row, ['jabatan', 'department', 'bahagian', 'sektor', 'unit']));
    const startDate = clean_(legacyValue_(row, ['tarikh mula', 'start date']));
    const baselineDate = clean_(legacyValue_(row, ['tarikh asal', 'original date', 'baseline finish']));
    const finishDate = clean_(legacyValue_(row, ['tarikh tamat', 'tarikh siap', 'end date', 'completion date', 'finish date']));
    const actualDate = clean_(legacyValue_(row, ['tarikh sebenar', 'actual date', 'actual finish']));
    const updatedDate = clean_(legacyValue_(row, ['tarikh kemaskini', 'updated date', 'last updated', 'timestamp']));
    const progress = clean_(legacyValue_(row, ['kemajuan', 'progress', 'peratus kemajuan', '% kemajuan']));
    const notes = clean_(legacyValue_(row, ['catatan', 'nota', 'notes', 'remarks', 'remark']));
    const priority = clean_(legacyValue_(row, ['kepentingan', 'keutamaan', 'priority', 'importance']));
    const sourceId = clean_(legacyValue_(row, ['id', 'project id', 'id projek'])) || 'STATUS-PROJEK-PPS-' + (index + 2);
    return {
      sourceId: sourceId, title: title, department: department, startDate: startDate, baselineDate: baselineDate, finishDate: finishDate, actualDate: actualDate, updatedDate: updatedDate,
      progress: progress, notes: notes, priority: priority, migratable: !!(title && department), reason: title && department ? '' : 'Legacy project requires a title and department.'
    };
  });
}

/**
 * Updates an existing row in the legacy sheet (`Status Projek PPS`).
 * The browser never touches the sheet directly: the row is located from the
 * same ordered read used by the dashboard, authority is checked against the
 * project department, and every change is written to AuditLog.
 */
function updateLegacyProject(project) {
  const identity = getSessionIdentity_();
  return withWorkspaceLock_(identity, function(ss, actor) {
    project = project || {};
    const sourceId = required_(project.sourceId, 'sourceId');
    const sheet = ss.getSheetByName('Status Projek PPS');
    if (!sheet) throw new Error('The legacy sheet "Status Projek PPS" was not found in the workspace spreadsheet.');

    const records = readLegacyProjects_(ss);
    let position = -1;
    records.forEach(function(record, index) { if (record.sourceId === sourceId) position = index; });
    if (position === -1) throw new Error('Legacy project not found: ' + sourceId);
    const record = records[position];
    if (!record.migratable) throw new Error('This legacy row cannot be edited: ' + record.reason);
    assertManagementAuthority_(actor, record.department, 'update legacy projects');

    const values = sheet.getDataRange().getValues();
    const header = values[0];
    const rowNumbers = [];
    for (let index = 1; index < values.length; index += 1) {
      if (values[index].some(function(value) { return value !== ''; })) rowNumbers.push(index + 1);
    }
    const rowNumber = rowNumbers[position];
    if (!rowNumber) throw new Error('Unable to resolve the spreadsheet row for ' + sourceId + '.');

    const columns = legacyColumnMap_(header);
    const updates = {};

    if (project.progress !== undefined) {
      const raw = Number(String(project.progress).replace('%', '').trim());
      if (isNaN(raw) || raw < 0 || raw > 100) throw new Error('Kemajuan mesti antara 0 dan 100.');
      updates.progress = Math.round(raw);
    }
    if (project.baselineDate !== undefined) updates.baselineDate = legacyDateValue_(project.baselineDate, 'Tarikh asal');
    if (project.actualDate !== undefined) updates.actualDate = legacyDateValue_(project.actualDate, 'Tarikh sebenar');
    if (project.notes !== undefined) updates.notes = clean_(project.notes);
    if (project.priority !== undefined) updates.priority = clean_(project.priority);

    const before = { progress: record.progress, baselineDate: record.baselineDate, actualDate: record.actualDate, notes: record.notes, priority: record.priority };
    Object.keys(updates).forEach(function(key) {
      const column = columns[key];
      if (column) sheet.getRange(rowNumber, column).setValue(updates[key]);
    });
    writeAudit_(ss, 'LegacyProject', sourceId, 'UPDATED', '', '', identity, { before: before, after: updates, row: rowNumber });

    return response_({ project: readLegacyProjects_(ss).filter(function(item) { return item.sourceId === sourceId; })[0] || record });
  });
}

function legacyColumnMap_(header) {
  const map = {};
  const wanted = {
    startDate: ['tarikh mula', 'start date'],
    timestamp: ['timestamp', 'tarikh kemaskini', 'updated date'],
    progress: ['kemajuan', 'progress', 'peratus kemajuan'],
    baselineDate: ['tarikh asal', 'original date', 'baseline finish'],
    actualDate: ['tarikh sebenar', 'actual date', 'actual finish'],
    notes: ['catatan', 'nota', 'notes', 'remarks'],
    priority: ['kepentingan', 'keutamaan', 'priority', 'importance']
  };
  Object.keys(wanted).forEach(function(key) {
    wanted[key].forEach(function(alias) {
      const target = normalizeLegacyHeader_(alias);
      header.forEach(function(cell, index) {
        if (map[key] === undefined && normalizeLegacyHeader_(cell) === target) map[key] = index + 1;
      });
    });
  });
  return map;
}

function legacyDateValue_(value, label) {
  const text = clean_(value);
  if (!text) return '';
  const match = text.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match) throw new Error(label + ' mesti dalam format YYYY-MM-DD.');
  const date = new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
  if (isNaN(date.getTime())) throw new Error(label + ' tidak sah.');
  return date;
}

function legacyValue_(record, aliases) {
  const keys = Object.keys(record);
  for (let index = 0; index < aliases.length; index++) {
    const alias = normalizeLegacyHeader_(aliases[index]);
    const key = keys.filter(function(candidate) { return normalizeLegacyHeader_(candidate) === alias; })[0];
    if (key !== undefined) return record[key];
  }
  return '';
}

function normalizeLegacyHeader_(value) { return clean_(value).toLowerCase().replace(/[^a-z0-9]+/g, ''); }

function legacyDescription_(project) {
  const lines = ['Migrated from legacy Status Projek PPS.'];
  if (project.startDate) lines.push('Start date: ' + project.startDate);
  if (project.baselineDate) lines.push('Original/baseline date: ' + project.baselineDate);
  if (project.finishDate) lines.push('Finish date: ' + project.finishDate);
  if (project.actualDate) lines.push('Actual date: ' + project.actualDate);
  if (project.updatedDate) lines.push('Last updated: ' + project.updatedDate);
  if (project.progress) lines.push('Progress: ' + project.progress);
  if (project.notes) lines.push('Notes: ' + project.notes);
  return lines.join('\n');
}

function assertRole_(role) {
  if (ROLES_.indexOf(role) === -1) throw new Error('Your People record has an invalid role. Ask a PPS administrator to correct it.');
}

function isAllowedTransition_(from, to) {
  const transitions = {
    'Draft': ['Planned'], 'Planned': ['In Progress', 'Blocked', 'At Risk'],
    'In Progress': ['Blocked', 'At Risk', 'Submitted'], 'Blocked': ['In Progress', 'At Risk'],
    'At Risk': ['In Progress', 'Blocked', 'Submitted'], 'Submitted': ['Accepted'],
    'Accepted': ['Closed'], 'Closed': []
  };
  return transitions[from] && transitions[from].indexOf(to) !== -1;
}

function assertWorkspaceReady_(ss) {
  const missing = Object.keys(SHEETS_).filter(function(name) { return !ss.getSheetByName(name); });
  if (missing.length) throw new Error('Execution workspace is not initialized. Missing sheets: ' + missing.join(', ') + '.');
}

function ensureSheet_(ss, name) {
  let sheet = ss.getSheetByName(name);
  if (!sheet) sheet = ss.insertSheet(name);
  const headers = SHEETS_[name];
  const firstRow = sheet.getLastRow() ? sheet.getRange(1, 1, 1, Math.max(sheet.getLastColumn(), headers.length)).getValues()[0] : [];
  if (!sheet.getLastRow()) sheet.getRange(1, 1, 1, headers.length).setValues([headers]);
  else if (headers.some(function(header, index) { return firstRow[index] !== header; })) throw new Error('Sheet "' + name + '" has unexpected headers and was not modified.');
  sheet.setFrozenRows(1);
  return sheet;
}

function ensureConfiguredAdmins_(sheet, emails, identity) {
  let count = 0;
  emails.forEach(function(email) {
    if (findPerson_(sheet, email)) return;
    const now = now_();
    appendRecord_(sheet, { personId: newId_('PERSON'), email: email, displayName: email === identity.email ? identity.email : '', role: 'PPS_ADMIN', department: '', active: true, createdAt: now, updatedAt: now, version: 1 });
    count++;
  });
  return count;
}

function getConfiguredAdminEmails_() {
  const raw = PropertiesService.getScriptProperties().getProperty('ADMIN_EMAILS');
  if (!raw) return [];
  let values;
  try { values = JSON.parse(raw); } catch (error) { values = raw.split(','); }
  if (!Array.isArray(values)) values = [values];
  return values.map(function(value) { return clean_(value).toLowerCase(); }).filter(function(value) { return value && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value); });
}

function getSessionIdentity_() {
  const email = signedInEmail_();
  if (!email) throw new Error('Identiti Google tidak tersedia. Buka pautan sistem dalam pelayar yang sudah log masuk dengan akaun @' + ALLOWED_DOMAIN_ + '.');
  if (!isAllowedEmail_(email)) throw new Error('Akaun ' + email + ' bukan akaun @' + ALLOWED_DOMAIN_ + '.');
  return { email: email };
}

function readTable_(sheet) {
  const values = sheet.getDataRange().getValues();
  if (values.length < 2) return [];
  return values.slice(1).filter(function(row) { return row.some(function(value) { return value !== ''; }); }).map(function(row) { return rowToObject_(values[0], row); });
}

function findPerson_(sheet, email) {
  const result = readTable_(sheet).filter(function(person) { return clean_(person.email).toLowerCase() === email; })[0];
  if (result) result.active = result.active === true || String(result.active).toLowerCase() === 'true';
  return result || null;
}

function findById_(sheet, idColumn, id) {
  const values = sheet.getDataRange().getValues();
  const index = values[0].indexOf(idColumn);
  for (let row = 1; row < values.length; row++) {
    if (values[row][index] === id) return { row: row + 1, record: rowToObject_(values[0], values[row]) };
  }
  throw new Error('Record not found: ' + id + '.');
}

function appendRecord_(sheet, record) { sheet.appendRow(SHEETS_[sheet.getName()].map(function(header) { return record[header] === undefined ? '' : record[header]; })); }
function replaceRecord_(sheet, row, record) {
  const headers = SHEETS_[sheet.getName()];
  sheet.getRange(row, 1, 1, headers.length).setValues([headers.map(function(header) { return record[header] === undefined ? '' : record[header]; })]);
}
function writeAudit_(ss, entityType, entityId, action, previousVersion, newVersion, actor, details) {
  appendRecord_(ss.getSheetByName('AuditLog'), { auditId: newId_('AUDIT'), entityType: entityType, entityId: entityId, action: action, previousVersion: previousVersion, newVersion: newVersion, actorEmail: actor.email, actorRole: actor.role || 'PPS_ADMIN', timestamp: now_(), detailsJson: JSON.stringify(details) });
}
function rowToObject_(headers, row) { return headers.reduce(function(result, header, index) { result[header] = row[index]; return result; }, {}); }
function assertVersion_(record, expected) { if (expected === undefined || expected === null || Number(expected) !== Number(record.version)) throw new Error('This record has changed since it was loaded. Refresh and try again.'); }
function required_(value, name) { const clean = clean_(value); if (!clean) throw new Error(name + ' is required.'); return clean; }
function clean_(value) { return value === null || value === undefined ? '' : String(value).trim(); }
function email_(value, name) { const email = required_(value, name).toLowerCase(); if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new Error(name + ' must be a valid email address.'); return email; }
function optionalEmail_(value, name) { return clean_(value) ? email_(value, name) : ''; }
function boolean_(value, name) {
  if (value === true || String(value).toLowerCase() === 'true') return true;
  if (value === false || String(value).toLowerCase() === 'false') return false;
  throw new Error(name + ' must be true or false.');
}
function isoDate_(value, name) { const date = optionalIsoDate_(value, name); if (!date) throw new Error(name + ' is required.'); return date; }
function optionalIsoDate_(value, name) { if (!clean_(value)) return ''; if (!/^\d{4}-\d{2}-\d{2}$/.test(clean_(value)) || isNaN(Date.parse(clean_(value) + 'T00:00:00Z'))) throw new Error(name + ' must be an ISO date (YYYY-MM-DD).'); return clean_(value); }
function newId_(prefix) { return prefix + '-' + Utilities.getUuid(); }
function now_() { return new Date().toISOString(); }
function response_(payload) { return Object.assign({ ok: true }, payload); }
/** Coerces a value into plain JSON-safe data (no Date, NaN, undefined, cycles). */
function jsonSafe_(value) { return JSON.parse(JSON.stringify(value === undefined ? null : value)); }

/* ==================================================================== *
 * Organisasi & Tugasan — operational organisation and task coordination
 *
 * Additive only. The tactical sheets (People, Objectives, Initiatives,
 * Milestones, Tasks, AuditLog) are never restructured by this module.
 * ==================================================================== */

const ORG_SCHEMA_VERSION_ = 1;
const ORG_STATUSES_ = ['PLANNING', 'ONGOING', 'COMPLETED'];
const ORG_RECORD_STATES_ = ['DRAFT', 'PUBLISHED', 'CANCELLED'];
const ORG_PRIORITIES_ = ['LOW', 'NORMAL', 'HIGH', 'URGENT'];
const ORG_DUE_SOON_DAYS_ = 3;

const ORG_SHEETS_ = {
  Departments: ['departmentId', 'departmentCode', 'nameMY', 'nameEN', 'displayOrder', 'isActive', 'createdAt', 'updatedAt'],
  Positions: ['positionId', 'positionCode', 'titleMY', 'titleEN', 'description', 'isActive', 'createdAt', 'updatedAt'],
  OrgNodes: ['nodeId', 'departmentId', 'positionId', 'parentNodeId', 'displayOrder', 'isActive', 'createdAt', 'updatedAt'],
  Appointments: ['appointmentId', 'userId', 'positionId', 'departmentId', 'appointmentType', 'effectiveFrom', 'effectiveTo', 'isActive', 'createdAt', 'updatedAt'],
  OpTasks: ['taskId', 'taskCode', 'title', 'description', 'issuerUserId', 'issuerAppointmentId', 'issuerDepartmentId', 'issuerNameSnapshot', 'issuerPositionSnapshot',
    'ownerDepartmentId', 'relatedProjectId', 'parentTaskId', 'priority', 'issuedAt', 'dueDate', 'dueTime', 'status', 'progress', 'recordState',
    'completedAt', 'completedBy', 'createdAt', 'updatedAt', 'updatedBy', 'version', 'requestKey', 'cancelReason', 'reopenReason'],
  OpTaskAssignments: ['assignmentId', 'taskId', 'recipientUserId', 'recipientAppointmentId', 'recipientDepartmentId', 'recipientNameSnapshot', 'recipientPositionSnapshot',
    'assignmentRole', 'assignmentState', 'status', 'progress', 'assignedAt', 'acknowledgedAt', 'completedAt', 'updatedAt', 'version'],
  OpTaskComments: ['commentId', 'taskId', 'authorUserId', 'authorAppointmentId', 'authorNameSnapshot', 'authorPositionSnapshot', 'message', 'createdAt', 'editedAt', 'isDeleted'],
  OpTaskProgress: ['historyId', 'taskId', 'assignmentId', 'previousStatus', 'newStatus', 'previousProgress', 'newProgress', 'updateNote', 'updatedBy', 'updatedAt'],
  OpNotifications: ['notificationId', 'recipientUserId', 'taskId', 'eventType', 'eventKey', 'title', 'message', 'isRead', 'createdAt', 'readAt']
};

const ORG_SEED_DEPARTMENTS_ = [
  { code: 'PTD', nameMY: 'Pentadbiran', nameEN: 'Administration', order: 1 },
  { code: 'AKD', nameMY: 'Akademik', nameEN: 'Academic', order: 2 },
  { code: 'HES', nameMY: 'Hal Ehwal Siswazah', nameEN: 'Student Affairs', order: 3 }
];

const ORG_SEED_POSITIONS_ = [
  { code: 'DEAN', titleMY: 'Dekan', titleEN: 'Dean', description: 'Ketua pusat pengajian' },
  { code: 'DD_ACADEMIC', titleMY: 'Timbalan Dekan (Akademik)', titleEN: 'Deputy Dean (Academic)', description: '' },
  { code: 'DD_STUDENT_AFFAIRS', titleMY: 'Timbalan Dekan (Hal Ehwal Siswazah)', titleEN: 'Deputy Dean (Student Affairs)', description: '' },
  { code: 'COORD_ACADEMIC_PROGRAMME', titleMY: 'Penyelaras Program Akademik', titleEN: 'Academic Programme Coordinator', description: '' },
  { code: 'COORD_QUALITY_ASSURANCE', titleMY: 'Penyelaras Jaminan Kualiti', titleEN: 'Quality Assurance Coordinator', description: '' },
  { code: 'AR_ACADEMIC', titleMY: 'Penolong Pendaftar (Akademik)', titleEN: 'Assistant Registrar (Academic)', description: '' },
  { code: 'AR_STUDENT_AFFAIRS', titleMY: 'Penolong Pendaftar (Hal Ehwal Siswazah)', titleEN: 'Assistant Registrar (Student Affairs)', description: '' },
  { code: 'AR_ADMINISTRATION', titleMY: 'Penolong Pendaftar (Pentadbiran)', titleEN: 'Assistant Registrar (Administration)', description: '' }
];

const ORG_SEED_TREE_ = [
  { department: 'PTD', parent: null, position: 'DEAN', order: 1 },
  { department: 'PTD', parent: 'DEAN', position: 'AR_ADMINISTRATION', order: 1 },
  { department: 'AKD', parent: null, position: 'DEAN', order: 1 },
  { department: 'AKD', parent: 'DEAN', position: 'DD_ACADEMIC', order: 1 },
  { department: 'AKD', parent: 'DEAN', position: 'AR_ACADEMIC', order: 2 },
  { department: 'AKD', parent: 'DD_ACADEMIC', position: 'COORD_ACADEMIC_PROGRAMME', order: 1 },
  { department: 'AKD', parent: 'DD_ACADEMIC', position: 'COORD_QUALITY_ASSURANCE', order: 2 },
  { department: 'HES', parent: null, position: 'DEAN', order: 1 },
  { department: 'HES', parent: 'DEAN', position: 'DD_STUDENT_AFFAIRS', order: 1 },
  { department: 'HES', parent: 'DEAN', position: 'AR_STUDENT_AFFAIRS', order: 2 }
];

/** Names supplied by PPS. Matching is best-effort against People; unmatched
 *  officers are reported so an administrator can complete the mapping. */
const ORG_SEED_OFFICERS_ = [
  { position: 'DEAN', department: 'PTD', name: 'Prof. Madya Dr. Is. Mutia Sobihah binti Abd Halim' },
  { position: 'DEAN', department: 'AKD', name: 'Prof. Madya Dr. Is. Mutia Sobihah binti Abd Halim' },
  { position: 'DEAN', department: 'HES', name: 'Prof. Madya Dr. Is. Mutia Sobihah binti Abd Halim' },
  { position: 'AR_ADMINISTRATION', department: 'PTD', name: 'Arif Fahimi bin Chik Ros' },
  { position: 'DD_ACADEMIC', department: 'AKD', name: 'Dr. Fathurrahman bin Lananan' },
  { position: 'COORD_ACADEMIC_PROGRAMME', department: 'AKD', name: 'Dr. Fairuz binti Mohd Nasir' },
  { position: 'COORD_QUALITY_ASSURANCE', department: 'AKD', name: 'Dr. Yusnita binti Yusof' },
  { position: 'AR_ACADEMIC', department: 'AKD', name: 'Nur Fatin Hannani binti Imran' },
  { position: 'DD_STUDENT_AFFAIRS', department: 'HES', name: 'Prof. Madya Dr. Wan Hishamudin bin Wan Jusoh' },
  { position: 'AR_STUDENT_AFFAIRS', department: 'HES', name: 'Arif Fahimi bin Chik Ros' }
];

function readOrgTable_(ss, name) {
  const sheet = ss.getSheetByName(name);
  if (!sheet || sheet.getLastRow() < 2) return [];
  return readTable_(sheet);
}

function ensureOrgSheets_(ss) {
  Object.keys(ORG_SHEETS_).forEach(function(name) {
    let sheet = ss.getSheetByName(name);
    if (!sheet) sheet = ss.insertSheet(name);
    const headers = ORG_SHEETS_[name];
    if (sheet.getLastRow() === 0) {
      sheet.getRange(1, 1, 1, headers.length).setValues([headers]);
      sheet.setFrozenRows(1);
    } else {
      const firstRow = sheet.getRange(1, 1, 1, headers.length).getValues()[0];
      if (headers.some(function(header, index) { return firstRow[index] !== header; })) {
        throw new Error('Sheet "' + name + '" has unexpected headers and was not modified.');
      }
    }
  });
}

function orgAppend_(ss, name, record) {
  const sheet = ss.getSheetByName(name);
  sheet.appendRow(ORG_SHEETS_[name].map(function(header) { return record[header] === undefined ? '' : record[header]; }));
}

function orgReplace_(ss, name, rowNumber, record) {
  const headers = ORG_SHEETS_[name];
  ss.getSheetByName(name).getRange(rowNumber, 1, 1, headers.length)
    .setValues([headers.map(function(header) { return record[header] === undefined ? '' : record[header]; })]);
}

function orgFind_(rows, key, value) {
  return rows.filter(function(row) { return clean_(row[key]) === clean_(value); })[0] || null;
}

function orgIndex_(rows, key) {
  const map = {};
  rows.forEach(function(row) { map[clean_(row[key])] = row; });
  return map;
}

function orgIdentity_() {
  const identity = getSessionIdentity_();
  const ss = openExecutionSpreadsheet_();
  const person = findPerson_(ss.getSheetByName('People'), identity.email);
  if (!person || !person.active) {
    throw new Error('Akaun ' + identity.email + ' bukan pengguna aktif ruang kerja PPS. Hubungi PPS Admin.');
  }
  return { ss: ss, identity: identity, person: person, role: person.role, department: person.department };
}

function assertOrgReady_(ss) {
  const missing = Object.keys(ORG_SHEETS_).filter(function(name) { return !ss.getSheetByName(name); });
  if (missing.length) {
    throw new Error('Modul Organisasi & Tugasan belum disediakan (' + missing.join(', ') + '). Jalankan "Sediakan Modul Organisasi" dalam Tetapan.');
  }
}

function normalizeOrgName_(value) {
  return clean_(value).toLowerCase()
    .replace(/[^a-z\s]/g, ' ')
    .replace(/\b(prof|madya|dr|hj|hjh|haji|bin|binti|bt|b)\b/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function matchPersonByName_(people, name) {
  const target = normalizeOrgName_(name);
  if (!target) return null;
  const exact = people.filter(function(person) { return normalizeOrgName_(person.displayName) === target; })[0];
  if (exact) return exact;
  const targetTokens = target.split(' ').filter(Boolean);
  let best = null;
  let bestScore = 0;
  people.forEach(function(person) {
    const tokens = normalizeOrgName_(person.displayName).split(' ').filter(Boolean);
    if (!tokens.length) return;
    const hits = targetTokens.filter(function(token) { return tokens.indexOf(token) !== -1; }).length;
    if (hits >= 3 && hits > bestScore) { best = person; bestScore = hits; }
  });
  return best;
}

/* ------------------------------------------------------------------ *
 * Migration / seeding
 * ------------------------------------------------------------------ */

function migrateOrganisationModel() {
  const context = orgIdentity_();
  if (context.role !== 'PPS_ADMIN') throw new Error('Hanya PPS Admin boleh menyediakan modul organisasi.');
  const lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    const ss = context.ss;
    ensureOrgSheets_(ss);
    const now = now_();
    const report = { departments: 0, positions: 0, nodes: 0, appointments: 0, vacancies: [], unmatched: [] };

    const departments = readOrgTable_(ss, 'Departments');
    ORG_SEED_DEPARTMENTS_.forEach(function(seed) {
      if (orgFind_(departments, 'departmentCode', seed.code)) return;
      const record = {
        departmentId: newId_('DEPARTMENT'), departmentCode: seed.code, nameMY: seed.nameMY, nameEN: seed.nameEN,
        displayOrder: seed.order, isActive: true, createdAt: now, updatedAt: now
      };
      orgAppend_(ss, 'Departments', record);
      departments.push(record);
      report.departments += 1;
    });

    const positions = readOrgTable_(ss, 'Positions');
    ORG_SEED_POSITIONS_.forEach(function(seed) {
      if (orgFind_(positions, 'positionCode', seed.code)) return;
      const record = {
        positionId: newId_('POSITION'), positionCode: seed.code, titleMY: seed.titleMY, titleEN: seed.titleEN,
        description: seed.description || '', isActive: true, createdAt: now, updatedAt: now
      };
      orgAppend_(ss, 'Positions', record);
      positions.push(record);
      report.positions += 1;
    });

    const nodes = readOrgTable_(ss, 'OrgNodes');
    ORG_SEED_TREE_.forEach(function(seed) {
      const department = orgFind_(departments, 'departmentCode', seed.department);
      const position = orgFind_(positions, 'positionCode', seed.position);
      const parent = seed.parent ? orgFind_(positions, 'positionCode', seed.parent) : null;
      if (!department || !position) return;
      const parentRecord = parent ? nodes.filter(function(node) {
        return clean_(node.departmentId) === clean_(department.departmentId) && clean_(node.positionId) === clean_(parent.positionId);
      })[0] : null;
      const exists = nodes.filter(function(node) {
        return clean_(node.departmentId) === clean_(department.departmentId) && clean_(node.positionId) === clean_(position.positionId);
      })[0];
      if (exists) return;
      const record = {
        nodeId: newId_('NODE'), departmentId: department.departmentId, positionId: position.positionId,
        parentNodeId: parentRecord ? parentRecord.nodeId : '', displayOrder: seed.order || 1,
        isActive: true, createdAt: now, updatedAt: now
      };
      orgAppend_(ss, 'OrgNodes', record);
      nodes.push(record);
      report.nodes += 1;
    });

    const people = readOrgTable_(ss, 'People').filter(function(person) { return String(person.active).toLowerCase() === 'true' || person.active === true; });
    const appointments = readOrgTable_(ss, 'Appointments');
    ORG_SEED_OFFICERS_.forEach(function(seed) {
      const department = orgFind_(departments, 'departmentCode', seed.department);
      const position = orgFind_(positions, 'positionCode', seed.position);
      if (!department || !position) return;
      const person = matchPersonByName_(people, seed.name);
      if (!person) {
        if (report.unmatched.indexOf(seed.name) === -1) report.unmatched.push(seed.name);
        return;
      }
      const exists = appointments.filter(function(appointment) {
        return clean_(appointment.departmentId) === clean_(department.departmentId) &&
          clean_(appointment.positionId) === clean_(position.positionId) &&
          clean_(appointment.userId).toLowerCase() === clean_(person.email).toLowerCase() &&
          (appointment.isActive === true || String(appointment.isActive).toLowerCase() === 'true');
      })[0];
      if (exists) return;
      const record = {
        appointmentId: newId_('APPOINTMENT'), userId: clean_(person.email).toLowerCase(), positionId: position.positionId,
        departmentId: department.departmentId, appointmentType: 'PERMANENT', effectiveFrom: '', effectiveTo: '',
        isActive: true, createdAt: now, updatedAt: now
      };
      orgAppend_(ss, 'Appointments', record);
      appointments.push(record);
      report.appointments += 1;
    });

    writeAudit_(ss, 'OrganisationModel', 'SCHEMA-' + ORG_SCHEMA_VERSION_, 'MIGRATED', '', ORG_SCHEMA_VERSION_, context.identity, report);
    return response_({ report: report, schemaVersion: ORG_SCHEMA_VERSION_ });
  } finally {
    lock.releaseLock();
  }
}

/* ------------------------------------------------------------------ *
 * Reads
 * ------------------------------------------------------------------ */

function buildOrgSnapshotFromTables_(departmentsRows, positionsRows, nodesRows, appointmentsRows, peopleRows) {
  const departments = (departmentsRows || []).filter(isActiveRow_).sort(function(a, b) { return Number(a.displayOrder) - Number(b.displayOrder); });
  const positions = (positionsRows || []).filter(isActiveRow_);
  const nodes = (nodesRows || []).filter(isActiveRow_);
  const appointments = (appointmentsRows || []).filter(isActiveRow_);
  const people = (peopleRows || []).filter(function(person) {
    return person.active === true || String(person.active).toLowerCase() === 'true';
  }).map(function(person) {
    return { personId: person.personId, email: clean_(person.email).toLowerCase(), displayName: person.displayName, role: person.role, department: person.department };
  });
  const peopleByEmail = orgIndex_(people, 'email');
  const enrichedAppointments = appointments.map(function(appointment) {
    const person = peopleByEmail[clean_(appointment.userId).toLowerCase()] || null;
    return {
      appointmentId: appointment.appointmentId, userId: clean_(appointment.userId).toLowerCase(),
      positionId: appointment.positionId, departmentId: appointment.departmentId,
      appointmentType: appointment.appointmentType || 'PERMANENT',
      effectiveFrom: sheetDateIso_(appointment.effectiveFrom), effectiveTo: sheetDateIso_(appointment.effectiveTo),
      displayName: person ? person.displayName : '', email: person ? person.email : '',
      vacant: !person
    };
  });
  return { departments: departments, positions: positions, nodes: nodes, appointments: enrichedAppointments, people: people };
}

function buildOrgSnapshot_(ss) {
  return buildOrgSnapshotFromTables_(
    readOrgTable_(ss, 'Departments'),
    readOrgTable_(ss, 'Positions'),
    readOrgTable_(ss, 'OrgNodes'),
    readOrgTable_(ss, 'Appointments'),
    readOrgTable_(ss, 'People')
  );
}

function isActiveRow_(row) {
  return row.isActive === true || String(row.isActive).toLowerCase() === 'true';
}

/**
 * Administrative appointment endpoint.
 * Idempotent: appointing the same person to the same position in the same
 * department is a no-op. A different officer replaces the current holder and
 * the previous appointment is deactivated, never deleted.
 */
function appointOfficer(payload) {
  const context = orgIdentity_();
  if (context.role !== 'PPS_ADMIN') throw new Error('Hanya PPS Admin boleh melantik pegawai.');
  payload = payload || {};
  const ss = context.ss;
  assertOrgReady_(ss);
  const lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    const position = orgFind_(readOrgTable_(ss, 'Positions'), 'positionCode', required_(payload.positionCode, 'positionCode'));
    const department = orgFind_(readOrgTable_(ss, 'Departments'), 'departmentCode', required_(payload.departmentCode, 'departmentCode'));
    if (!position) throw new Error('Jawatan tidak dijumpai: ' + payload.positionCode);
    if (!department) throw new Error('Jabatan tidak dijumpai: ' + payload.departmentCode);
    const email = email_(payload.email, 'email');
    const person = findPerson_(ss.getSheetByName('People'), email);
    if (!person) throw new Error('E-mel ' + email + ' tiada dalam jadual People.');
    if (!person.active) throw new Error('Akaun ' + email + ' tidak aktif dalam People.');

    const sheet = ss.getSheetByName('Appointments');
    const rows = readTable_(sheet).map(function(record, index) { return { record: record, row: index + 2 }; });
    let current = null;
    rows.forEach(function(entry) {
      const sameSlot = clean_(entry.record.positionId) === clean_(position.positionId) && clean_(entry.record.departmentId) === clean_(department.departmentId);
      if (!sameSlot || !isActiveRow_(entry.record)) return;
      if (clean_(entry.record.userId).toLowerCase() === email) { current = entry.record; return; }
      orgReplace_(ss, 'Appointments', entry.row, Object.assign({}, entry.record, { isActive: false, effectiveTo: payload.effectiveTo || isoToday_(), updatedAt: now_() }));
      writeAudit_(ss, 'Appointment', entry.record.appointmentId, 'REPLACED', '', '', context.identity, { from: entry.record.userId, to: email, positionCode: position.positionCode });
    });
    if (current) return response_({ appointment: current, unchanged: true });

    const now = now_();
    const record = {
      appointmentId: newId_('APPOINTMENT'), userId: email, positionId: position.positionId, departmentId: department.departmentId,
      appointmentType: clean_(payload.appointmentType) || 'PERMANENT',
      effectiveFrom: clean_(payload.effectiveFrom), effectiveTo: clean_(payload.effectiveTo),
      isActive: true, createdAt: now, updatedAt: now
    };
    orgAppend_(ss, 'Appointments', record);
    writeAudit_(ss, 'Appointment', record.appointmentId, 'CREATED', '', 1, context.identity, {
      positionCode: position.positionCode, departmentCode: department.departmentCode, email: email
    });
    return response_({ appointment: record });
  } finally {
    lock.releaseLock();
  }
}

function isoToday_() {
  return Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyy-MM-dd');
}

function getOrganisationBootstrap() {
  const context = orgIdentity_();
  const ss = context.ss;
  assertOrgReady_(ss);
  const snapshot = buildOrgSnapshot_(ss);
  const myAppointments = snapshot.appointments.filter(function(appointment) {
    return appointment.email === context.identity.email;
  });
  return response_({
    schemaVersion: ORG_SCHEMA_VERSION_,
    nodeLayout: jsonSafe_(readNodeLayouts_(ss)),
    me: {
      email: context.identity.email, displayName: context.person.displayName, role: context.role,
      department: context.department, appointments: myAppointments
    },
    departments: snapshot.departments,
    positions: snapshot.positions,
    nodes: snapshot.nodes,
    appointments: snapshot.appointments,
    people: snapshot.people
  });
}

const TASK_DELEGATES_HEADERS_ = ['delegationId', 'taskId', 'delegateUserId', 'delegateAppointmentId', 'delegateDepartmentId', 'delegateNameSnapshot', 'delegatePositionSnapshot', 'note', 'checklistItemId', 'checklistText', 'status', 'progress', 'completedAt', 'completedBy', 'createdBy', 'createdAt', 'updatedAt', 'isActive'];

function ensureTaskDelegatesSheet_(ss) {
  let sheet = ss.getSheetByName('OpTaskDelegates');
  if (!sheet) {
    sheet = ss.insertSheet('OpTaskDelegates');
    sheet.getRange(1, 1, 1, TASK_DELEGATES_HEADERS_.length).setValues([TASK_DELEGATES_HEADERS_]);
    sheet.setFrozenRows(1);
    return sheet;
  }
  const first = sheet.getRange(1, 1, 1, TASK_DELEGATES_HEADERS_.length).getValues()[0];
  if (TASK_DELEGATES_HEADERS_.some(function(header, index) { return clean_(first[index]) !== header; })) {
    throw new Error('Sheet "OpTaskDelegates" mempunyai header tidak dijangka.');
  }
  return sheet;
}

function taskDelegateEntries_(ss) {
  const sheet = ss.getSheetByName('OpTaskDelegates');
  if (!sheet || sheet.getLastRow() < 2) return [];
  return readTable_(sheet).map(function(record, index) { return { record: record, row: index + 2 }; });
}

function taskDelegatesFor_(ss, taskId) {
  return taskDelegateEntries_(ss).filter(function(entry) {
    return clean_(entry.record.taskId) === clean_(taskId) && String(entry.record.isActive).toLowerCase() !== 'false';
  });
}

function taskDelegateReplace_(ss, row, record) {
  ss.getSheetByName('OpTaskDelegates').getRange(row, 1, 1, TASK_DELEGATES_HEADERS_.length)
    .setValues([TASK_DELEGATES_HEADERS_.map(function(header) { return record[header] === undefined ? '' : record[header]; })]);
}

function taskDelegateAppend_(ss, record) {
  const sheet = ensureTaskDelegatesSheet_(ss);
  sheet.appendRow(TASK_DELEGATES_HEADERS_.map(function(header) { return record[header] === undefined ? '' : record[header]; }));
}

function taskDelegateView_(record) {
  const email = clean_(record.delegateUserId).toLowerCase();
  return {
    delegationId: clean_(record.delegationId), userId: email, email: email,
    name: clean_(record.delegateNameSnapshot) || email,
    position: clean_(record.delegatePositionSnapshot),
    departmentId: clean_(record.delegateDepartmentId),
    note: clean_(record.note), checklistItemId: clean_(record.checklistItemId), checklistText: clean_(record.checklistText),
    status: clean_(record.status), progress: Number(record.progress || 0),
    completedAt: record.completedAt || '', completedBy: clean_(record.completedBy).toLowerCase(),
    createdAt: record.createdAt || ''
  };
}

function completeTaskDelegates_(ss, taskId, actorEmail, now) {
  if (!ss.getSheetByName('OpTaskDelegates')) return;
  taskDelegatesFor_(ss, taskId).forEach(function(entry) {
    taskDelegateReplace_(ss, entry.row, Object.assign({}, entry.record, {
      status: 'COMPLETED', progress: 100, completedAt: now, completedBy: actorEmail, updatedAt: now
    }));
  });
}

function resetTaskDelegates_(ss, taskId, now) {
  if (!ss.getSheetByName('OpTaskDelegates')) return;
  taskDelegatesFor_(ss, taskId).forEach(function(entry) {
    taskDelegateReplace_(ss, entry.row, Object.assign({}, entry.record, {
      status: 'ONGOING', progress: 99, completedAt: '', completedBy: '', updatedAt: now
    }));
  });
}

function cancelTaskDelegates_(ss, taskId, now) {
  if (!ss.getSheetByName('OpTaskDelegates')) return;
  taskDelegatesFor_(ss, taskId).forEach(function(entry) {
    taskDelegateReplace_(ss, entry.row, Object.assign({}, entry.record, { status: 'CANCELLED', updatedAt: now }));
  });
}

function assembleOperationalTasks_(tasks, assignments, delegateRows) {
  const assignmentsByTask = {};
  (assignments || []).forEach(function(assignment) {
    const key = clean_(assignment.taskId);
    if (!assignmentsByTask[key]) assignmentsByTask[key] = [];
    assignmentsByTask[key].push(assignment);
  });
  const delegatesByTask = {};
  (delegateRows || []).forEach(function(record) {
    if (String(record.isActive).toLowerCase() === 'false') return;
    const key = clean_(record.taskId);
    if (!delegatesByTask[key]) delegatesByTask[key] = [];
    delegatesByTask[key].push(record);
  });
  return (tasks || []).map(function(task) {
    return Object.assign({}, task, {
      assignments: assignmentsByTask[clean_(task.taskId)] || [],
      delegates: delegatesByTask[clean_(task.taskId)] || []
    });
  });
}

function loadOperationalTasks_(ss) {
  const delegateSheet = ss.getSheetByName('OpTaskDelegates');
  const delegateRows = delegateSheet && delegateSheet.getLastRow() >= 2 ? readTable_(delegateSheet) : [];
  return assembleOperationalTasks_(readOrgTable_(ss, 'OpTasks'), readOrgTable_(ss, 'OpTaskAssignments'), delegateRows);
}

const TASK_HEALTH_SORT_RANK_ = { OVERDUE: 0, DUE_TODAY: 1, DUE_SOON: 2, ON_TRACK: 3, COMPLETED_LATE: 4, COMPLETED_ON_TIME: 5, CANCELLED: 6, NO_DEADLINE: 7 };

function finalizeOperationalTaskViews_(views, departmentsById) {
  views.forEach(function(view) { view.departmentName = departmentsById[view.ownerDepartmentId] ? departmentsById[view.ownerDepartmentId].nameMY : ''; });
  views.sort(function(a, b) {
    const ra = TASK_HEALTH_SORT_RANK_[a.deadlineHealth] === undefined ? 9 : TASK_HEALTH_SORT_RANK_[a.deadlineHealth];
    const rb = TASK_HEALTH_SORT_RANK_[b.deadlineHealth] === undefined ? 9 : TASK_HEALTH_SORT_RANK_[b.deadlineHealth];
    return ra - rb;
  });
  return views;
}

function operationalTaskViews_(tasks, email, departmentsById) {
  const views = (tasks || []).map(function(task) { return taskView_(task, { email: email }, {}); });
  return finalizeOperationalTaskViews_(views, departmentsById);
}

/**
 * Single-call Organisation & Tasks workspace bootstrap.
 * Reads every sheet required for the chart and task panel once and returns
 * org structure + full task views together (instead of three sequential RPCs
 * that each re-read People/Departments).
 */
function getOrgModuleBootstrap() {
  const identity = getSessionIdentity_();
  const ss = openExecutionSpreadsheet_();
  const peopleRows = readOrgTable_(ss, 'People');
  const peopleByEmail = {};
  peopleRows.forEach(function(person) {
    const key = clean_(person.email).toLowerCase();
    if (key) peopleByEmail[key] = person;
  });
  const personRow = peopleByEmail[clean_(identity.email).toLowerCase()];
  const personActive = !!personRow && (personRow.active === true || String(personRow.active).toLowerCase() === 'true');
  if (!personActive) throw new Error('Akaun ' + identity.email + ' bukan pengguna aktif ruang kerja PPS. Hubungi PPS Admin.');
  const person = Object.assign({}, personRow, { active: true });
  const context = { ss: ss, identity: identity, person: person, role: person.role, department: person.department };
  assertOrgReady_(ss);

  const departmentRows = readOrgTable_(ss, 'Departments');
  const positionRows = readOrgTable_(ss, 'Positions');
  const nodeRows = readOrgTable_(ss, 'OrgNodes');
  const appointmentRows = readOrgTable_(ss, 'Appointments');
  const snapshot = buildOrgSnapshotFromTables_(departmentRows, positionRows, nodeRows, appointmentRows, peopleRows);
  const delegateSheet = ss.getSheetByName('OpTaskDelegates');
  const delegateRows = delegateSheet && delegateSheet.getLastRow() >= 2 ? readTable_(delegateSheet) : [];
  const tasks = assembleOperationalTasks_(readOrgTable_(ss, 'OpTasks'), readOrgTable_(ss, 'OpTaskAssignments'), delegateRows);
  const visible = visibleTasksFor_(tasks, context);
  const views = operationalTaskViews_(visible, context.identity.email, orgIndex_(departmentRows, 'departmentId'));
  const myAppointments = snapshot.appointments.filter(function(appointment) {
    return appointment.email === context.identity.email;
  });

  return response_({
    schemaVersion: ORG_SCHEMA_VERSION_,
    nodeLayout: jsonSafe_(readNodeLayouts_(ss)),
    me: {
      email: context.identity.email, displayName: person.displayName, role: context.role,
      department: context.department, appointments: myAppointments
    },
    departments: snapshot.departments,
    positions: snapshot.positions,
    nodes: snapshot.nodes,
    appointments: snapshot.appointments,
    people: snapshot.people,
    tasks: jsonSafe_(views)
  });
}

/** Sheets may store an ISO date string as a Date; normalise back to YYYY-MM-DD. */
function sheetDateIso_(value) {
  if (!value) return '';
  if (Object.prototype.toString.call(value) === '[object Date]') {
    if (isNaN(value.getTime())) return '';
    return Utilities.formatDate(value, Session.getScriptTimeZone(), 'yyyy-MM-dd');
  }
  const text = clean_(value);
  const match = text.match(/^(\d{4}-\d{2}-\d{2})/);
  return match ? match[1] : text;
}

/** Sheets stores "10:00" as a time-of-day Date; normalise back to HH:mm. */
function sheetTimeIso_(value) {
  if (!value) return '';
  if (Object.prototype.toString.call(value) === '[object Date]') {
    if (isNaN(value.getTime())) return '';
    return Utilities.formatDate(value, Session.getScriptTimeZone(), 'HH:mm');
  }
  const text = clean_(value);
  const match = text.match(/(\d{2}:\d{2})/);
  return match ? match[1] : text;
}

function deadlineHealth_(task) {
  const status = clean_(task.status);
  const dueDate = sheetDateIso_(task.dueDate);
  if (!dueDate) return 'NO_DEADLINE';
  const dueTime = sheetTimeIso_(task.dueTime) || '23:59';
  const due = new Date(dueDate + 'T' + (dueTime.length === 5 ? dueTime : '23:59') + ':00+08:00');
  if (isNaN(due.getTime())) return 'NO_DEADLINE';
  const completedAt = task.completedAt;
  if (status === 'COMPLETED') {
    if (!completedAt) return 'COMPLETED';
    return new Date(completedAt) <= due ? 'COMPLETED_ON_TIME' : 'COMPLETED_LATE';
  }
  if (clean_(task.recordState) === 'CANCELLED') return 'CANCELLED';
  const now = new Date();
  if (now > due) return 'OVERDUE';
  const days = (due - now) / 86400000;
  if (days <= 0.5) return 'DUE_TODAY';
  if (days <= ORG_DUE_SOON_DAYS_) return 'DUE_SOON';
  return 'ON_TRACK';
}

function taskView_(task, me, peopleByEmail) {
  const accountable = (task.assignments || []).filter(function(assignment) {
    return clean_(assignment.assignmentRole || 'ACCOUNTABLE') === 'ACCOUNTABLE';
  })[0] || (task.assignments || [])[0] || null;
  const meEmail = clean_(me && me.email).toLowerCase();
  const delegates = (task.delegates || []).map(taskDelegateView_);
  return {
    taskId: task.taskId, taskCode: task.taskCode, title: task.title, description: task.description,
    issuerUserId: clean_(task.issuerUserId).toLowerCase(), issuerName: task.issuerNameSnapshot, issuerPosition: task.issuerPositionSnapshot,
    issuerDepartmentId: task.issuerDepartmentId, ownerDepartmentId: task.ownerDepartmentId,
    relatedProjectId: task.relatedProjectId, parentTaskId: task.parentTaskId,
    priority: task.priority || 'NORMAL', issuedAt: task.issuedAt, dueDate: sheetDateIso_(task.dueDate), dueTime: sheetTimeIso_(task.dueTime),
    status: task.status, progress: Number(task.progress || 0), recordState: task.recordState || 'PUBLISHED',
    completedAt: task.completedAt, completedBy: task.completedBy,
    createdAt: task.createdAt, updatedAt: task.updatedAt, version: Number(task.version || 1),
    deadlineHealth: deadlineHealth_(task),
    assignment: accountable ? {
      assignmentId: accountable.assignmentId,
      recipientAppointmentId: clean_(accountable.recipientAppointmentId),
      recipientUserId: clean_(accountable.recipientUserId).toLowerCase(),
      recipientName: accountable.recipientNameSnapshot,
      recipientPosition: accountable.recipientPositionSnapshot,
      recipientDepartmentId: accountable.recipientDepartmentId,
      status: accountable.status || task.status,
      progress: Number(accountable.progress === '' ? task.progress : accountable.progress || 0),
      acknowledgedAt: accountable.acknowledgedAt,
      assignmentState: accountable.assignmentState || 'ASSIGNED'
    } : null,
    delegates: delegates,
    completedWith: delegates.filter(function(delegate) { return clean_(delegate.completedAt); }).map(function(delegate) { return { userId: delegate.userId, name: delegate.name }; }),
    isIssuer: clean_(task.issuerUserId).toLowerCase() === meEmail,
    isRecipient: accountable ? clean_(accountable.recipientUserId).toLowerCase() === meEmail : false,
    isDelegate: delegates.some(function(delegate) { return delegate.userId === meEmail; })
  };
}

function visibleTasksFor_(tasks, context) {
  // All active workspace members may read every operational task so they can
  // see each other's work on the board; edits stay restricted.
  return tasks;
}

function getOperationalTaskSummary() {
  const context = orgIdentity_();
  assertOrgReady_(context.ss);
  const tasks = visibleTasksFor_(loadOperationalTasks_(context.ss), context)
    .filter(function(task) { return clean_(task.recordState) !== 'DRAFT'; });
  const summary = { active: 0, planning: 0, ongoing: 0, overdue: 0, dueSoon: 0, completed: 0, awaitingAck: 0, cancelled: 0, byDepartment: {} };
  const departmentNames = orgIndex_(readOrgTable_(context.ss, 'Departments'), 'departmentId');
  tasks.forEach(function(task) {
    const view = taskView_(task, { email: context.identity.email }, {});
    const departmentId = clean_(task.ownerDepartmentId) || 'UNASSIGNED';
    if (!summary.byDepartment[departmentId]) {
      summary.byDepartment[departmentId] = {
        name: departmentNames[departmentId] ? departmentNames[departmentId].nameMY : 'Tanpa jabatan',
        active: 0, overdue: 0, completed: 0
      };
    }
    if (clean_(task.recordState) === 'CANCELLED') { summary.cancelled += 1; return; }
    if (view.status === 'COMPLETED') {
      summary.completed += 1;
      summary.byDepartment[departmentId].completed += 1;
      return;
    }
    summary.active += 1;
    summary.byDepartment[departmentId].active += 1;
    if (view.status === 'PLANNING') summary.planning += 1;
    if (view.status === 'ONGOING') summary.ongoing += 1;
    if (view.deadlineHealth === 'OVERDUE') { summary.overdue += 1; summary.byDepartment[departmentId].overdue += 1; }
    if (view.deadlineHealth === 'DUE_SOON' || view.deadlineHealth === 'DUE_TODAY') summary.dueSoon += 1;
    if (view.isRecipient && view.assignment && !view.assignment.acknowledgedAt) summary.awaitingAck += 1;
  });
  return response_({ summary: summary });
}

function getOperationalTasks(options) {
  const context = orgIdentity_();
  assertOrgReady_(context.ss);
  options = options || {};
  const me = { email: context.identity.email };
  const departments = orgIndex_(readOrgTable_(context.ss, 'Departments'), 'departmentId');
  let entries = visibleTasksFor_(loadOperationalTasks_(context.ss), context).map(function(task) {
    return { task: task, view: taskView_(task, me, {}) };
  });
  if (options.scope === 'mine') entries = entries.filter(function(entry) { return entry.view.isRecipient || entry.view.isIssuer; });
  if (options.scope === 'issued') entries = entries.filter(function(entry) { return entry.view.isIssuer; });
  if (options.scope === 'archive') entries = entries.filter(function(entry) { return entry.view.status === 'COMPLETED'; });
  else if (!options.includeCompleted) entries = entries.filter(function(entry) { return entry.view.status !== 'COMPLETED'; });
  if (options.departmentId && options.departmentId !== 'ALL') {
    entries = entries.filter(function(entry) {
      return clean_(entry.task.ownerDepartmentId) === clean_(options.departmentId) || clean_(entry.task.issuerDepartmentId) === clean_(options.departmentId);
    });
  }
  const needle = clean_(options.query).toLowerCase();
  if (needle) {
    entries = entries.filter(function(entry) {
      const task = entry.task;
      return [task.title, task.description, task.issuerNameSnapshot, task.taskCode].some(function(value) {
        return clean_(value).toLowerCase().indexOf(needle) !== -1;
      }) || (task.assignments || []).some(function(assignment) {
        return clean_(assignment.recipientNameSnapshot).toLowerCase().indexOf(needle) !== -1;
      });
    });
  }
  const views = finalizeOperationalTaskViews_(entries.map(function(entry) { return entry.view; }), departments);
  return response_({ tasks: jsonSafe_(views) });
}

function isBroadDelegationPosition_(position) {
  const code = clean_(position && position.positionCode).toUpperCase();
  const title = clean_(position && position.titleMY);
  if (/^(DEAN|DD_|COORD_|AR_|PPT_)/.test(code)) return true;
  return /^(Dekan|Timbalan Dekan|Penyelaras|Penolong Pendaftar|Penolong Pegawai Tadbir)/i.test(title);
}

function taskDelegateInfo_(ss, recipientEmail) {
  const targetEmail = clean_(recipientEmail).toLowerCase();
  if (!targetEmail) return { scope: 'SUBORDINATES', options: [] };
  const snapshot = buildOrgSnapshot_(ss);
  const nodes = snapshot.nodes;
  const positions = orgIndex_(snapshot.positions, 'positionId');
  const departments = orgIndex_(snapshot.departments, 'departmentId');
  const departmentsOrder = function(departmentId) {
    return Number((departments[clean_(departmentId)] || {}).displayOrder || 99);
  };
  const recipientAppointments = snapshot.appointments.filter(function(appointment) {
    return clean_(appointment.email).toLowerCase() === targetEmail;
  });
  const broad = recipientAppointments.some(function(appointment) {
    return isBroadDelegationPosition_(positions[clean_(appointment.positionId)]);
  });

  const appointmentsBySlot = {};
  snapshot.appointments.forEach(function(appointment) {
    const key = clean_(appointment.positionId) + '|' + clean_(appointment.departmentId);
    if (!appointmentsBySlot[key]) appointmentsBySlot[key] = [];
    appointmentsBySlot[key].push(appointment);
  });
  const seenEmails = {};
  const options = [];
  const pushOption = function(appointment, node) {
    const email = clean_(appointment.email).toLowerCase();
    if (!email || email === targetEmail || seenEmails[email]) return;
    seenEmails[email] = true;
    const position = positions[clean_(node.positionId)] || {};
    const department = departments[clean_(node.departmentId)] || {};
    options.push({
      appointmentId: clean_(appointment.appointmentId),
      email: email,
      name: clean_(appointment.displayName) || email,
      positionId: clean_(node.positionId),
      position: clean_(position.titleMY),
      departmentId: clean_(node.departmentId),
      department: clean_(department.nameMY)
    });
  };

  if (broad) {
    const allAppointments = snapshot.appointments.slice().sort(function(a, b) {
      return departmentsOrder(a.departmentId) - departmentsOrder(b.departmentId);
    });
    allAppointments.forEach(function(appointment) {
      const node = nodes.filter(function(item) {
        return clean_(item.positionId) === clean_(appointment.positionId) && clean_(item.departmentId) === clean_(appointment.departmentId);
      })[0];
      if (node) pushOption(appointment, node);
    });
    return { scope: 'ALL', options: options };
  }

  const childrenByParent = {};
  nodes.forEach(function(node) {
    const key = clean_(node.parentNodeId);
    if (!childrenByParent[key]) childrenByParent[key] = [];
    childrenByParent[key].push(node);
  });
  const seedNodes = {};
  recipientAppointments.forEach(function(appointment) {
    nodes.forEach(function(node) {
      if (clean_(node.positionId) === clean_(appointment.positionId) && clean_(node.departmentId) === clean_(appointment.departmentId)) {
        seedNodes[node.nodeId] = true;
      }
    });
  });
  const visited = {};
  const descendants = [];
  let frontier = Object.keys(seedNodes);
  while (frontier.length) {
    const next = [];
    frontier.forEach(function(nodeId) {
      (childrenByParent[nodeId] || []).forEach(function(child) {
        if (visited[child.nodeId]) return;
        visited[child.nodeId] = true;
        descendants.push(child);
        next.push(child.nodeId);
      });
    });
    frontier = next;
  }
  descendants.sort(function(a, b) {
    const da = departmentsOrder(a.departmentId);
    const db = departmentsOrder(b.departmentId);
    if (da !== db) return da - db;
    return Number(a.displayOrder || 0) - Number(b.displayOrder || 0);
  });
  descendants.forEach(function(node) {
    const candidates = appointmentsBySlot[clean_(node.positionId) + '|' + clean_(node.departmentId)] || [];
    candidates.forEach(function(appointment) { pushOption(appointment, node); });
  });
  return { scope: 'SUBORDINATES', options: options };
}

function taskDelegateOptions_(ss, recipientEmail) {
  return taskDelegateInfo_(ss, recipientEmail).options;
}

function getOperationalTaskDetail(taskId) {
  const context = orgIdentity_();
  assertOrgReady_(context.ss);
  const ss = context.ss;
  const tasks = loadOperationalTasks_(ss);
  const task = orgFind_(tasks, 'taskId', taskId);
  if (!task) throw new Error('Tugasan tidak dijumpai.');
  const view = taskView_(task, { email: context.identity.email }, {});
  const comments = readOrgTable_(ss, 'OpTaskComments')
    .filter(function(comment) { return clean_(comment.taskId) === clean_(taskId) && String(comment.isDeleted).toLowerCase() !== 'true'; })
    .sort(function(a, b) { return new Date(a.createdAt) - new Date(b.createdAt); });
  const history = readOrgTable_(ss, 'OpTaskProgress')
    .filter(function(entry) { return clean_(entry.taskId) === clean_(taskId); })
    .sort(function(a, b) { return new Date(a.updatedAt) - new Date(b.updatedAt); });
  const canDelegate = !!(view.assignment && (view.isRecipient || context.role === 'PPS_ADMIN') &&
    clean_(view.recordState) !== 'CANCELLED' && clean_(view.status) !== 'COMPLETED');
  const delegationInfo = canDelegate ? taskDelegateInfo_(ss, view.assignment.recipientUserId) : { scope: 'SUBORDINATES', options: [] };
  return response_({
    task: jsonSafe_(view),
    delegation: jsonSafe_({
      canDelegate: canDelegate,
      scope: delegationInfo.scope,
      options: delegationInfo.options
    }),
    checklist: jsonSafe_(checklistRows_(ss, taskId).map(function(entry) { return checklistView_(entry, peopleNameMap_(ss)); })),
    links: jsonSafe_(taskLinks_(ss, taskId)),
    comments: comments.map(function(comment) {
      return {
        commentId: comment.commentId, authorName: comment.authorNameSnapshot, authorPosition: comment.authorPositionSnapshot,
        authorUserId: clean_(comment.authorUserId).toLowerCase(), message: comment.message, createdAt: comment.createdAt
      };
    }),
    history: jsonSafe_(history.map(function(entry) {
      return {
        historyId: entry.historyId, previousStatus: entry.previousStatus, newStatus: entry.newStatus,
        previousProgress: entry.previousProgress, newProgress: entry.newProgress,
        updateNote: entry.updateNote, updatedBy: entry.updatedBy, updatedAt: entry.updatedAt
      };
    }))
  });
}

/* ------------------------------------------------------------------ *
 * Mutations
 * ------------------------------------------------------------------ */

function orgAppointmentById_(appointments, id) {
  const appointment = orgFind_(appointments, 'appointmentId', id);
  if (!appointment || !isActiveRow_(appointment)) throw new Error('Appointment tidak sah atau tidak aktif.');
  return appointment;
}

function assertOperationalIssuer_(context, appointment) {
  if (clean_(appointment.userId).toLowerCase() !== context.identity.email && context.role !== 'PPS_ADMIN') {
    throw new Error('Anda hanya boleh mengeluarkan arahan di bawah appointment anda sendiri.');
  }
}

function createOperationalTask(payload) {
  const context = orgIdentity_();
  const ss = context.ss;
  assertOrgReady_(ss);
  payload = payload || {};
  const requestKey = clean_(payload.requestKey);
  if (requestKey) {
    const existing = orgFind_(readOrgTable_(ss, 'OpTasks'), 'requestKey', requestKey);
    if (existing) return response_({ task: jsonSafe_(taskView_(Object.assign({}, existing, { assignments: readOrgTable_(ss, 'OpTaskAssignments').filter(function(a) { return clean_(a.taskId) === clean_(existing.taskId); }) }), { email: context.identity.email }, {})), duplicate: true });
  }
  const lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    const appointments = readOrgTable_(ss, 'Appointments').filter(isActiveRow_);
    const positions = orgIndex_(readOrgTable_(ss, 'Positions'), 'positionId');
    const departments = orgIndex_(readOrgTable_(ss, 'Departments'), 'departmentId');
    const issuerAppointment = orgAppointmentById_(appointments, required_(payload.issuerAppointmentId, 'issuerAppointmentId'));
    assertOperationalIssuer_(context, issuerAppointment);
    const recipientAppointment = orgAppointmentById_(appointments, required_(payload.recipientAppointmentId, 'recipientAppointmentId'));
    if (!clean_(recipientAppointment.userId)) throw new Error('Jawatan penerima masih kosong. Lantik pegawai terlebih dahulu.');
    const priority = clean_(payload.priority) || 'NORMAL';
    if (ORG_PRIORITIES_.indexOf(priority) === -1) throw new Error('Priority tidak sah.');
    const dueDate = isoDate_(payload.dueDate, 'dueDate');
    const dueTime = clean_(payload.dueTime);
    if (dueTime && !/^([01]\d|2[0-3]):[0-5]\d$/.test(dueTime)) throw new Error('dueTime mesti dalam format HH:mm.');
    const recordState = clean_(payload.recordState) === 'DRAFT' ? 'DRAFT' : 'PUBLISHED';
    const now = now_();
    const taskId = newId_('OPTASK');
    const ownerDepartmentId = clean_(recipientAppointment.departmentId);
    const issuerPosition = positions[issuerAppointment.positionId] ? positions[issuerAppointment.positionId].titleMY : '';
    const recipientPosition = positions[recipientAppointment.positionId] ? positions[recipientAppointment.positionId].titleMY : '';
    const peopleByEmail = {};
    readOrgTable_(ss, 'People').forEach(function(person) { peopleByEmail[clean_(person.email).toLowerCase()] = person; });
    const recipientPerson = peopleByEmail[clean_(recipientAppointment.userId).toLowerCase()];
    const task = {
      taskId: taskId, taskCode: 'T-' + Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyMMdd') + '-' + String(readOrgTable_(ss, 'OpTasks').length + 1).padStart(3, '0'),
      title: required_(payload.title, 'title'), description: required_(payload.description, 'description'),
      issuerUserId: context.identity.email, issuerAppointmentId: issuerAppointment.appointmentId,
      issuerDepartmentId: issuerAppointment.departmentId, issuerNameSnapshot: context.person.displayName || context.identity.email,
      issuerPositionSnapshot: issuerPosition, ownerDepartmentId: ownerDepartmentId,
      relatedProjectId: clean_(payload.relatedProjectId), parentTaskId: clean_(payload.parentTaskId),
      priority: priority, issuedAt: now, dueDate: dueDate, dueTime: dueTime,
      status: 'PLANNING', progress: 0, recordState: recordState,
      completedAt: '', completedBy: '', createdAt: now, updatedAt: now, updatedBy: context.identity.email,
      version: 1, requestKey: requestKey, cancelReason: '', reopenReason: ''
    };
    orgAppend_(ss, 'OpTasks', task);
    const assignment = {
      assignmentId: newId_('ASSIGNMENT'), taskId: taskId, recipientUserId: clean_(recipientAppointment.userId).toLowerCase(),
      recipientAppointmentId: recipientAppointment.appointmentId, recipientDepartmentId: recipientAppointment.departmentId,
      recipientNameSnapshot: recipientPerson ? (recipientPerson.displayName || recipientPerson.email) : clean_(recipientAppointment.userId),
      recipientPositionSnapshot: recipientPosition, assignmentRole: 'ACCOUNTABLE', assignmentState: recordState === 'DRAFT' ? 'DRAFT' : 'ASSIGNED',
      status: 'PLANNING', progress: 0, assignedAt: now, acknowledgedAt: '', completedAt: '', updatedAt: now, version: 1
    };
    orgAppend_(ss, 'OpTaskAssignments', assignment);
    if (recordState === 'PUBLISHED') {
      notifyUser_(ss, assignment.recipientUserId, taskId, 'TASK_ASSIGNED', 'Tugasan baharu: ' + task.title, context.person.displayName + ' (' + issuerPosition + ') menugaskan anda tugasan ' + task.taskCode + '.');
    }
    writeAudit_(ss, 'OperationalTask', taskId, recordState === 'DRAFT' ? 'DRAFT_CREATED' : 'CREATED', '', 1, context.identity, {
      title: task.title, ownerDepartmentId: ownerDepartmentId, recipientUserId: assignment.recipientUserId, departmentName: departments[ownerDepartmentId] ? departments[ownerDepartmentId].nameMY : ''
    });
    return response_({ task: jsonSafe_(taskView_(Object.assign({}, task, { assignments: [assignment] }), { email: context.identity.email }, {})) });
  } finally {
    lock.releaseLock();
  }
}

function notificationsEmailEnabled_() {
  return clean_(PropertiesService.getScriptProperties().getProperty('NOTIFY_EMAIL')).toLowerCase() === 'on';
}

function notifyUser_(ss, userId, taskId, eventType, title, message) {
  const email = clean_(userId).toLowerCase();
  if (!email) return;
  const eventKey = eventType + ':' + taskId + ':' + email;
  const existing = orgFind_(readOrgTable_(ss, 'OpNotifications'), 'eventKey', eventKey);
  if (existing) return;
  orgAppend_(ss, 'OpNotifications', {
    notificationId: newId_('NOTIFICATION'), recipientUserId: email, taskId: taskId, eventType: eventType,
    eventKey: eventKey, title: title, message: message, isRead: false, createdAt: now_(), readAt: ''
  });
  // Optional: e-mail mirror. Disabled by default; failures never block the workflow.
  if (!notificationsEmailEnabled_()) return;
  try {
    const html = buildModuleEmailHtml_({
      eyebrow: 'PPS GGN · Notifikasi Tugasan',
      title: title,
      intro: message,
      footerNote: 'Log masuk ke papan untuk melihat butiran tugasan.'
    });
    sendModuleMail_({ to: email, subject: '[GGN] ' + title, htmlBody: html, inlineImages: moduleMailInlineImages_() });
  } catch (error) {
    writeAudit_(ss, 'Notification', eventKey, 'EMAIL_FAILED', '', '', { email: 'system' }, { error: String(error && error.message || error) });
  }
}

function mutateTaskAssignment_(taskId, expectedVersion, mutator) {
  const context = orgIdentity_();
  const ss = context.ss;
  assertOrgReady_(ss);
  const lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    const taskSheet = ss.getSheetByName('OpTasks');
    const located = findById_(taskSheet, 'taskId', required_(taskId, 'taskId'));
    assertVersion_(located.record, expectedVersion);
    const assignmentSheet = ss.getSheetByName('OpTaskAssignments');
    const assignments = readTable_(assignmentSheet).map(function(assignment, index) { return { record: assignment, row: index + 2 }; });
    const assignment = assignments.filter(function(entry) {
      return clean_(entry.record.taskId) === clean_(taskId) && clean_(entry.record.assignmentRole || 'ACCOUNTABLE') === 'ACCOUNTABLE';
    })[0];
    if (!assignment) throw new Error('Assignment untuk tugasan ini tidak dijumpai.');
    const before = { task: located.record, assignment: assignment.record };
    const delegates = taskDelegatesFor_(ss, taskId);
    const outcome = mutator({ context: context, task: located.record, assignment: assignment.record, delegates: delegates });
    const taskUpdate = Object.assign({}, located.record, outcome.task, { updatedAt: now_(), updatedBy: context.identity.email, version: Number(located.record.version) + 1 });
    const assignmentUpdate = Object.assign({}, assignment.record, outcome.assignment, { updatedAt: now_(), version: Number(assignment.record.version || 1) + 1 });
    orgReplace_(ss, 'OpTasks', located.row, taskUpdate);
    orgReplace_(ss, 'OpTaskAssignments', assignment.row, assignmentUpdate);
    if (outcome.history) {
      orgAppend_(ss, 'OpTaskProgress', {
        historyId: newId_('HISTORY'), taskId: taskId, assignmentId: assignment.record.assignmentId,
        previousStatus: before.task.status, newStatus: taskUpdate.status,
        previousProgress: before.task.progress, newProgress: taskUpdate.progress,
        updateNote: outcome.history, updatedBy: context.identity.email, updatedAt: now_()
      });
    }
    (outcome.notifications || []).forEach(function(notification) {
      notifyUser_(ss, notification.userId, taskId, notification.eventType, notification.title, notification.message);
    });
    writeAudit_(ss, 'OperationalTask', taskId, outcome.action || 'UPDATED', before.task.version, taskUpdate.version, context.identity, {
      before: { status: before.task.status, progress: before.task.progress, dueDate: before.task.dueDate },
      after: { status: taskUpdate.status, progress: taskUpdate.progress, dueDate: taskUpdate.dueDate },
      reason: outcome.reason || ''
    });
    return response_({ task: jsonSafe_(taskView_(Object.assign({}, taskUpdate, {
      assignments: [assignmentUpdate],
      delegates: taskDelegatesFor_(ss, taskId).map(function(entry) { return entry.record; })
    }), { email: context.identity.email }, {})) });
  } finally {
    lock.releaseLock();
  }
}

/**
 * Issuer (or PPS Admin) edits an issued instruction: title, description,
 * priority, deadline and linked project. The recipient is notified and the
 * change is recorded in the progress history and the audit log.
 */
function updateOperationalTask(payload) {
  const context = orgIdentity_();
  const ss = context.ss;
  assertOrgReady_(ss);
  payload = payload || {};
  const taskId = required_(payload.taskId, 'taskId');
  const lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    const taskSheet = ss.getSheetByName('OpTasks');
    const located = findById_(taskSheet, 'taskId', taskId);
    assertVersion_(located.record, payload.version);
    const task = located.record;
    const isIssuer = clean_(task.issuerUserId).toLowerCase() === context.identity.email;
    if (!isIssuer && context.role !== 'PPS_ADMIN') throw new Error('Hanya pemberi arahan atau PPS Admin boleh menyunting arahan ini.');
    if (clean_(task.status) === 'COMPLETED') throw new Error('Tugasan telah selesai. Buka semula terlebih dahulu.');
    if (clean_(task.recordState) === 'CANCELLED') throw new Error('Tugasan telah dibatalkan.');

    const nextDueDate = payload.dueDate === undefined ? clean_(task.dueDate) : isoDate_(payload.dueDate, 'dueDate');
    const nextDueTime = payload.dueTime === undefined ? sheetTimeIso_(task.dueTime) : clean_(payload.dueTime);
    if (nextDueTime && !/^([01]\d|2[0-3]):[0-5]\d$/.test(nextDueTime)) throw new Error('Masa mesti dalam format HH:mm.');
    const nextPriority = payload.priority === undefined ? clean_(task.priority) : clean_(payload.priority).toUpperCase();
    if (nextPriority && ORG_PRIORITIES_.indexOf(nextPriority) === -1) throw new Error('Keutamaan tidak sah.');

    const updated = Object.assign({}, task, {
      title: payload.title === undefined ? task.title : required_(payload.title, 'title'),
      description: payload.description === undefined ? task.description : required_(payload.description, 'description'),
      priority: nextPriority || 'NORMAL',
      dueDate: nextDueDate,
      dueTime: nextDueTime,
      relatedProjectId: payload.relatedProjectId === undefined ? task.relatedProjectId : clean_(payload.relatedProjectId),
      updatedAt: now_(), updatedBy: context.identity.email, version: Number(task.version) + 1
    });

    orgReplace_(ss, 'OpTasks', located.row, updated);
    const changes = [];
    if (clean_(task.title) !== clean_(updated.title)) changes.push('tajuk');
    if (clean_(task.description) !== clean_(updated.description)) changes.push('arahan');
    if (clean_(task.dueDate) !== clean_(updated.dueDate) || sheetTimeIso_(task.dueTime) !== sheetTimeIso_(updated.dueTime)) changes.push('tarikh akhir');
    if (clean_(task.priority) !== clean_(updated.priority)) changes.push('keutamaan');
    if (clean_(task.relatedProjectId) !== clean_(updated.relatedProjectId)) changes.push('projek');
    const note = changes.length ? 'Arahan disunting (' + changes.join(', ') + ')' : 'Arahan disunting';
    orgAppend_(ss, 'OpTaskProgress', {
      historyId: newId_('HISTORY'), taskId: taskId, assignmentId: '',
      previousStatus: task.status, newStatus: updated.status,
      previousProgress: task.progress, newProgress: updated.progress,
      updateNote: note, updatedBy: context.identity.email, updatedAt: now_()
    });
    const assignments = readOrgTable_(ss, 'OpTaskAssignments').filter(function(a) { return clean_(a.taskId) === clean_(taskId); });
    const recipient = assignments[0];
    if (recipient) {
      notifyUser_(ss, recipient.recipientUserId, taskId, 'TASK_UPDATED', 'Arahan dikemas kini: ' + updated.title,
        context.person.displayName + ' menyunting ' + (changes.join(', ') || 'arahan') + ' bagi ' + updated.taskCode + '.');
    }
    writeAudit_(ss, 'OperationalTask', taskId, 'ISSUER_EDITED', task.version, updated.version, context.identity, {
      before: { title: task.title, dueDate: task.dueDate, dueTime: task.dueTime, priority: task.priority, relatedProjectId: task.relatedProjectId },
      after: { title: updated.title, dueDate: updated.dueDate, dueTime: updated.dueTime, priority: updated.priority, relatedProjectId: updated.relatedProjectId },
      changes: changes
    });
    return response_({ task: jsonSafe_(taskView_(Object.assign({}, updated, { assignments: assignments }), { email: context.identity.email }, {})) });
  } finally {
    lock.releaseLock();
  }
}

function acknowledgeOperationalTask(taskId, expectedVersion) {
  return mutateTaskAssignment_(taskId, expectedVersion, function(state) {
    if (clean_(state.assignment.recipientUserId).toLowerCase() !== state.context.identity.email) {
      throw new Error('Hanya pegawai bertanggungjawab boleh mengakui arahan ini.');
    }
    if (clean_(state.assignment.acknowledgedAt)) return { task: {}, assignment: {}, action: 'ACKNOWLEDGED' };
    return {
      task: {}, assignment: { acknowledgedAt: now_(), assignmentState: 'ACKNOWLEDGED' }, action: 'ACKNOWLEDGED',
      notifications: [{ userId: state.task.issuerUserId, eventType: 'TASK_ACKNOWLEDGED', title: 'Arahan diakui', message: state.context.person.displayName + ' telah mengakui arahan ' + state.task.taskCode + '.' }]
    };
  });
}

function updateOperationalTaskProgress(taskId, progress, note, expectedVersion) {
  return mutateTaskAssignment_(taskId, expectedVersion, function(state) {
    if (clean_(state.task.status) === 'COMPLETED') throw new Error('Tugasan telah selesai. Gunakan tindakan buka semula.');
    if (clean_(state.task.recordState) === 'CANCELLED') throw new Error('Tugasan telah dibatalkan.');
    const value = Number(progress);
    if (isNaN(value) || value < 0 || value > 100) throw new Error('Kemajuan mesti antara 0 dan 100.');
    const rounded = Math.round(value);
    if (rounded === 100) throw new Error('Gunakan tindakan "Selesai" untuk menutup tugasan pada 100%.');
    const status = rounded > 0 ? 'ONGOING' : (clean_(state.task.status) === 'ONGOING' ? 'ONGOING' : 'PLANNING');
    return {
      task: { progress: rounded, status: status }, assignment: { progress: rounded, status: status },
      history: clean_(note) || ('Kemajuan dikemas kini kepada ' + rounded + '%.'),
      action: 'PROGRESS_UPDATED',
      notifications: [{ userId: state.task.issuerUserId, eventType: 'TASK_PROGRESS', title: 'Kemajuan tugasan dikemas kini', message: state.context.person.displayName + ' mengemas kini ' + state.task.taskCode + ' kepada ' + rounded + '%.' }]
    };
  });
}

function delegateOperationalTask(payload) {
  const context = orgIdentity_();
  const ss = context.ss;
  assertOrgReady_(ss);
  payload = payload || {};
  const taskId = required_(payload.taskId, 'taskId');
  const expectedVersion = Number(payload.expectedVersion);
  const fallbackNote = clean_(payload.note).slice(0, 500);
  const fallbackChecklistItemId = clean_(payload.checklistItemId);
  let requested = [];
  if (Array.isArray(payload.delegates) && payload.delegates.length) {
    requested = payload.delegates;
  } else if (payload.toAppointmentId) {
    requested = [{ appointmentId: payload.toAppointmentId, note: payload.note, checklistItemId: payload.checklistItemId }];
  }
  if (!requested.length) throw new Error('Pilih sekurang-kurangnya seorang staf untuk didelegasikan.');
  const lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    const taskSheet = ss.getSheetByName('OpTasks');
    const located = findById_(taskSheet, 'taskId', taskId);
    assertVersion_(located.record, expectedVersion);
    const task = located.record;
    if (clean_(task.recordState) === 'CANCELLED') throw new Error('Tugasan telah dibatalkan.');
    if (clean_(task.status) === 'COMPLETED') throw new Error('Tugasan telah selesai dan tidak boleh didelegasikan.');
    const assignmentSheet = ss.getSheetByName('OpTaskAssignments');
    const assignments = readTable_(assignmentSheet).map(function(assignment, index) { return { record: assignment, row: index + 2 }; });
    const target = assignments.filter(function(entry) {
      return clean_(entry.record.taskId) === clean_(taskId) && clean_(entry.record.assignmentRole || 'ACCOUNTABLE') === 'ACCOUNTABLE';
    })[0];
    if (!target) throw new Error('Assignment untuk tugasan ini tidak dijumpai.');
    const assignment = target.record;
    const fromEmail = clean_(assignment.recipientUserId).toLowerCase();
    const isRecipient = fromEmail === context.identity.email;
    const isAdmin = context.role === 'PPS_ADMIN';
    if (!isRecipient && !isAdmin) throw new Error('Hanya penerima semasa atau PPS Admin boleh mendelegasikan tugasan ini.');
    const delegationInfo = taskDelegateInfo_(ss, fromEmail);
    const allowed = {};
    delegationInfo.options.forEach(function(item) { allowed[clean_(item.appointmentId)] = item; });
    const existing = taskDelegatesFor_(ss, taskId);
    const existingEmails = {};
    existing.forEach(function(entry) { existingEmails[clean_(entry.record.delegateUserId).toLowerCase()] = true; });
    const checklistEntries = checklistRows_(ss, taskId);
    const now = now_();
    const created = [];
    const skipped = [];
    requested.forEach(function(request) {
      const appointmentId = clean_(request && request.appointmentId);
      const option = allowed[appointmentId];
      if (!option) throw new Error('Staf yang dipilih tidak sah.');
      const email = clean_(option.email).toLowerCase();
      if (!email || email === fromEmail || existingEmails[email]) { skipped.push(option.name || email); return; }
      existingEmails[email] = true;
      const note = clean_(request.note === undefined ? fallbackNote : request.note).slice(0, 500);
      const checklistItemId = clean_(request.checklistItemId === undefined ? fallbackChecklistItemId : request.checklistItemId);
      let checklistEntry = null;
      if (checklistItemId) {
        checklistEntry = checklistEntries.filter(function(entry) { return clean_(entry.record.itemId) === checklistItemId; })[0];
        if (!checklistEntry) throw new Error('Item checklist yang dipetik tidak dijumpai.');
      }
      const record = {
        delegationId: newId_('DELEGATION'), taskId: taskId,
        delegateUserId: email, delegateAppointmentId: option.appointmentId,
        delegateDepartmentId: option.departmentId, delegateNameSnapshot: option.name,
        delegatePositionSnapshot: option.position, note: note,
        checklistItemId: checklistEntry ? clean_(checklistEntry.record.itemId) : '',
        checklistText: checklistEntry ? clean_(checklistEntry.record.text) : '',
        status: task.status, progress: task.progress, completedAt: '', completedBy: '',
        createdBy: context.identity.email, createdAt: now, updatedAt: now, isActive: true
      };
      taskDelegateAppend_(ss, record);
      created.push({ record: record, option: option });
    });
    if (!created.length) {
      throw new Error(skipped.length ? 'Staf dipilih sudah menjadi rakan delegasi atau tidak sah.' : 'Tiada staf sah untuk didelegasikan.');
    }
    const updatedTask = Object.assign({}, task, { updatedAt: now, updatedBy: context.identity.email, version: Number(task.version || 1) + 1 });
    orgReplace_(ss, 'OpTasks', located.row, updatedTask);
    const names = created.map(function(item) { return item.option.name; });
    const historyNote = 'Didelegasikan kepada ' + names.join(', ')
      + (created.length === 1 && clean_(created[0].record.note) ? ': ' + clean_(created[0].record.note) : '')
      + (created.length === 1 && clean_(created[0].record.checklistText) ? ' [Checklist: ' + clean_(created[0].record.checklistText) + ']' : '');
    orgAppend_(ss, 'OpTaskProgress', {
      historyId: newId_('HISTORY'), taskId: taskId, assignmentId: clean_(assignment.assignmentId),
      previousStatus: task.status, newStatus: task.status,
      previousProgress: task.progress, newProgress: task.progress,
      updateNote: historyNote, updatedBy: context.identity.email, updatedAt: now
    });
    created.forEach(function(item) {
      const record = item.record;
      let message = context.person.displayName + ' telah mendeligasikan ' + task.taskCode + ' kepada anda.';
      if (record.note) message += ' Nota: ' + record.note;
      if (record.checklistText) message += ' Petikan checklist: ' + record.checklistText;
      notifyUser_(ss, record.delegateUserId, taskId, 'TASK_DELEGATED', 'Tugasan didelegasikan kepada anda', message);
    });
    const issuerEmail = clean_(task.issuerUserId).toLowerCase();
    if (issuerEmail && issuerEmail !== context.identity.email && !created.some(function(item) { return item.record.delegateUserId === issuerEmail; })) {
      notifyUser_(ss, issuerEmail, taskId, 'TASK_DELEGATED', 'Tugasan didelegasikan',
        context.person.displayName + ' telah mendeligasikan ' + task.taskCode + ' kepada ' + names.join(', ') + '.');
    }
    if (fromEmail && fromEmail !== context.identity.email) {
      notifyUser_(ss, fromEmail, taskId, 'TASK_DELEGATED', 'Tugasan didelegasikan',
        context.person.displayName + ' telah mendeligasikan ' + task.taskCode + ' kepada ' + names.join(', ') + '.');
    }
    writeAudit_(ss, 'OperationalTask', taskId, 'DELEGATED', task.version, updatedTask.version, context.identity, {
      from: fromEmail, to: created.map(function(item) { return item.record.delegateUserId; }),
      note: fallbackNote, checklistItemId: fallbackChecklistItemId, count: created.length, skipped: skipped
    });
    const updatedView = taskView_(Object.assign({}, updatedTask, {
      assignments: [assignment],
      delegates: taskDelegatesFor_(ss, taskId).map(function(entry) { return entry.record; })
    }), { email: context.identity.email }, {});
    return response_({ added: created.length, skipped: skipped, task: jsonSafe_(updatedView) });
  } finally {
    lock.releaseLock();
  }
}

function removeTaskDelegate(payload) {
  const context = orgIdentity_();
  const ss = context.ss;
  assertOrgReady_(ss);
  payload = payload || {};
  const taskId = required_(payload.taskId, 'taskId');
  const delegationId = required_(payload.delegationId, 'delegationId');
  const lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    const taskSheet = ss.getSheetByName('OpTasks');
    const located = findById_(taskSheet, 'taskId', taskId);
    const task = located.record;
    if (clean_(task.recordState) === 'CANCELLED') throw new Error('Tugasan telah dibatalkan.');
    if (clean_(task.status) === 'COMPLETED') throw new Error('Tugasan telah selesai dan tidak boleh mengubah delegasi.');
    const assignmentSheet = ss.getSheetByName('OpTaskAssignments');
    const assignments = readTable_(assignmentSheet).map(function(assignment, index) { return { record: assignment, row: index + 2 }; });
    const assignment = assignments.filter(function(entry) {
      return clean_(entry.record.taskId) === clean_(taskId) && clean_(entry.record.assignmentRole || 'ACCOUNTABLE') === 'ACCOUNTABLE';
    })[0];
    if (!assignment) throw new Error('Assignment untuk tugasan ini tidak dijumpai.');
    const fromEmail = clean_(assignment.record.recipientUserId).toLowerCase();
    if (fromEmail !== context.identity.email && context.role !== 'PPS_ADMIN') {
      throw new Error('Hanya penerima semasa atau PPS Admin boleh membuang rakan delegasi.');
    }
    const target = taskDelegatesFor_(ss, taskId).filter(function(entry) {
      return clean_(entry.record.delegationId) === clean_(delegationId);
    })[0];
    if (!target) throw new Error('Rakan delegasi tidak dijumpai.');
    const now = now_();
    taskDelegateReplace_(ss, target.row, Object.assign({}, target.record, { isActive: false, updatedAt: now }));
    const updatedTask = Object.assign({}, task, { updatedAt: now, updatedBy: context.identity.email, version: Number(task.version || 1) + 1 });
    orgReplace_(ss, 'OpTasks', located.row, updatedTask);
    orgAppend_(ss, 'OpTaskProgress', {
      historyId: newId_('HISTORY'), taskId: taskId, assignmentId: clean_(assignment.record.assignmentId),
      previousStatus: task.status, newStatus: task.status,
      previousProgress: task.progress, newProgress: task.progress,
      updateNote: 'Delegasi kepada ' + clean_(target.record.delegateNameSnapshot) + ' dibatalkan.',
      updatedBy: context.identity.email, updatedAt: now
    });
    writeAudit_(ss, 'OperationalTask', taskId, 'DELEGATE_REMOVED', task.version, updatedTask.version, context.identity, {
      delegationId: delegationId, delegate: clean_(target.record.delegateUserId)
    });
    return response_({ removed: true });
  } finally {
    lock.releaseLock();
  }
}

function completeOperationalTask(taskId, note, expectedVersion) {
  return mutateTaskAssignment_(taskId, expectedVersion, function(state) {
    const isRecipient = clean_(state.assignment.recipientUserId).toLowerCase() === state.context.identity.email;
    const isDelegate = (state.delegates || []).some(function(entry) {
      return clean_(entry.record.delegateUserId).toLowerCase() === state.context.identity.email;
    });
    if (!isRecipient && !isDelegate && state.context.role !== 'PPS_ADMIN') {
      throw new Error('Hanya pegawai bertanggungjawab, rakan delegasi atau PPS Admin boleh menyelesaikan tugasan ini.');
    }
    if (clean_(state.task.recordState) === 'CANCELLED') throw new Error('Tugasan telah dibatalkan.');
    const now = now_();
    const delegateNames = (state.delegates || []).map(function(entry) { return clean_(entry.record.delegateNameSnapshot); }).filter(Boolean);
    completeTaskDelegates_(state.context.ss, taskId, state.context.identity.email, now);
    const shared = delegateNames.length ? ' KPI dikongsi bersama: ' + delegateNames.join(', ') + '.' : '';
    return {
      task: { status: 'COMPLETED', progress: 100, completedAt: now, completedBy: state.context.identity.email, recordState: 'PUBLISHED' },
      assignment: { status: 'COMPLETED', progress: 100, completedAt: now, assignmentState: 'COMPLETED' },
      history: clean_(note) || ('Tugasan diselesaikan.' + shared),
      action: 'COMPLETED',
      notifications: [{ userId: state.task.issuerUserId, eventType: 'TASK_COMPLETED', title: 'Tugasan selesai', message: state.context.person.displayName + ' telah menyelesaikan ' + state.task.taskCode + (delegateNames.length ? ' bersama ' + delegateNames.join(', ') : '') + '.' }]
    };
  });
}

function reopenOperationalTask(taskId, reason, expectedVersion) {
  return mutateTaskAssignment_(taskId, expectedVersion, function(state) {
    if (state.context.role !== 'PPS_ADMIN') throw new Error('Hanya PPS Admin boleh membuka semula tugasan.');
    if (clean_(state.task.status) !== 'COMPLETED') throw new Error('Hanya tugasan selesai boleh dibuka semula.');
    const text = required_(reason, 'reason');
    const now = now_();
    resetTaskDelegates_(state.context.ss, taskId, now);
    return {
      task: { status: 'ONGOING', progress: 99, completedAt: '', completedBy: '', reopenReason: text },
      assignment: { status: 'ONGOING', progress: 99, completedAt: '', assignmentState: 'REOPENED' },
      history: 'Dibuka semula: ' + text, action: 'REOPENED', reason: text,
      notifications: [{ userId: state.task.issuerUserId, eventType: 'TASK_REOPENED', title: 'Tugasan dibuka semula', message: state.task.taskCode + ' dibuka semula oleh ' + state.context.person.displayName + '.' }]
    };
  });
}

function cancelOperationalTask(taskId, reason, expectedVersion) {
  return mutateTaskAssignment_(taskId, expectedVersion, function(state) {
    if (clean_(state.task.issuerUserId).toLowerCase() !== state.context.identity.email && state.context.role !== 'PPS_ADMIN') {
      throw new Error('Hanya pemberi arahan atau PPS Admin boleh membatalkan tugasan.');
    }
    const text = required_(reason, 'reason');
    cancelTaskDelegates_(state.context.ss, taskId, now_());
    return {
      task: { recordState: 'CANCELLED', cancelReason: text },
      assignment: { assignmentState: 'CANCELLED' },
      history: 'Dibatalkan: ' + text, action: 'CANCELLED', reason: text,
      notifications: [{ userId: state.assignment.recipientUserId, eventType: 'TASK_CANCELLED', title: 'Tugasan dibatalkan', message: state.task.taskCode + ' dibatalkan oleh ' + state.context.person.displayName + '.' }]
    };
  });
}

function addOperationalTaskComment(taskId, message) {
  const context = orgIdentity_();
  const ss = context.ss;
  assertOrgReady_(ss);
  const tasks = loadOperationalTasks_(ss);
  const task = orgFind_(tasks, 'taskId', taskId);
  if (!task) throw new Error('Tugasan tidak dijumpai.');
  const view = taskView_(task, { email: context.identity.email }, {});
  const isManager = context.role === 'PPS_ADMIN' || (context.role === 'DEPARTMENT_LEAD' && clean_(task.ownerDepartmentId) === clean_(context.department));
  if (!view.isIssuer && !view.isRecipient && !view.isDelegate && !isManager) throw new Error('Anda bukan peserta tugasan ini.');
  const body = required_(message, 'message');
  if (body.length > 4000) throw new Error('Komen terlalu panjang (maksimum 4000 aksara).');
  const appointment = orgFind_(readOrgTable_(ss, 'Appointments').filter(isActiveRow_), 'userId', context.identity.email);
  const now = now_();
  const comment = {
    commentId: newId_('COMMENT'), taskId: taskId, authorUserId: context.identity.email,
    authorAppointmentId: appointment ? appointment.appointmentId : '',
    authorNameSnapshot: context.person.displayName || context.identity.email,
    authorPositionSnapshot: appointment ? (orgFind_(readOrgTable_(ss, 'Positions'), 'positionId', appointment.positionId) || {}).titleMY || '' : '',
    message: body, createdAt: now, editedAt: '', isDeleted: false
  };
  orgAppend_(ss, 'OpTaskComments', comment);
  const recipients = [];
  if (view.issuerUserId && view.issuerUserId !== context.identity.email) recipients.push(view.issuerUserId);
  if (view.assignment && view.assignment.recipientUserId && view.assignment.recipientUserId !== context.identity.email) recipients.push(view.assignment.recipientUserId);
  (view.delegates || []).forEach(function(delegate) {
    if (delegate.userId && delegate.userId !== context.identity.email && recipients.indexOf(delegate.userId) === -1) recipients.push(delegate.userId);
  });
  recipients.forEach(function(userId) {
    notifyUser_(ss, userId, taskId, 'TASK_COMMENT', 'Komen baharu', context.person.displayName + ' mengulas pada ' + task.taskCode + ': ' + body.slice(0, 120));
  });
  writeAudit_(ss, 'OperationalTask', taskId, 'COMMENTED', '', '', context.identity, { commentId: comment.commentId });
  return response_({ comment: comment });
}

/* ------------------------------------------------------------------ *
 * Chart node layout hints (side branches / custom offsets)
 * ------------------------------------------------------------------ */

const NODE_LAYOUT_HEADERS_ = ['nodeId', 'rowOffset', 'colShift', 'sideBranch', 'updatedAt'];

function ensureNodeLayoutSheet_(ss) {
  let sheet = ss.getSheetByName('OrgNodeLayout');
  if (!sheet) {
    sheet = ss.insertSheet('OrgNodeLayout');
    sheet.getRange(1, 1, 1, NODE_LAYOUT_HEADERS_.length).setValues([NODE_LAYOUT_HEADERS_]);
    sheet.setFrozenRows(1);
  }
  return sheet;
}

function readNodeLayouts_(ss) {
  const sheet = ss.getSheetByName('OrgNodeLayout');
  if (!sheet || sheet.getLastRow() < 2) return [];
  return readTable_(sheet).map(function(r) {
    return {
      nodeId: clean_(r.nodeId), rowOffset: Number(r.rowOffset) || 0, colShift: Number(r.colShift) || 0,
      sideBranch: String(r.sideBranch).toLowerCase() === 'true' || r.sideBranch === true
    };
  });
}

function setOrgNodeLayout(payload) {
  const context = orgIdentity_();
  if (context.role !== 'PPS_ADMIN') throw new Error('Hanya PPS Admin boleh menetapkan susun atur nod.');
  const ss = context.ss;
  assertOrgReady_(ss);
  payload = payload || {};
  const nodeId = required_(payload.nodeId, 'nodeId');
  const node = orgFind_(readOrgTable_(ss, 'OrgNodes'), 'nodeId', nodeId);
  if (!node) throw new Error('Nod tidak dijumpai.');
  const sheet = ensureNodeLayoutSheet_(ss);
  const rows = readTable_(sheet).map(function(record, index) { return { record: record, row: index + 2 }; });
  const existing = rows.filter(function(e) { return clean_(e.record.nodeId) === clean_(nodeId); })[0];
  const record = {
    nodeId: nodeId,
    rowOffset: payload.rowOffset === undefined ? 0 : Number(payload.rowOffset),
    colShift: payload.colShift === undefined ? 0 : Number(payload.colShift),
    sideBranch: payload.sideBranch === true || String(payload.sideBranch).toLowerCase() === 'true',
    updatedAt: now_()
  };
  const values = NODE_LAYOUT_HEADERS_.map(function(h) { return record[h]; });
  if (existing) sheet.getRange(existing.row, 1, 1, NODE_LAYOUT_HEADERS_.length).setValues([values]);
  else sheet.appendRow(values);
  writeAudit_(ss, 'OrgNode', nodeId, 'LAYOUT_UPDATED', '', '', context.identity, record);
  return response_({ layout: record });
}

function clearOrgNodeLayout(nodeId) {
  const context = orgIdentity_();
  if (context.role !== 'PPS_ADMIN') throw new Error('Hanya PPS Admin boleh menetapkan susun atur nod.');
  const ss = context.ss;
  const sheet = ss.getSheetByName('OrgNodeLayout');
  if (!sheet || sheet.getLastRow() < 2) return response_({ removed: false });
  const rows = readTable_(sheet).map(function(record, index) { return { record: record, row: index + 2 }; });
  const target = rows.filter(function(e) { return clean_(e.record.nodeId) === clean_(nodeId); })[0];
  if (!target) return response_({ removed: false });
  sheet.deleteRow(target.row);
  return response_({ removed: true });
}

/* ------------------------------------------------------------------ *
 * Task attachment links (Google Drive / OneDrive / any https URL)
 * ------------------------------------------------------------------ */

const TASK_LINKS_HEADERS_ = ['linkId', 'taskId', 'title', 'url', 'addedBy', 'addedAt'];

function ensureTaskLinksSheet_(ss) {
  let sheet = ss.getSheetByName('OpTaskLinks');
  if (!sheet) {
    sheet = ss.insertSheet('OpTaskLinks');
    sheet.getRange(1, 1, 1, TASK_LINKS_HEADERS_.length).setValues([TASK_LINKS_HEADERS_]);
    sheet.setFrozenRows(1);
  }
  return sheet;
}

function taskLinks_(ss, taskId) {
  const sheet = ss.getSheetByName('OpTaskLinks');
  if (!sheet || sheet.getLastRow() < 2) return [];
  return readTable_(sheet).map(function(record, index) { return { record: record, row: index + 2 }; })
    .filter(function(entry) { return clean_(entry.record.taskId) === clean_(taskId); })
    .map(function(entry) {
      return { linkId: entry.record.linkId, title: entry.record.title, url: entry.record.url, addedBy: entry.record.addedBy, addedAt: entry.record.addedAt };
    });
}

function cleanLinkUrl_(value) {
  const url = clean_(value);
  if (!url) throw new Error('URL diperlukan.');
  if (!/^https?:\/\/[^\s]+$/i.test(url)) throw new Error('URL mesti bermula dengan http:// atau https://');
  if (url.length > 2000) throw new Error('URL terlalu panjang.');
  return url;
}

function addTaskLink(payload) {
  payload = payload || {};
  const context = orgIdentity_();
  const ss = context.ss;
  assertOrgReady_(ss);
  const taskId = required_(payload.taskId, 'taskId');
  const task = orgFind_(loadOperationalTasks_(ss), 'taskId', taskId);
  if (!task) throw new Error('Tugasan tidak dijumpai.');
  const view = taskView_(task, { email: context.identity.email }, {});
  assertTaskParticipant_(view, context);
  if (clean_(task.recordState) === 'CANCELLED') throw new Error('Tugasan dibatalkan; pautan tidak diterima.');
  const url = cleanLinkUrl_(payload.url);
  const title = clean_(payload.title).slice(0, 200) || url.replace(/^https?:\/\//, '').split('/')[0];
  const sheet = ensureTaskLinksSheet_(ss);
  const record = { linkId: newId_('LINK'), taskId: taskId, title: title, url: url, addedBy: context.identity.email, addedAt: now_() };
  sheet.appendRow(TASK_LINKS_HEADERS_.map(function(h) { return record[h]; }));
  writeAudit_(ss, 'OperationalTask', taskId, 'LINK_ADDED', '', '', context.identity, { linkId: record.linkId, url: url });
  return response_({ link: record });
}

function deleteTaskLink(payload) {
  payload = payload || {};
  const context = orgIdentity_();
  const ss = context.ss;
  assertOrgReady_(ss);
  const taskId = required_(payload.taskId, 'taskId');
  const linkId = required_(payload.linkId, 'linkId');
  const task = orgFind_(loadOperationalTasks_(ss), 'taskId', taskId);
  if (!task) throw new Error('Tugasan tidak dijumpai.');
  const view = taskView_(task, { email: context.identity.email }, {});
  const isManager = context.role === 'PPS_ADMIN';
  const sheet = ss.getSheetByName('OpTaskLinks');
  if (!sheet) throw new Error('Pautan tidak dijumpai.');
  const rows = readTable_(sheet).map(function(record, index) { return { record: record, row: index + 2 }; });
  const target = rows.filter(function(e) { return clean_(e.record.linkId) === clean_(linkId) && clean_(e.record.taskId) === clean_(taskId); })[0];
  if (!target) throw new Error('Pautan tidak dijumpai.');
  const canDelete = view.isIssuer || isManager || clean_(target.record.addedBy).toLowerCase() === context.identity.email;
  if (!canDelete) throw new Error('Hanya penambah pautan, pemberi arahan atau PPS Admin boleh memadam pautan ini.');
  sheet.deleteRow(target.row);
  writeAudit_(ss, 'OperationalTask', taskId, 'LINK_REMOVED', '', '', context.identity, { linkId: linkId });
  return response_({ removed: true });
}

function getTaskLinks(taskId) {
  const context = orgIdentity_();
  const ss = context.ss;
  assertOrgReady_(ss);
  const task = orgFind_(loadOperationalTasks_(ss), 'taskId', required_(taskId, 'taskId'));
  if (!task) throw new Error('Tugasan tidak dijumpai.');
  const view = taskView_(task, { email: context.identity.email }, {});
  assertTaskParticipant_(view, context);
  return response_({ links: jsonSafe_(taskLinks_(ss, taskId)) });
}

/* ------------------------------------------------------------------ *
 * Task progress checklist (both issuer and recipient may edit)
 * ------------------------------------------------------------------ */

const CHECKLIST_HEADERS_ = ['itemId', 'taskId', 'text', 'done', 'doneBy', 'doneAt', 'createdBy', 'createdAt', 'updatedAt', 'displayOrder', 'percent'];

function ensureChecklistSheet_(ss) {
  let sheet = ss.getSheetByName('OpTaskChecklists');
  if (!sheet) {
    sheet = ss.insertSheet('OpTaskChecklists');
    sheet.getRange(1, 1, 1, CHECKLIST_HEADERS_.length).setValues([CHECKLIST_HEADERS_]);
    sheet.setFrozenRows(1);
    return sheet;
  }
  const legacyHeaders = CHECKLIST_HEADERS_.slice(0, CHECKLIST_HEADERS_.length - 1);
  const first = sheet.getRange(1, 1, 1, legacyHeaders.length).getValues()[0].map(function(value) { return clean_(value); });
  if (legacyHeaders.some(function(header, index) { return first[index] !== header; })) {
    throw new Error('Sheet "OpTaskChecklists" mempunyai header tidak dijangka.');
  }
  if (sheet.getLastColumn() < CHECKLIST_HEADERS_.length) {
    sheet.getRange(1, CHECKLIST_HEADERS_.length).setValue('percent');
  } else if (clean_(sheet.getRange(1, CHECKLIST_HEADERS_.length).getValue()) !== 'percent') {
    throw new Error('Sheet "OpTaskChecklists" mempunyai header tidak dijangka.');
  }
  return sheet;
}

function checklistRows_(ss, taskId) {
  const sheet = ss.getSheetByName('OpTaskChecklists');
  if (!sheet || sheet.getLastRow() < 2) return [];
  return readTable_(sheet).map(function(record, index) { return { record: record, row: index + 2 }; })
    .filter(function(entry) { return clean_(entry.record.taskId) === clean_(taskId); })
    .sort(function(a, b) { return (Number(a.record.displayOrder) || 0) - (Number(b.record.displayOrder) || 0); });
}

function checklistReplace_(ss, row, record) {
  ss.getSheetByName('OpTaskChecklists').getRange(row, 1, 1, CHECKLIST_HEADERS_.length)
    .setValues([CHECKLIST_HEADERS_.map(function(h) { return record[h] === undefined ? '' : record[h]; })]);
}

function peopleNameMap_(ss) {
  const map = {};
  readOrgTable_(ss, 'People').forEach(function(person) {
    const email = clean_(person.email).toLowerCase();
    if (email) map[email] = person.displayName || person.email;
  });
  return map;
}

function checklistPercentValue_(value) {
  if (value === undefined || value === null || clean_(value) === '') return 0;
  const number = Number(value);
  if (!isFinite(number) || number <= 0) return 0;
  return Math.min(100, Math.round(number));
}

function checklistPercentInput_(value) {
  if (value === undefined || value === null || clean_(value) === '') return 0;
  const number = Number(value);
  if (isNaN(number) || number < 0 || number > 100) throw new Error('Peratus item mesti antara 0 dan 100.');
  return Math.round(number);
}

function checklistView_(entry, names) {
  const doneBy = clean_(entry.record.doneBy).toLowerCase();
  return {
    itemId: entry.record.itemId, text: entry.record.text,
    done: String(entry.record.done).toLowerCase() === 'true' || entry.record.done === true,
    doneBy: doneBy, doneByName: doneBy ? ((names && names[doneBy]) || doneBy) : '',
    doneAt: entry.record.doneAt || '',
    createdBy: entry.record.createdBy || '', createdAt: entry.record.createdAt || '',
    percent: checklistPercentValue_(entry.record.percent)
  };
}

function checklistAutoProgress_(entries) {
  const weighted = entries.some(function(entry) { return checklistPercentValue_(entry.record.percent) > 0; });
  if (!weighted) return null;
  let total = 0;
  entries.forEach(function(entry) {
    const done = String(entry.record.done).toLowerCase() === 'true' || entry.record.done === true;
    if (done) total += checklistPercentValue_(entry.record.percent);
  });
  return Math.min(100, Math.round(total));
}

/** Keeps OpTasks / OpTaskAssignments progress in sync with weighted checklist items. */
function syncChecklistProgress_(ss, taskId, context) {
  const entries = checklistRows_(ss, taskId);
  const progress = checklistAutoProgress_(entries);
  if (progress === null) return null;
  const taskSheet = ss.getSheetByName('OpTasks');
  const located = findById_(taskSheet, 'taskId', taskId);
  const task = located.record;
  if (clean_(task.recordState) === 'CANCELLED' || clean_(task.status) === 'COMPLETED') return null;
  const previous = Number(task.progress || 0);
  if (previous === progress) return { progress: progress, changed: false };
  const status = progress > 0 ? 'ONGOING' : (clean_(task.status) === 'ONGOING' ? 'ONGOING' : 'PLANNING');
  const now = now_();
  const updatedTask = Object.assign({}, task, {
    progress: progress, status: status, updatedAt: now,
    updatedBy: context.identity.email, version: Number(task.version || 1) + 1
  });
  orgReplace_(ss, 'OpTasks', located.row, updatedTask);
  let assignmentId = '';
  const assignmentSheet = ss.getSheetByName('OpTaskAssignments');
  if (assignmentSheet) {
    const rows = readTable_(assignmentSheet).map(function(record, index) { return { record: record, row: index + 2 }; });
    const assignment = rows.filter(function(entry) {
      return clean_(entry.record.taskId) === clean_(taskId) && clean_(entry.record.assignmentRole || 'ACCOUNTABLE') === 'ACCOUNTABLE';
    })[0];
    if (assignment) {
      assignmentId = clean_(assignment.record.assignmentId);
      const updatedAssignment = Object.assign({}, assignment.record, {
        progress: progress, status: status, updatedAt: now, version: Number(assignment.record.version || 1) + 1
      });
      orgReplace_(ss, 'OpTaskAssignments', assignment.row, updatedAssignment);
    }
  }
  orgAppend_(ss, 'OpTaskProgress', {
    historyId: newId_('HISTORY'), taskId: taskId, assignmentId: assignmentId,
    previousStatus: task.status, newStatus: status,
    previousProgress: previous, newProgress: progress,
    updateNote: 'Kemajuan dikemas kini automatik daripada senarai semak: ' + progress + '%.',
    updatedBy: context.identity.email, updatedAt: now
  });
  writeAudit_(ss, 'OperationalTask', taskId, 'CHECKLIST_PROGRESS', task.version, updatedTask.version, context.identity, {
    previousProgress: previous, progress: progress
  });
  return { progress: progress, status: status, changed: true };
}

function assertChecklistEditor_(task, context) {
  // Any active member may add items and tick them (so colleagues can show
  // who completed a step). Deletion is checked separately.
}

function assertChecklistDeleter_(task, item, context) {
  const view = taskView_(task, { email: context.identity.email }, {});
  const isManager = context.role === 'PPS_ADMIN';
  const isCreator = clean_(item.createdBy).toLowerCase() === context.identity.email;
  if (!view.isIssuer && !view.isRecipient && !isManager && !isCreator) {
    throw new Error('Hanya pencipta item, pemberi arahan, penerima atau PPS Admin boleh memadam item ini.');
  }
}

function getTaskChecklist(taskId) {
  const context = orgIdentity_();
  const ss = context.ss;
  assertOrgReady_(ss);
  const task = orgFind_(loadOperationalTasks_(ss), 'taskId', required_(taskId, 'taskId'));
  if (!task) throw new Error('Tugasan tidak dijumpai.');
  assertChecklistEditor_(task, context);
  const names = peopleNameMap_(ss);
  return response_({ checklist: jsonSafe_(checklistRows_(ss, taskId).map(function(entry) { return checklistView_(entry, names); })) });
}

function addChecklistItem(payload) {
  payload = payload || {};
  const context = orgIdentity_();
  const ss = context.ss;
  assertOrgReady_(ss);
  const taskId = required_(payload.taskId, 'taskId');
  const task = orgFind_(loadOperationalTasks_(ss), 'taskId', taskId);
  if (!task) throw new Error('Tugasan tidak dijumpai.');
  assertChecklistEditor_(task, context);
  const text = required_(payload.text, 'text');
  if (text.length > 300) throw new Error('Item terlalu panjang (maksimum 300 aksara).');
  const percent = checklistPercentInput_(payload.percent);
  const sheet = ensureChecklistSheet_(ss);
  const existing = checklistRows_(ss, taskId);
  const record = {
    itemId: newId_('CHK'), taskId: taskId, text: text, done: false, doneBy: '', doneAt: '',
    createdBy: context.identity.email, createdAt: now_(), updatedAt: now_(), displayOrder: existing.length + 1,
    percent: percent
  };
  sheet.appendRow(CHECKLIST_HEADERS_.map(function(h) { return record[h] === undefined ? '' : record[h]; }));
  writeAudit_(ss, 'OperationalTask', taskId, 'CHECKLIST_ADDED', '', '', context.identity, { itemId: record.itemId, text: text, percent: percent });
  return response_({ item: checklistView_({ record: record }, peopleNameMap_(ss)) });
}

function setChecklistItem(payload) {
  payload = payload || {};
  const context = orgIdentity_();
  const ss = context.ss;
  assertOrgReady_(ss);
  const taskId = required_(payload.taskId, 'taskId');
  const task = orgFind_(loadOperationalTasks_(ss), 'taskId', taskId);
  if (!task) throw new Error('Tugasan tidak dijumpai.');
  assertChecklistEditor_(task, context);
  ensureChecklistSheet_(ss);
  const itemId = required_(payload.itemId, 'itemId');
  const entries = checklistRows_(ss, taskId);
  const target = entries.filter(function(e) { return clean_(e.record.itemId) === clean_(itemId); })[0];
  if (!target) throw new Error('Item checklist tidak dijumpai.');
  const updated = Object.assign({}, target.record);
  if (payload.text !== undefined) updated.text = required_(payload.text, 'text');
  if (payload.done !== undefined) {
    const done = boolean_(payload.done, 'done');
    updated.done = done;
    updated.doneBy = done ? context.identity.email : '';
    updated.doneAt = done ? now_() : '';
  }
  if (payload.percent !== undefined) updated.percent = checklistPercentInput_(payload.percent);
  updated.updatedAt = now_();
  checklistReplace_(ss, target.row, updated);
  writeAudit_(ss, 'OperationalTask', taskId, 'CHECKLIST_UPDATED', '', '', context.identity, {
    itemId: itemId, done: updated.done, percent: checklistPercentValue_(updated.percent)
  });
  let progressUpdate = null;
  if (payload.done !== undefined || payload.percent !== undefined) {
    progressUpdate = syncChecklistProgress_(ss, taskId, context);
  }
  return response_({ item: checklistView_({ record: updated }, peopleNameMap_(ss)), progress: progressUpdate ? progressUpdate.progress : null });
}

function deleteChecklistItem(payload) {
  payload = payload || {};
  const context = orgIdentity_();
  const ss = context.ss;
  assertOrgReady_(ss);
  const taskId = required_(payload.taskId, 'taskId');
  const task = orgFind_(loadOperationalTasks_(ss), 'taskId', taskId);
  if (!task) throw new Error('Tugasan tidak dijumpai.');
  assertChecklistEditor_(task, context);
  const itemId = required_(payload.itemId, 'itemId');
  const entries = checklistRows_(ss, taskId);
  const target = entries.filter(function(e) { return clean_(e.record.itemId) === clean_(itemId); })[0];
  if (!target) throw new Error('Item checklist tidak dijumpai.');
  assertChecklistDeleter_(task, target.record, context);
  ensureChecklistSheet_(ss);
  ss.getSheetByName('OpTaskChecklists').deleteRow(target.row);
  writeAudit_(ss, 'OperationalTask', taskId, 'CHECKLIST_REMOVED', '', '', context.identity, { itemId: itemId });
  const progressUpdate = syncChecklistProgress_(ss, taskId, context);
  return response_({ removed: true, progress: progressUpdate ? progressUpdate.progress : null });
}

/* ------------------------------------------------------------------ *
 * Task attachments (Google Drive)
 *
 * Files live under DRIVE_ATTACHMENT_ROOT_ID_, one sub-folder per task code.
 * The issuer, the accountable recipient and PPS_ATTACHMENT_READER_ are added
 * as viewers, so access follows the task rather than the file owner.
 * ------------------------------------------------------------------ */

const DRIVE_ATTACHMENT_ROOT_ID_ = '15y5LClTLFR13b9SH58tdO3mp7t7IvT0k';
const PPS_ATTACHMENT_READER_ = 'pps@unisza.edu.my';
const ATTACHMENT_MAX_BYTES_ = 6 * 1024 * 1024;

function assertTaskParticipant_(view, context) {
  const isManager = context.role === 'PPS_ADMIN';
  if (!view.isIssuer && !view.isRecipient && !view.isDelegate && !isManager) {
    throw new Error('Anda bukan peserta tugasan ini.');
  }
}

function taskAttachmentFolder_(taskCode, create) {
  const root = DriveApp.getFolderById(DRIVE_ATTACHMENT_ROOT_ID_);
  const existing = root.getFoldersByName(taskCode);
  if (existing.hasNext()) return existing.next();
  if (!create) return null;
  return root.createFolder(taskCode);
}

function shareWithTaskAudience_(file, view) {
  const readers = [view.issuerUserId, view.assignment ? view.assignment.recipientUserId : '', PPS_ATTACHMENT_READER_];
  const seen = {};
  readers.forEach(function(reader) {
    const email = clean_(reader).toLowerCase();
    if (!email || seen[email]) return;
    seen[email] = true;
    try {
      file.addViewer(email);
    } catch (error) {
      // Google may refuse external or unknown accounts; the upload still succeeds.
    }
  });
}

/* ------------------------------------------------------------------ *
 * Tactical project options (legacy sheet) and project creation
 * ------------------------------------------------------------------ */

/**
 * Removes a tactical project row that was created by mistake: only when it has
 * 0% progress, no actual finish date and no linked operational tasks.
 */
function deleteLegacyProject(sourceId) {
  const context = orgIdentity_();
  if (context.role !== 'PPS_ADMIN') throw new Error('Hanya PPS Admin boleh memadam projek taktikal.');
  const ss = context.ss;
  const sheet = ss.getSheetByName('Status Projek PPS');
  if (!sheet) throw new Error('Sheet "Status Projek PPS" tidak dijumpai.');
  const lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    const records = readLegacyProjects_(ss);
    const record = orgFind_(records, 'sourceId', required_(sourceId, 'sourceId'));
    if (!record) throw new Error('Projek tidak dijumpai.');
    const progress = Number(String(record.progress).replace('%', '')) || 0;
    if (progress > 0 || clean_(record.actualDate)) throw new Error('Hanya projek 0% yang belum bermula boleh dipadam.');
    const linked = readOrgTable_(ss, 'OpTasks').some(function(task) { return clean_(task.relatedProjectId) === clean_(sourceId); });
    if (linked) throw new Error('Projek ini mempunyai tugasan berkaitan. Tanggalkan pautan terlebih dahulu.');
    const values = sheet.getDataRange().getValues();
    const rowNumbers = [];
    for (let index = 1; index < values.length; index += 1) {
      if (values[index].some(function(value) { return value !== ''; })) rowNumbers.push(index + 1);
    }
    const position = records.map(function(item) { return item.sourceId; }).indexOf(sourceId);
    const rowNumber = rowNumbers[position];
    if (!rowNumber) throw new Error('Baris projek tidak dapat ditentukan.');
    sheet.deleteRow(rowNumber);
    writeAudit_(ss, 'LegacyProject', sourceId, 'DELETED', '', '', context.identity, { title: record.title, department: record.department });
    return response_({ removed: true });
  } finally {
    lock.releaseLock();
  }
}

/** Tasks linked to one tactical project (respects the caller's visibility). */
function getProjectTasks(projectId) {
  const context = orgIdentity_();
  const ss = context.ss;
  assertOrgReady_(ss);
  const id = required_(projectId, 'projectId');
  const tasks = visibleTasksFor_(loadOperationalTasks_(ss), context)
    .filter(function(task) { return clean_(task.relatedProjectId) === clean_(id); });
  const views = tasks.map(function(task) { return taskView_(task, { email: context.identity.email }, {}); });
  return response_({ tasks: jsonSafe_(views) });
}

function getProjectOptions() {
  const context = orgIdentity_();
  const ss = context.ss;
  const rows = readLegacyProjects_(ss).map(function(project) {
    return {
      id: project.sourceId,
      title: project.title,
      department: project.department,
      progress: Number(String(project.progress).replace('%', '')) || 0,
      baselineDate: sheetDateIso_(project.baselineDate),
      priority: project.priority || ''
    };
  });
  const open = rows.filter(function(project) { return project.progress < 100 && project.title; });
  open.sort(function(a, b) { return String(a.title).localeCompare(String(b.title)); });
  return response_({ projects: jsonSafe_(open) });
}

/**
 * Appends a new tactical project to the legacy planning sheet so it appears in
 * the main dashboard list (it is the same source the dashboard reads).
 */
function createLegacyProject(payload) {
  const context = orgIdentity_();
  payload = payload || {};
  const ss = context.ss;
  const sheet = ss.getSheetByName('Status Projek PPS');
  if (!sheet) throw new Error('Sheet "Status Projek PPS" tidak dijumpai.');
  const title = required_(payload.title, 'title');
  const department = required_(payload.department, 'department');
  const allowed = ['Pentadbiran', 'Akademik', 'Hal Ehwal Siswazah'];
  if (allowed.indexOf(department) === -1) throw new Error('Jabatan tidak sah.');
  if (context.role !== 'PPS_ADMIN' && !(context.role === 'DEPARTMENT_LEAD' && clean_(context.department) === department)) {
    throw new Error('Hanya PPS Admin atau Ketua Jabatan jabatan tersebut boleh mencipta projek.');
  }
  const lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    const headerRow = sheet.getRange(1, 1, 1, sheet.getLastColumn()).getValues()[0];
    const columns = legacyColumnMap_(headerRow);
    const values = [];
    for (let index = 0; index < sheet.getLastColumn(); index += 1) values.push('');
    const set = function(key, value) { if (columns[key]) values[columns[key] - 1] = value; };
    const now = new Date();
    set('timestamp', now);
    set('startDate', payload.startDate ? legacyDateValue_(payload.startDate, 'Tarikh mula') : now);
    set('progress', 0);
    set('baselineDate', payload.baselineDate ? legacyDateValue_(payload.baselineDate, 'Tarikh asal') : '');
    set('priority', clean_(payload.priority) || 'Sederhana');
    set('notes', clean_(payload.note));
    // Title and department keep their original columns via the sheet's own headers.
    const titleIndex = headerRow.map(function(cell) { return normalizeLegacyHeader_(cell); })
      .map(function(header, index) { return (header === 'projek' || header === 'tajukprojek' || header === 'namaproyek') ? index : -1; })
      .filter(function(index) { return index !== -1; })[0];
    const departmentIndex = headerRow.map(function(cell) { return normalizeLegacyHeader_(cell); })
      .map(function(header, index) { return (header === 'jabatan' || header === 'department' || header === 'unit') ? index : -1; })
      .filter(function(index) { return index !== -1; })[0];
    if (titleIndex !== undefined) values[titleIndex] = title;
    if (departmentIndex !== undefined) values[departmentIndex] = department;

    sheet.appendRow(values);
    const row = sheet.getLastRow();
    const sourceId = 'STATUS-PROJEK-PPS-' + row;
    writeAudit_(ss, 'LegacyProject', sourceId, 'CREATED', '', 1, context.identity, {
      title: title, department: department, baselineDate: clean_(payload.baselineDate), priority: clean_(payload.priority)
    });
    const created = readLegacyProjects_(ss).filter(function(project) { return project.sourceId === sourceId; })[0] || null;
    return response_({ project: jsonSafe_({
      id: sourceId, title: title, department: department, progress: 0,
      baselineDate: sheetDateIso_(payload.baselineDate), priority: clean_(payload.priority) || 'Sederhana'
    }), raw: created ? true : false });
  } finally {
    lock.releaseLock();
  }
}

/* ------------------------------------------------------------------ *
 * Appointment history and bulk task import
 * ------------------------------------------------------------------ */

function getPositionHistory(payload) {
  const context = orgIdentity_();
  assertOrgAdmin_(context);
  const ss = context.ss;
  assertOrgReady_(ss);
  payload = payload || {};
  const positionId = required_(payload.positionId, 'positionId');
  const departmentId = required_(payload.departmentId, 'departmentId');
  const people = readOrgTable_(ss, 'People');
  const byEmail = {};
  people.forEach(function(person) { byEmail[clean_(person.email).toLowerCase()] = person; });
  const history = readOrgTable_(ss, 'Appointments')
    .filter(function(appointment) {
      return clean_(appointment.positionId) === clean_(positionId) && clean_(appointment.departmentId) === clean_(departmentId);
    })
    .map(function(appointment) {
      const person = byEmail[clean_(appointment.userId).toLowerCase()];
      return {
        appointmentId: appointment.appointmentId,
        email: clean_(appointment.userId).toLowerCase(),
        displayName: person ? (person.displayName || person.email) : clean_(appointment.userId),
        appointmentType: appointment.appointmentType || 'PERMANENT',
        effectiveFrom: sheetDateIso_(appointment.effectiveFrom),
        effectiveTo: sheetDateIso_(appointment.effectiveTo),
        isActive: isActiveRow_(appointment),
        createdAt: appointment.createdAt
      };
    })
    .sort(function(a, b) { return new Date(b.createdAt || 0) - new Date(a.createdAt || 0); });
  return response_({ history: jsonSafe_(history) });
}

function parseCsvLine_(line) {
  const cells = [];
  let value = '';
  let quoted = false;
  for (let index = 0; index < line.length; index += 1) {
    const char = line.charAt(index);
    if (quoted) {
      if (char === '"' && line.charAt(index + 1) === '"') { value += '"'; index += 1; }
      else if (char === '"') quoted = false;
      else value += char;
    } else if (char === '"') quoted = true;
    else if (char === ',') { cells.push(value); value = ''; }
    else value += char;
  }
  cells.push(value);
  return cells.map(function(cell) { return cell.trim(); });
}

function parseCsv_(text) {
  const rows = String(text || '').replace(/\r\n/g, '\n').replace(/\r/g, '\n').split('\n').filter(function(line) { return line.trim() !== ''; });
  if (!rows.length) return [];
  const headers = parseCsvLine_(rows[0]).map(function(header) { return normalizeLegacyHeader_(header); });
  return rows.slice(1).map(function(line) {
    const cells = parseCsvLine_(line);
    const record = {};
    headers.forEach(function(header, index) { record[header] = cells[index] === undefined ? '' : cells[index]; });
    return record;
  });
}

/**
 * Bulk import of operational tasks from CSV.
 * Columns (order free): title, description, recipientEmail, departmentCode,
 * positionCode, priority, dueDate, dueTime, relatedProjectId.
 * dryRun validates without writing.
 */
function importOperationalTasks(payload) {
  const context = orgIdentity_();
  if (context.role !== 'PPS_ADMIN' && context.role !== 'DEPARTMENT_LEAD') {
    throw new Error('Hanya PPS Admin atau Ketua Jabatan boleh mengimport tugasan.');
  }
  const ss = context.ss;
  assertOrgReady_(ss);
  payload = payload || {};
  const rows = parseCsv_(payload.csv);
  if (!rows.length) throw new Error('Fail CSV kosong atau tiada baris data.');
  const dryRun = payload.dryRun === true;
  const appointments = readOrgTable_(ss, 'Appointments').filter(isActiveRow_);
  const positions = readOrgTable_(ss, 'Positions');
  const departments = readOrgTable_(ss, 'Departments');
  const people = readOrgTable_(ss, 'People');
  const peopleByEmail = {};
  people.forEach(function(person) { peopleByEmail[clean_(person.email).toLowerCase()] = person; });
  const myAppointment = appointments.filter(function(appointment) {
    return clean_(appointment.appointmentId) === clean_(payload.issuerAppointmentId);
  })[0];
  if (!myAppointment) throw new Error('Pilih jawatan anda sebagai pemberi arahan.');
  if (clean_(myAppointment.userId).toLowerCase() !== context.identity.email && context.role !== 'PPS_ADMIN') {
    throw new Error('Anda hanya boleh mengimport di bawah appointment anda sendiri.');
  }
  const issuerPosition = positions.filter(function(position) { return clean_(position.positionId) === clean_(myAppointment.positionId); })[0];
  const issuerDepartment = departments.filter(function(department) { return clean_(department.departmentId) === clean_(myAppointment.departmentId); })[0];

  const results = { created: 0, skipped: 0, errors: [], preview: [] };
  const folderTasks = [];
  const lock = dryRun ? null : LockService.getScriptLock();
  if (lock) lock.waitLock(30000);
  try {
    rows.forEach(function(row, index) {
      const lineNumber = index + 2;
      try {
        const title = clean_(row.title);
        const description = clean_(row.description) || title;
        const email = clean_(row.recipientemail).toLowerCase();
        const departmentCode = clean_(row.departmentcode).toUpperCase();
        const positionCode = clean_(row.positioncode).toUpperCase();
        const dueDate = clean_(row.duedate);
        const dueTime = clean_(row.duetime);
        if (!title) throw new Error('title kosong');
        if (!email) throw new Error('recipientEmail kosong');
        if (!dueDate) throw new Error('dueDate kosong');
        isoDate_(dueDate, 'dueDate');
        if (dueTime && !/^([01]\d|2[0-3]):[0-5]\d$/.test(dueTime)) throw new Error('dueTime mesti HH:mm');

        const candidateAppointments = appointments.filter(function(appointment) {
          if (clean_(appointment.userId).toLowerCase() !== email) return false;
          if (departmentCode) {
            const department = departments.filter(function(item) { return clean_(item.departmentId) === clean_(appointment.departmentId); })[0];
            if (!department || clean_(department.departmentCode).toUpperCase() !== departmentCode) return false;
          }
          if (positionCode) {
            const position = positions.filter(function(item) { return clean_(item.positionId) === clean_(appointment.positionId); })[0];
            if (!position || clean_(position.positionCode).toUpperCase() !== positionCode) return false;
          }
          return true;
        });
        if (!candidateAppointments.length) throw new Error('tiada lantikan aktif untuk ' + email);
        if (candidateAppointments.length > 1) throw new Error('lebih satu lantikan untuk ' + email + ' — nyatakan departmentCode');
        const recipientAppointment = candidateAppointments[0];
        const recipientPosition = positions.filter(function(position) { return clean_(position.positionId) === clean_(recipientAppointment.positionId); })[0];
        const recipientPerson = peopleByEmail[email];
        const priority = clean_(row.priority).toUpperCase() || 'NORMAL';
        if (ORG_PRIORITIES_.indexOf(priority) === -1) throw new Error('priority tidak sah');
        const requestKey = 'CSV:' + normalizeLegacyHeader_(title) + ':' + email + ':' + dueDate;
        const existing = orgFind_(readOrgTable_(ss, 'OpTasks'), 'requestKey', requestKey);
        if (existing) { results.skipped += 1; results.preview.push({ line: lineNumber, title: title, status: 'skip', message: 'sudah wujud' }); return; }

        if (dryRun) {
          results.preview.push({ line: lineNumber, title: title, status: 'ok', message: email + ' · ' + dueDate });
          return;
        }
        const now = now_();
        const taskId = newId_('OPTASK');
        const task = {
          taskId: taskId, taskCode: 'T-' + Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyMMdd') + '-' + String(readOrgTable_(ss, 'OpTasks').length + 1).padStart(3, '0'),
          title: title, description: description,
          issuerUserId: context.identity.email, issuerAppointmentId: myAppointment.appointmentId,
          issuerDepartmentId: myAppointment.departmentId,
          issuerNameSnapshot: context.person.displayName || context.identity.email,
          issuerPositionSnapshot: issuerPosition ? issuerPosition.titleMY : '',
          ownerDepartmentId: recipientAppointment.departmentId,
          relatedProjectId: clean_(row.relatedprojectid), parentTaskId: '',
          priority: priority, issuedAt: now, dueDate: dueDate, dueTime: dueTime,
          status: 'PLANNING', progress: 0, recordState: 'PUBLISHED',
          completedAt: '', completedBy: '', createdAt: now, updatedAt: now, updatedBy: context.identity.email,
          version: 1, requestKey: requestKey, cancelReason: '', reopenReason: ''
        };
        orgAppend_(ss, 'OpTasks', task);
        orgAppend_(ss, 'OpTaskAssignments', {
          assignmentId: newId_('ASSIGNMENT'), taskId: taskId, recipientUserId: email,
          recipientAppointmentId: recipientAppointment.appointmentId, recipientDepartmentId: recipientAppointment.departmentId,
          recipientNameSnapshot: recipientPerson ? (recipientPerson.displayName || email) : email,
          recipientPositionSnapshot: recipientPosition ? recipientPosition.titleMY : '',
          assignmentRole: 'ACCOUNTABLE', assignmentState: 'ASSIGNED', status: 'PLANNING', progress: 0,
          assignedAt: now, acknowledgedAt: '', completedAt: '', updatedAt: now, version: 1
        });
        notifyUser_(ss, email, taskId, 'TASK_ASSIGNED', 'Tugasan baharu: ' + title, 'Diimport oleh ' + (context.person.displayName || context.identity.email) + '.');
        results.created += 1;
        results.preview.push({ line: lineNumber, title: title, status: 'created', message: email + ' · ' + dueDate });
        folderTasks.push(taskId);
      } catch (error) {
        results.errors.push({ line: lineNumber, message: String(error && error.message || error) });
      }
    });
    if (!dryRun) {
      writeAudit_(ss, 'OperationalTask', 'CSV-IMPORT', 'IMPORTED', '', '', context.identity, {
        created: results.created, skipped: results.skipped, errors: results.errors.length,
        issuerDepartment: issuerDepartment ? issuerDepartment.departmentCode : ''
      });
    }
    results.preview = results.preview.slice(0, 30);
    results.errors = results.errors.slice(0, 30);
    return response_(jsonSafe_(results));
  } finally {
    if (lock) lock.releaseLock();
  }
}

/* ------------------------------------------------------------------ *
 * Appointment maintenance, test-record purge and daily digest
 * ------------------------------------------------------------------ */

function updateAppointment(payload) {
  const context = orgIdentity_();
  assertOrgAdmin_(context);
  const ss = context.ss;
  assertOrgReady_(ss);
  payload = payload || {};
  const lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    const sheet = ss.getSheetByName('Appointments');
    const located = findById_(sheet, 'appointmentId', required_(payload.appointmentId, 'appointmentId'));
    const from = payload.effectiveFrom === undefined ? located.record.effectiveFrom : optionalIsoDate_(payload.effectiveFrom, 'effectiveFrom');
    const to = payload.effectiveTo === undefined ? located.record.effectiveTo : optionalIsoDate_(payload.effectiveTo, 'effectiveTo');
    if (from && to && from > to) throw new Error('Tarikh mula mesti sebelum tarikh tamat.');
    const updated = Object.assign({}, located.record, {
      effectiveFrom: from,
      effectiveTo: to,
      appointmentType: payload.appointmentType === undefined ? located.record.appointmentType : clean_(payload.appointmentType) || 'PERMANENT',
      updatedAt: now_()
    });
    replaceRecord_(sheet, located.row, updated);
    writeAudit_(ss, 'Appointment', updated.appointmentId, 'UPDATED', '', '', context.identity, {
      before: { from: located.record.effectiveFrom, to: located.record.effectiveTo, type: located.record.appointmentType },
      after: { from: from, to: to, type: updated.appointmentType }
    });
    return response_({ appointment: updated });
  } finally {
    lock.releaseLock();
  }
}

/**
 * Permanently removes a cancelled task and its child rows, plus its Drive
 * folder. Only CANCELLED tasks can be purged, so live work is never lost.
 */
function purgeCancelledTask(taskId) {
  const context = orgIdentity_();
  assertOrgAdmin_(context);
  const ss = context.ss;
  assertOrgReady_(ss);
  const lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    const tasks = readOrgTable_(ss, 'OpTasks');
    const task = orgFind_(tasks, 'taskId', required_(taskId, 'taskId'));
    if (!task) throw new Error('Tugasan tidak dijumpai.');
    if (clean_(task.recordState) !== 'CANCELLED') throw new Error('Hanya tugasan yang dibatalkan boleh dipadam sepenuhnya.');

    ['OpTaskAssignments', 'OpTaskDelegates', 'OpTaskComments', 'OpTaskProgress', 'OpNotifications'].forEach(function(name) {
      const sheet = ss.getSheetByName(name);
      if (!sheet) return;
      const rows = readTable_(sheet).map(function(record, index) { return { record: record, row: index + 2 }; })
        .filter(function(entry) { return clean_(entry.record.taskId) === clean_(taskId); })
        .map(function(entry) { return entry.row; })
        .sort(function(a, b) { return b - a; });
      rows.forEach(function(rowNumber) { sheet.deleteRow(rowNumber); });
    });

    const taskSheet = ss.getSheetByName('OpTasks');
    const taskRows = readTable_(taskSheet).map(function(record, index) { return { record: record, row: index + 2 }; })
      .filter(function(entry) { return clean_(entry.record.taskId) === clean_(taskId); })
      .map(function(entry) { return entry.row; })
      .sort(function(a, b) { return b - a; });
    taskRows.forEach(function(rowNumber) { taskSheet.deleteRow(rowNumber); });

    try {
      const folder = taskAttachmentFolder_(task.taskCode, false);
      if (folder) {
        const files = folder.getFiles();
        while (files.hasNext()) files.next().setTrashed(true);
        folder.setTrashed(true);
      }
    } catch (error) {
      // Drive cleanup is best effort; the sheet rows are already gone.
    }

    writeAudit_(ss, 'OperationalTask', taskId, 'PURGED', '', '', context.identity, { taskCode: task.taskCode, title: task.title });
    return response_({ removed: true });
  } finally {
    lock.releaseLock();
  }
}

/** One digest e-mail per user with their open workload (legacy). */
function sendTaskDigest() {
  const context = triggerAdminContext_();
  if (!canManageDigest_(context)) throw new Error('Hanya PPS Admin boleh menghantar digest.');
  const ss = context.ss;
  assertOrgReady_(ss);
  if (!notificationsEmailEnabled_()) return response_({ skipped: true, reason: 'NOTIFY_EMAIL bukan "on"' });
  const tasks = loadOperationalTasks_(ss).filter(function(task) {
    return clean_(task.recordState) === 'PUBLISHED' && clean_(task.status) !== 'COMPLETED';
  });
  const byUser = {};
  tasks.forEach(function(task) {
    const view = taskView_(task, { email: 'digest@local' }, {});
    const email = view.assignment ? view.assignment.recipientUserId : '';
    if (!email) return;
    if (!byUser[email]) byUser[email] = [];
    byUser[email].push(view);
  });
  const calendar = readTaskMailCalendar_(digestDateKey_());
  let sent = 0;
  Object.keys(byUser).forEach(function(email) {
    const mine = byUser[email];
    const overdue = mine.filter(function(task) { return task.deadlineHealth === 'OVERDUE'; });
    const soon = mine.filter(function(task) { return task.deadlineHealth === 'DUE_SOON' || task.deadlineHealth === 'DUE_TODAY'; });
    const listHtml = mine.slice(0, 12).map(function(task) {
      return '<li style="margin:0 0 6px;font-size:12px;color:#334155;"><strong>' + escapeHtml_(task.taskCode) + '</strong> · ' + escapeHtml_(task.title) + ' · ' + escapeHtml_(task.dueDate || 'tiada tarikh') + ' · ' + escapeHtml_(HEALTH_LABEL_FOR_DIGEST_(task.deadlineHealth)) + '</li>';
    }).join('');
    const html = buildModuleEmailHtml_({
      eyebrow: 'PPS GGN · Digest Tugasan',
      title: 'Ringkasan Tugasan Harian',
      greeting: email,
      intro: 'Aktif: ' + mine.length + ' · Lewat: ' + overdue.length + ' · Hampir tamat: ' + soon.length,
      bodyHtml: '<ul style="margin:14px 0 0;padding:0 0 0 18px;">' + listHtml + '</ul>' +
        taskMailCalendarHtml_(calendar, [email])
    });
    try {
      sendModuleMail_({ to: email, subject: '[GGN] Ringkasan tugasan harian', htmlBody: html, inlineImages: moduleMailInlineImages_() });
      sent += 1;
    } catch (error) {
      writeAudit_(ss, 'Notification', email, 'DIGEST_FAILED', '', '', context.identity, { error: String(error && error.message || error) });
    }
  });
  return response_({ sent: sent, users: Object.keys(byUser).length });
}

/* ------------------------------------------------------------------ *
 * Module e-mail helpers — sender alias, inline logo and action buttons
 * All e-mails from the module are sent from pps@unisza.edu.my.
 * ------------------------------------------------------------------ */

const MODULE_MAIL_FROM_ = 'pps@unisza.edu.my';
const MODULE_MAIL_NAME_ = 'GGN·Pulse';
const MODULE_EMAIL_LINKS_ = {
  quick: { label: 'Quick Dashboard', url: 'https://go.ggnpps.workers.dev/task-dashboard' },
  full: { label: 'Full Dashboard', url: 'https://script.google.com/a/macros/unisza.edu.my/s/AKfycby9B2IOUFJeUyYcweNcyJCVLBpgeoGlvamA_VuDGvc3L8PWqMCHrFisseY6CynB3t8-/exec' },
  pulse: { label: 'GGN·Pulse Apps', url: 'https://ggn-task.netlify.app/' }
};
const PULSE_LOGO_BASE64_ = '/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAQDAwQDAwQEBAQFBQQFBwsHBwYGBw4KCggLEA4RERAOEA8SFBoWEhMYEw8QFh8XGBsbHR0dERYgIh8cIhocHRz/2wBDAQUFBQcGBw0HBw0cEhASHBwcHBwcHBwcHBwcHBwcHBwcHBwcHBwcHBwcHBwcHBwcHBwcHBwcHBwcHBwcHBwcHBz/wAARCABgAGADASIAAhEBAxEB/8QAHAAAAQUBAQEAAAAAAAAAAAAAAwIEBgcIAQAF/8QAOxAAAQIFAgQEBAMECwAAAAAAAQIDAAQFBhEHEiExQVEIQmGBExQicSSRkhZigqEXIyUmMjRTY3Oy0v/EABoBAAEFAQAAAAAAAAAAAAAAAAUAAQIDBAb/xAAuEQABAwIFAgQFBQAAAAAAAAABAAIDBBESITFBUQVxImGRoRMjgcHwFEJSgrH/2gAMAwEAAhEDEQA/AMPCFgRxMFSMxpQwleSmFhELSiDIaz0h1S56AEQrYYdhjqeA7mJFStPbqrrYcpds1mebPJctIOuJPuE4hiQNVEOJ0US2GElETCq6d3ZQ2y5U7YrUk2Oa5iQdQke5TiI0prh3hBwOiWIjVMSiElMOVt4gSkw6mHIBGIQRBiIGRCVoK8kZxB20wFHOHTQ5QlB5ThpvMWfpRo1W9Up9YkwJSkSygmZqLqSUNnntSPOvHQcuZIj4el9hzupF50u3JI/DM0vLz5GQwynitw/Ych1JA6xuTVO7aToNZlEtS0Kch+vTw+WpNPSN6ic4U+4BxUSo/wASj2BwK6lWSRAQ0+cjvYclXUNKyYmWfJg9/JR+ToOkvh9kGJyqIlVVEpyh+cQJmcfI6tt4wkeoAA6mAI8XNyXAot2FpjV6uwngmYfLhSf4WkkD9UVHWRbWlU0qrXylN8aozoD65CYd3SdPJGU/FI4LI6JxjsAMKMCuXXnUS68tu3HM06QH0okaUflGG09EgIwSPuTA6joHSfMcTIT+5xIH9RqR3sOFvq61sXy2gMHAAJ+p5Wi5/wATOr9EQqYrukjzMkP8SktzTYA9VYUB7iITU9QdINbQWK5RDbFwu8ETqdiMr/5UgJV9nEj7iKAlb2u2mvh+VuetsPA53on3QT9/q4w+nLyZvHLN3MMqnlcEVyWYSiYQf95KQA8jucBY5gnkdcnTreIDCeWk39DcH8yWeLqDXeEm44cBb1GibahaeVCwqmJeYUmZkniTLzjYwl0diPKodR7jIiEOJxFmUq5TKSM5Z11vFylbPw8yMumWVjKFII4qQQcjHQ9iRFczCQlSkhQUASAocj6xvo5JSCybMjcaOGx78j7FZqqOJrg+E5HY6g8duCmKhAlQdYgKo2KtpXEQ7a4Q0RDlBxCTPWrPCUiXorFcr7u0TMw4iSaWfK2kBa/zJT+mPlT2phm7jvPVWa2vTrThpNvNOcUtAApCwPQZUfuvvEb0pqFQdtluk0mXfmahMPPpaYYSVLWsgYwB7cekGntBNSP2Yo1LVQUNKYW4642udZBClcs/XzwTHIuwGsmdUPADiBmbeEXv62A+q6IBzaWJsDSSATkL5nT0uT9FUTkzMVKbfm5t5x+amFlx11w5UtROSSe5Ma08JWklLr1KuO6bjp7M1T3G1UuUbfbChlQ/rnAD1AKUg9CVRVdO8Lup8wlKkUGXCD51T7G1PqfqziLR1S1B/ocGnVi0KYUGLeLVQqZaUU/Mkk5SruF7nV4PdHaDFRVNma2CmcCXcHQDt6LmvgSROdLM0i3O5KzddNvvW1cFVo0yD8enTLksonrtUQD7jB94jjzODwjQviit1uTvuSrkkPiSdwyiHkLQM/EcSAk47kpLZ94Bc3htn5K2ZSZpE07ULjbQhU9TQEDaVDJS2c809jzGSO0EIpcTGuO6COrYoS0yOtiNgs8LKjjcokJG0ZOcDtAFxYz2imoQz/dCqfoT/wCoiVy2hXrSdZbrtInKct8Et/MN4CwOeDyOMxaCNkQiqInuwteCe4UdX1huuHC+UN1w63MXEQ4RDZMHQYSd4Vx6I3bWKCatKUB5ErVHwlQm9gU621yWlGQQCTsycchH0alqHqgyuuSzt4VddQpSw6pJUnK2D5h9PLBBiqrUuGYtWvSNWlkha5ZeVNE4DqDwUg/cZH841lcdm/t3QaRqHYKUTtTlGiFShH+el/Owof6ieIx14geWOZ6gxsFVje0Fr9yMg4bHgEf7fZG6NxmpsLHEOZsODuO35qqEY1+1QbRsRfFYSjsHE4/6xEZ+rT1an5ioVObfnJ6ZVvdffWVrWfUmJXclisz0g/c1pIcmKMg/jZDGZmkudUOI5/DznC+XQ4MQdHIdoOUwhIxRNAOhysR5Fc/WGUOwyG/381tLS5yg6iaO23WrhePxNPZlxbyjg5S02VI3Z8pQUH1LYjMM9qrdJuqt3DTKvN06YqzxccQyvhsHBCSCCDtTgZiPSdcqlOp1QpspUJpin1IIE3LNOFLcwEnKd6eRwYZNSz03MNS8u049MPKCG220lSlqPIADmYsjjwkoX+mixF7he+x05PvmrQsjUnU28bvpNGZu2olMw8C8rDZCGk/UtR+nkEg/mIlPisuFl5dv0NGC82pyecHVCSNiB74UfYRJtPbTp2jNp1C4ricQiputAzBSQSyjOUsI7rUrGcczgck5jMV4XROXlcVQrc7wem15S2DkNIHBCB6AAD8zFgGaC0TY6/qfx6doEcIIuABice2oA/M1H1w3XBlmG6jEl2bFwQVJ5GAiFpMJTcE6QqLN0h1lrWklXL8mkTlImFAzdOdVhDuOG5J8iwPN15EERVqVQZK4qmhZMwxyC4Kgx74nh7DYhb4lGNLtfJtuv2vX37YvvblbkstMvOE44h1ona8P3knj1PSIPdnhdu+YmVrJtaoOHnOM/Epzy/VbYSWyfUCMhoc2qSoHCknIPUGJjS9Wr6ozIZkLvrbLIGA2JxakgegUTA1vT5YT8p+XnqPK4zt5KyoqfjNzbY+3orjkfCpcanv7Uq9Mk2c8UyxXMuY9OCR/OJGpvTvQxlazMiaru0jcVJdnF+iUjg0D7epMZ1q2qF51xst1G6qxMNq4FCptSUn7hJERFTmSSTkk5J7mCMbZLeMrmKnpM1YcM8pDP4tyv3Oqm2o2plU1Dn0rmfw1NlyTLSSFZSj95R8yz36chiIMtUcUuBKVmLkZpqWOnjEULbNGgXFmAqhSjmEEwlsaEkGFAwIHEKCoZWEIyVQQKhuDCgqHUC1H3woOQ23R3dCUcCcfEhJXAt8JKoSQYilUIKswgqjm6EpBqUTCCY8TCCYSkAv/2Q==';

function emailEscapeAttr_(value) {
  return escapeHtml_(value).replace(/"/g, '&quot;');
}

function moduleMailAliases_() {
  return GmailApp.getAliases().map(function(alias) { return clean_(alias).toLowerCase(); });
}

function moduleMailAliasReady_() {
  try { return moduleMailAliases_().indexOf(MODULE_MAIL_FROM_) !== -1; } catch (error) { return false; }
}

function moduleMailInlineImages_() {
  return {
    pulseLogo: Utilities.newBlob(Utilities.base64Decode(PULSE_LOGO_BASE64_), 'image/jpeg', 'ggn-pulse-logo.jpg')
  };
}

function emailModuleTextLinks_() {
  return 'Quick Dashboard: ' + MODULE_EMAIL_LINKS_.quick.url
    + '\nFull Dashboard: ' + MODULE_EMAIL_LINKS_.full.url
    + '\nGGN·Pulse Apps: ' + MODULE_EMAIL_LINKS_.pulse.url;
}

function sendModuleMail_(options) {
  options = options || {};
  const to = required_(options.to, 'to');
  const subject = required_(options.subject, 'subject');
  const aliases = moduleMailAliases_();
  if (aliases.indexOf(MODULE_MAIL_FROM_) === -1) {
    throw new Error('Alias Gmail ' + MODULE_MAIL_FROM_ + ' belum didaftarkan dalam "Send mail as".');
  }
  const adv = { from: MODULE_MAIL_FROM_, name: MODULE_MAIL_NAME_, replyTo: MODULE_MAIL_FROM_ };
  let body = options.body || '';
  if (options.htmlBody) {
    adv.htmlBody = options.htmlBody;
    adv.inlineImages = options.inlineImages || moduleMailInlineImages_();
    if (!body) body = digestHtmlToText_(options.htmlBody) + '\n\n' + emailModuleTextLinks_();
  }
  if (options.cc) adv.cc = options.cc;
  if (options.bcc) adv.bcc = options.bcc;
  return GmailApp.sendEmail(to, subject, body, adv);
}

function emailButton_(label, url, style) {
  style = style || {};
  const bg = style.bg || '#2856d7';
  const color = style.color || '#ffffff';
  const icon = style.icon || '';
  return '<a href="' + emailEscapeAttr_(url) + '" target="_blank" rel="noopener" style="display:inline-block;margin:0 8px 10px 0;padding:11px 16px;border-radius:8px;background-color:' + bg + ';color:' + color + ';text-decoration:none;font-family:Segoe UI,Helvetica,Arial,sans-serif;font-size:13px;font-weight:700;line-height:18px;border:1px solid ' + bg + ';">' + icon + escapeHtml_(label) + '</a>';
}

function emailModuleButtons_() {
  const icon = '<img src="cid:pulseLogo" width="18" height="18" alt="GGN·Pulse" style="display:inline-block;vertical-align:-3px;border:0;border-radius:4px;margin-right:7px;">';
  return '<div style="margin:20px 0 4px;">'
    + emailButton_(MODULE_EMAIL_LINKS_.quick.label, MODULE_EMAIL_LINKS_.quick.url, { bg: '#2856d7' })
    + emailButton_(MODULE_EMAIL_LINKS_.full.label, MODULE_EMAIL_LINKS_.full.url, { bg: '#15223a' })
    + emailButton_(MODULE_EMAIL_LINKS_.pulse.label, MODULE_EMAIL_LINKS_.pulse.url, { bg: '#0f5b4a', icon: icon })
    + '</div>';
}

function buildModuleEmailHtml_(options) {
  options = options || {};
  const dateLabel = options.dateLabel || Utilities.formatDate(new Date(), 'Asia/Kuala_Lumpur', 'EEEE, d MMMM yyyy');
  return '<div style="font-family:Segoe UI,Helvetica,Arial,sans-serif;background:#f5f7fb;padding:24px;">'
    + '<div style="max-width:720px;margin:0 auto;background:#ffffff;border:1px solid #e2e8f0;border-radius:10px;padding:24px;">'
    + '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse;margin-bottom:14px;"><tr>'
    + '<td width="48" valign="middle" style="padding:0 10px 0 0;"><img src="cid:pulseLogo" width="40" height="40" alt="GGN·Pulse" style="display:block;border:0;border-radius:10px;"></td>'
    + '<td valign="middle"><p style="margin:0;font-size:12px;font-weight:700;letter-spacing:.12em;text-transform:uppercase;color:#2856d7;">' + escapeHtml_(options.eyebrow || 'PPS GGN') + '</p>'
    + '<p style="margin:2px 0 0;font-size:11px;color:#64748b;">Papan Organisasi &amp; Tugasan · PPS GGN</p></td>'
    + '</tr></table>'
    + '<h1 style="margin:6px 0 4px;font-size:20px;color:#15223a;">' + escapeHtml_(options.title || '') + '</h1>'
    + '<p style="margin:0 0 16px;color:#64748b;font-size:12px;">' + escapeHtml_(dateLabel) + '</p>'
    + (options.greeting ? '<p style="margin:0 0 6px;font-size:14px;color:#15223a;">' + escapeHtml_(options.greetingPrefix || 'Hai') + ' <strong>' + escapeHtml_(options.greeting) + '</strong>,</p>' : '')
    + (options.intro ? '<p style="margin:0;font-size:13px;color:#334155;">' + escapeHtml_(options.intro) + '</p>' : '')
    + (options.bodyHtml || '')
    + (options.footerNote ? '<p style="margin:18px 0 0;font-size:11px;color:#64748b;">' + escapeHtml_(options.footerNote) + '</p>' : '')
    + emailModuleButtons_()
    + '<p style="margin:12px 0 0;font-size:10px;line-height:16px;color:#94a3b8;">Dihasilkan automatik oleh Papan Organisasi &amp; Tugasan PPS GGN. Semua emel dihantar melalui ' + escapeHtml_(MODULE_MAIL_FROM_) + '.</p>'
    + '</div></div>';
}

function previewEmailHtml_(html) {
  return String(html).replace(/cid:pulseLogo/g, 'data:image/jpeg;base64,' + PULSE_LOGO_BASE64_);
}

/* ------------------------------------------------------------------ *
 * Rich daily digest — Sunday to Thursday, 08:30 Asia/Kuala_Lumpur
 * Weekly Dean report — Thursday, 16:30 Asia/Kuala_Lumpur
 * ------------------------------------------------------------------ */

function isScriptOwnerIdentity_(email) {
  try {
    const effective = clean_(Session.getEffectiveUser().getEmail()).toLowerCase();
    return !!effective && effective === clean_(email).toLowerCase();
  } catch (error) {
    return false;
  }
}

function canManageDigest_(context) {
  return context.role === 'PPS_ADMIN' || isScriptOwnerIdentity_(context.identity.email);
}

function triggerAdminContext_() {
  const ss = openExecutionSpreadsheet_();
  let email = signedInEmail_();
  if (!email) {
    try { email = clean_(Session.getEffectiveUser().getEmail()).toLowerCase(); } catch (error) { email = ''; }
  }
  if (!email) throw new Error('Identiti sistem tidak tersedia.');
  const person = findPerson_(ss.getSheetByName('People'), email);
  if (!person || !person.active) throw new Error('Akaun ' + email + ' bukan pengguna aktif ruang kerja PPS. Hubungi PPS Admin.');
  return { ss: ss, identity: { email: email }, person: person, role: person.role, department: person.department };
}

function digestIsWorkday_() {
  const day = Number(Utilities.formatDate(new Date(), 'Asia/Kuala_Lumpur', 'u')); // 1=Mon .. 7=Sun
  return (day >= 1 && day <= 4) || day === 7; // Mon-Thu and Sun
}

function digestDateKey_() {
  return Utilities.formatDate(new Date(), 'Asia/Kuala_Lumpur', 'yyyy-MM-dd');
}

function digestStatusLabel_(task) {
  if (clean_(task.recordState) === 'CANCELLED') return 'Dibatalkan';
  const labels = { PLANNING: 'Perancangan', ONGOING: 'Dalam Tindakan', SUBMITTED: 'Dihantar', COMPLETED: 'Selesai', CANCELLED: 'Dibatalkan' };
  const key = clean_(task.status).toUpperCase();
  return labels[key] || clean_(task.status);
}

function digestHealthLabel_(health) {
  const labels = { ON_TRACK: 'Mengikut jadual', DUE_SOON: 'Hampir tamat', DUE_TODAY: 'Tamat hari ini', OVERDUE: 'TERTUNGGAK', NO_DEADLINE: 'Tiada tarikh', COMPLETED: 'Selesai', COMPLETED_ON_TIME: 'Selesai (tepat/awal)', COMPLETED_LATE: 'Selesai (lewat)', CANCELLED: 'Dibatalkan' };
  return labels[health] || health;
}

function digestRowStyle_(health) {
  if (health === 'OVERDUE') return 'background:#fee2e2;';
  if (health === 'DUE_TODAY' || health === 'DUE_SOON') return 'background:#fef3c7;';
  return 'background:#ffffff;';
}

function escapeHtml_(value) {
  return clean_(value).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function digestShortDate_(value) {
  if (!value) return '';
  if (Object.prototype.toString.call(value) === '[object Date]') {
    return Utilities.formatDate(value, 'Asia/Kuala_Lumpur', 'yyyy-MM-dd');
  }
  const text = clean_(value);
  const match = text.match(/^(\d{4}-\d{2}-\d{2})/);
  return match ? match[1] : text.slice(0, 10);
}

function buildDigestTable_(rows, includeRecipient) {
  const th = 'padding:8px 10px;text-align:left;font-size:11px;letter-spacing:.04em;text-transform:uppercase;';
  const head = '<tr style="background:#15223a;color:#ffffff;">'
    + '<th style="' + th + '">Tugasan</th>'
    + (includeRecipient ? '<th style="' + th + '">Penerima</th>' : '')
    + '<th style="' + th + '">Tarikh akhir</th>'
    + '<th style="' + th + '">Status</th>'
    + '<th style="' + th + '">Kemajuan</th>'
    + '<th style="' + th + '">Kesihatan</th></tr>';
  const body = rows.map(function(task) {
    const style = digestRowStyle_(task.deadlineHealth);
    const overdue = task.deadlineHealth === 'OVERDUE';
    const healthColor = overdue ? '#b91c1c' : (task.deadlineHealth === 'DUE_SOON' || task.deadlineHealth === 'DUE_TODAY' ? '#92400e' : '#1d4ed8');
    return '<tr style="' + style + 'border-bottom:1px solid #e2e8f0;">'
      + '<td style="padding:8px 10px;font-size:12px;vertical-align:top;"><strong>' + escapeHtml_(task.title) + '</strong><br><span style="color:#64748b;font-size:11px;">' + escapeHtml_(task.taskCode || '') + (task.departmentLabel ? ' · ' + escapeHtml_(task.departmentLabel) : '') + '</span></td>'
      + (includeRecipient ? '<td style="padding:8px 10px;font-size:12px;vertical-align:top;">' + escapeHtml_(task.assignment ? task.assignment.recipientName : '') + '</td>' : '')
      + '<td style="padding:8px 10px;font-size:12px;vertical-align:top;' + (overdue ? 'color:#b91c1c;font-weight:700;' : '') + '">' + escapeHtml_(task.dueDate || '—') + (task.dueTime ? ' ' + escapeHtml_(task.dueTime) : '') + (clean_(task.status).toUpperCase() === 'COMPLETED' && task.completedAt ? '<br><span style="color:#047857;font-size:10px;">Siap: ' + escapeHtml_(digestShortDate_(task.completedAt)) + '</span>' : '') + '</td>'
      + '<td style="padding:8px 10px;font-size:12px;vertical-align:top;">' + escapeHtml_(digestStatusLabel_(task)) + '</td>'
      + '<td style="padding:8px 10px;font-size:12px;vertical-align:top;"><strong>' + task.progress + '%</strong></td>'
      + '<td style="padding:8px 10px;font-size:12px;vertical-align:top;"><strong style="color:' + healthColor + ';">' + escapeHtml_(digestHealthLabel_(task.deadlineHealth)) + '</strong></td>'
      + '</tr>';
  }).join('');
  return '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse;border:1px solid #e2e8f0;border-radius:6px;">'
    + '<thead>' + head + '</thead><tbody>' + body + '</tbody></table>';
}

function buildDigestHtml_(name, intro, sections, footerNote, calendarHtml) {
  const blocks = sections.filter(function(section) { return section.tasks && section.tasks.length; }).map(function(section) {
    return '<h3 style="font-size:14px;color:#15223a;margin:22px 0 8px;">' + escapeHtml_(section.title)
      + ' <span style="font-weight:400;color:#64748b;font-size:12px;">(' + section.tasks.length + ')</span></h3>'
      + buildDigestTable_(section.tasks, section.includeRecipient);
  }).join('');
  return buildModuleEmailHtml_({
    eyebrow: 'PPS GGN · Digest Harian',
    title: 'Ringkasan Tugasan Operasi',
    greeting: name,
    intro: intro,
    bodyHtml: blocks + (calendarHtml || ''),
    footerNote: footerNote
  });
}

function digestHtmlToText_(html) {
  return clean_(html).replace(/<br\s*\/?>/gi, '\n').replace(/<[^>]+>/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/[ \t]+/g, ' ').replace(/\n\s*/g, '\n').trim();
}

/**
 * Sends one rich e-mail per recipient (active + overdue tasks) and one
 * rich e-mail per issuer listing their overdue instructions.
 * Runs Sunday-Thursday only; force=true bypasses the day check.
 */
function sendDailyTaskDigest(force) {
  const context = triggerAdminContext_();
  if (!canManageDigest_(context)) throw new Error('Hanya PPS Admin boleh menghantar digest.');
  const ss = context.ss;
  assertOrgReady_(ss);
  const isForce = force === true;
  if (!isForce && !digestIsWorkday_()) return response_({ skipped: true, reason: 'Bukan hari kerja (Ahad-Khamis sahaja).' });
  if (!notificationsEmailEnabled_()) return response_({ skipped: true, reason: 'NOTIFY_EMAIL bukan "on".' });
  const todayKey = digestDateKey_();
  const props = PropertiesService.getScriptProperties();
  if (!isForce && clean_(props.getProperty('LAST_DIGEST_DATE')) === todayKey) {
    return response_({ skipped: true, reason: 'Digest sudah dihantar hari ini.' });
  }

  const tasks = loadOperationalTasks_(ss).filter(function(task) {
    return clean_(task.recordState) === 'PUBLISHED' && clean_(task.status) !== 'COMPLETED';
  });
  const names = peopleNameMap_(ss);
  const byRecipient = {};
  const byIssuer = {};
  tasks.forEach(function(task) {
    const view = taskView_(task, { email: 'digest@local' }, {});
    const recipient = view.assignment ? view.assignment.recipientUserId : '';
    if (recipient) {
      if (!byRecipient[recipient]) byRecipient[recipient] = [];
      byRecipient[recipient].push(view);
    }
    if (view.deadlineHealth === 'OVERDUE' && view.issuerUserId && view.issuerUserId !== recipient) {
      if (!byIssuer[view.issuerUserId]) byIssuer[view.issuerUserId] = [];
      byIssuer[view.issuerUserId].push(view);
    }
  });

  const calendar = readTaskMailCalendar_(todayKey);
  let recipientMails = 0, issuerMails = 0, failed = 0;
  Object.keys(byRecipient).forEach(function(email) {
    const mine = byRecipient[email];
    const active = mine.filter(function(t) { return t.deadlineHealth !== 'OVERDUE'; })
      .sort(function(a, b) { return String(a.dueDate || '9999').localeCompare(String(b.dueDate || '9999')); });
    const overdue = mine.filter(function(t) { return t.deadlineHealth === 'OVERDUE'; })
      .sort(function(a, b) { return String(a.dueDate || '').localeCompare(String(b.dueDate || '')); });
    const sections = [];
    if (overdue.length) sections.push({ title: 'Tertunggak', tasks: overdue, includeRecipient: false });
    if (active.length) sections.push({ title: 'Aktif', tasks: active, includeRecipient: false });
    if (!sections.length) return;
    const html = buildDigestHtml_(names[email] || email,
      'Berikut ialah ' + mine.length + ' tugasan anda yang belum selesai' + (overdue.length ? ' termasuk ' + overdue.length + ' yang sudah tertunggak.' : '.'),
      sections, 'Sila kemas kini kemajuan dan senarai semak dalam aplikasi.', taskMailCalendarHtml_(calendar, [email]));
    try {
      sendModuleMail_({ to: email, subject: '[GGN] Ringkasan Tugasan Harian · ' + todayKey, htmlBody: html, inlineImages: moduleMailInlineImages_() });
      recipientMails += 1;
    } catch (error) {
      failed += 1;
      writeAudit_(ss, 'Notification', email, 'DIGEST_FAILED', '', '', context.identity, { error: String(error && error.message || error) });
    }
  });

  Object.keys(byIssuer).forEach(function(email) {
    const mine = byIssuer[email];
    const html = buildDigestHtml_(names[email] || email,
      'Berikut ialah ' + mine.length + ' arahan yang anda keluarkan dan kini tertunggak.',
      [{ title: 'Arahan tertunggak', tasks: mine, includeRecipient: true }],
      'Sila hubungi penerima atau kemas kini arahan dalam aplikasi.', taskMailCalendarHtml_(calendar, [email]));
    try {
      sendModuleMail_({ to: email, subject: '[GGN] Arahan Tertunggak Anda · ' + todayKey, htmlBody: html, inlineImages: moduleMailInlineImages_() });
      issuerMails += 1;
    } catch (error) {
      failed += 1;
      writeAudit_(ss, 'Notification', email, 'DIGEST_FAILED', '', '', context.identity, { error: String(error && error.message || error) });
    }
  });

  const hadTargets = Object.keys(byRecipient).length + Object.keys(byIssuer).length;
  if (recipientMails + issuerMails > 0 || hadTargets === 0) props.setProperty('LAST_DIGEST_DATE', todayKey);
  writeAudit_(ss, 'Digest', todayKey, 'SENT', '', '', context.identity, { recipientMails: recipientMails, issuerMails: issuerMails, failed: failed, tasks: tasks.length });
  return response_({ recipientMails: recipientMails, issuerMails: issuerMails, failed: failed, tasks: tasks.length, date: todayKey });
}

/** Admin preview: returns the HTML that would be e-mailed to the first recipient. */
function previewDailyTaskDigest() {
  const context = orgIdentity_();
  if (!canManageDigest_(context)) throw new Error('Hanya PPS Admin boleh melihat pratonton.');
  const ss = context.ss;
  const tasks = loadOperationalTasks_(ss).filter(function(task) { return clean_(task.recordState) === 'PUBLISHED' && clean_(task.status) !== 'COMPLETED'; });
  const view = tasks.map(function(task) { return taskView_(task, { email: 'digest@local' }, {}); });
  const overdue = view.filter(function(t) { return t.deadlineHealth === 'OVERDUE'; });
  const active = view.filter(function(t) { return t.deadlineHealth !== 'OVERDUE'; });
  const html = buildDigestHtml_('Pratonton', 'Pratonton digest harian.', [
    { title: 'Tertunggak', tasks: overdue.slice(0, 5), includeRecipient: false },
    { title: 'Aktif', tasks: active.slice(0, 5), includeRecipient: false }
  ], 'Pratonton sahaja - tiada emel dihantar.',
  taskMailCalendarHtml_(readTaskMailCalendar_(digestDateKey_()), [context.identity.email]));
  return response_({ html: previewEmailHtml_(html), from: MODULE_MAIL_FROM_ });
}

/** Active Dean appointment(s), deduplicated by e-mail. */
function deanOfficers_(ss) {
  const snapshot = buildOrgSnapshot_(ss);
  const dean = snapshot.positions.filter(function(position) { return clean_(position.positionCode) === 'DEAN'; })[0];
  if (!dean) return [];
  const seen = {};
  const officers = [];
  snapshot.appointments.forEach(function(appointment) {
    if (clean_(appointment.positionId) !== clean_(dean.positionId)) return;
    const email = clean_(appointment.email).toLowerCase();
    if (!email || seen[email]) return;
    seen[email] = true;
    officers.push({ email: email, name: clean_(appointment.displayName) || email });
  });
  return officers;
}

function buildDeanSummaryTiles_(items) {
  const cells = items.map(function(item) {
    return '<td width="20%" valign="top" style="padding:0 6px 0 0;">'
      + '<div style="border:1px solid #e2e8f0;border-radius:8px;padding:10px;background:#f8fafc;">'
      + '<p style="margin:0;font-size:10px;font-weight:700;letter-spacing:.06em;text-transform:uppercase;color:#64748b;">' + escapeHtml_(item.label) + '</p>'
      + '<p style="margin:4px 0 0;font-size:22px;font-weight:700;color:' + (item.color || '#15223a') + ';">' + escapeHtml_(String(item.value)) + '</p>'
      + '</div></td>';
  }).join('');
  return '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse;margin:18px 0 4px;"><tr>' + cells + '</tr></table>';
}

function buildDeanWeeklyReportHtml_(ss, recipientName, calendarHtml) {
  const departments = orgIndex_(readOrgTable_(ss, 'Departments'), 'departmentId');
  const views = loadOperationalTasks_(ss).filter(function(task) {
    return clean_(task.recordState) !== 'DRAFT';
  }).map(function(task) {
    const view = taskView_(task, { email: 'dean-report@local' }, {});
    const dept = departments[clean_(task.ownerDepartmentId)];
    view.departmentLabel = dept ? clean_(dept.nameMY) : '';
    return view;
  });
  const cancelled = views.filter(function(t) { return clean_(t.recordState) === 'CANCELLED'; });
  const published = views.filter(function(t) { return clean_(t.recordState) !== 'CANCELLED'; });
  const completed = published.filter(function(t) { return clean_(t.status) === 'COMPLETED'; });
  const active = published.filter(function(t) { return clean_(t.status) !== 'COMPLETED'; });
  const overdue = active.filter(function(t) { return t.deadlineHealth === 'OVERDUE'; });
  const planned = active.filter(function(t) { return t.deadlineHealth !== 'OVERDUE'; });
  const byDue = function(a, b) { return String(a.dueDate || '9999-12-31').localeCompare(String(b.dueDate || '9999-12-31')); };
  overdue.sort(byDue);
  planned.sort(byDue);
  completed.sort(function(a, b) { return String(b.completedAt || '').localeCompare(String(a.completedAt || '')); });
  cancelled.sort(function(a, b) { return String(b.updatedAt || '').localeCompare(String(a.updatedAt || '')); });

  const sectionHtml = function(title, tasks, emptyText) {
    const content = tasks.length
      ? buildDigestTable_(tasks, true)
      : '<p style="margin:6px 0 0;font-size:12px;color:#64748b;">' + escapeHtml_(emptyText) + '</p>';
    return '<h3 style="font-size:14px;color:#15223a;margin:22px 0 8px;">' + escapeHtml_(title)
      + ' <span style="font-weight:400;color:#64748b;font-size:12px;">(' + tasks.length + ')</span></h3>'
      + content;
  };
  const blocks = sectionHtml('Telah Disiapkan', completed, 'Tiada tugasan yang telah disiapkan setakat ini.')
    + sectionHtml('Lewat', overdue, 'Tiada tugasan lewat.')
    + sectionHtml('Dirancang', planned, 'Tiada tugasan yang dirancang atau sedang berjalan.')
    + (cancelled.length ? sectionHtml('Dibatalkan', cancelled, 'Tiada tugasan dibatalkan.') : '');
  const summary = buildDeanSummaryTiles_([
    { label: 'Jumlah', value: views.length },
    { label: 'Disiapkan', value: completed.length, color: '#047857' },
    { label: 'Lewat', value: overdue.length, color: overdue.length ? '#b91c1c' : '#15223a' },
    { label: 'Dirancang', value: planned.length, color: '#2856d7' },
    { label: 'Dibatalkan', value: cancelled.length, color: '#64748b' }
  ]);
  const html = buildModuleEmailHtml_({
    eyebrow: 'PPS GGN · Laporan Mingguan Dekan',
    title: 'Laporan Mingguan Tugasan Operasi',
    greetingPrefix: 'Salam sejahtera',
    greeting: recipientName,
    intro: 'Berikut ialah laporan mingguan kepada Dekan bagi tugasan operasi PPS GGN: apa yang telah disiapkan, tugasan yang lewat, dan tugasan yang dirancang.',
    bodyHtml: summary + blocks + (calendarHtml || ''),
    footerNote: 'Laporan mingguan ini dihantar secara automatik kepada Dekan setiap Khamis, 4:30 petang.'
  });
  return {
    html: html,
    total: views.length,
    completed: completed.length,
    overdue: overdue.length,
    planned: planned.length,
    cancelled: cancelled.length
  };
}

/** Admin preview: returns the weekly Dean report HTML (no e-mail sent). */
function previewDeanWeeklyReport() {
  const context = orgIdentity_();
  if (!canManageDigest_(context)) throw new Error('Hanya PPS Admin boleh melihat pratonton laporan Dekan.');
  const ss = context.ss;
  assertOrgReady_(ss);
  const recipients = deanOfficers_(ss);
  const todayKey = digestDateKey_();
  const calendar = readTaskMailCalendar_(todayKey);
  const to = recipients.map(function (recipient) { return recipient.email; });
  const cc = deanReportCc_(calendar, to);
  const report = buildDeanWeeklyReportHtml_(ss, recipients.length ? recipients[0].name : 'Dekan',
    taskMailCalendarHtml_(calendar, to.concat(cc, [context.identity.email])));
  return response_({
    html: previewEmailHtml_(report.html),
    from: MODULE_MAIL_FROM_,
    to: to,
    cc: cc,
    subject: '[GGN] Laporan Mingguan Dekan · ' + todayKey,
    counts: { total: report.total, completed: report.completed, overdue: report.overdue, planned: report.planned, cancelled: report.cancelled }
  });
}

/**
 * Weekly Dean report — runs every Thursday at 4:30 pm Asia/Kuala_Lumpur.
 * Sends regardless of task status (all published tasks, all statuses).
 * force=true bypasses the Thursday and same-day checks.
 */
function sendWeeklyDeanReport(force) {
  const context = triggerAdminContext_();
  if (!canManageDigest_(context)) throw new Error('Hanya PPS Admin boleh menghantar laporan mingguan Dekan.');
  const ss = context.ss;
  assertOrgReady_(ss);
  const isForce = force === true;
  const day = Number(Utilities.formatDate(new Date(), 'Asia/Kuala_Lumpur', 'u'));
  if (!isForce && day !== 4) return response_({ skipped: true, reason: 'Bukan hari Khamis.' });
  if (!notificationsEmailEnabled_()) return response_({ skipped: true, reason: 'NOTIFY_EMAIL bukan "on".' });
  const props = PropertiesService.getScriptProperties();
  const todayKey = digestDateKey_();
  if (!isForce && clean_(props.getProperty('LAST_DEAN_REPORT_DATE')) === todayKey) {
    return response_({ skipped: true, reason: 'Laporan mingguan Dekan sudah dihantar hari ini.' });
  }
  const recipients = deanOfficers_(ss);
  if (!recipients.length) {
    writeAudit_(ss, 'DeanReport', todayKey, 'SKIPPED_NO_DEAN', '', '', context.identity, {});
    return response_({ sent: 0, skipped: true, reason: 'Tiada pelantikan Dekan aktif.' });
  }
  const subject = '[GGN] Laporan Mingguan Dekan · ' + todayKey;
  const to = recipients.map(function (recipient) { return recipient.email; });
  const calendar = readTaskMailCalendar_(todayKey);
  const cc = deanReportCc_(calendar, to);
  if (to.length + cc.length > 50) throw new Error('Senarai penerima laporan Dekan melebihi had 50 penerima bagi satu emel.');
  const report = buildDeanWeeklyReportHtml_(ss, recipients.map(function (recipient) { return recipient.name; }).join(' / '),
    taskMailCalendarHtml_(calendar, to.concat(cc)));
  const counts = { total: report.total, completed: report.completed, overdue: report.overdue, planned: report.planned, cancelled: report.cancelled };
  try {
    sendModuleMail_({ to: to.join(','), cc: cc.join(','), subject: subject, htmlBody: report.html, inlineImages: moduleMailInlineImages_() });
  } catch (error) {
    writeAudit_(ss, 'DeanReport', todayKey, 'SEND_FAILED', '', '', context.identity, { error: String(error && error.message || error) });
    throw error;
  }
  props.setProperty('LAST_DEAN_REPORT_DATE', todayKey);
  writeAudit_(ss, 'DeanReport', todayKey, 'SENT', '', '', context.identity, {
    recipients: to, sent: 1, ccCount: cc.length, calendarAvailable: !!calendar, counts: counts
  });
  return response_({ sent: 1, recipients: to, ccCount: cc.length, date: todayKey, counts: counts });
}

/** Admin: sends the weekly Dean report as a test to one address (no trigger property touched). */
function sendDeanReportTestMail(toEmail) {
  const context = orgIdentity_();
  if (!canManageDigest_(context)) throw new Error('Hanya PPS Admin boleh menghantar emel ujian.');
  const ss = context.ss;
  assertOrgReady_(ss);
  const to = email_(toEmail || context.identity.email, 'toEmail');
  const officers = deanOfficers_(ss);
  const todayKey = digestDateKey_();
  const report = buildDeanWeeklyReportHtml_(ss, officers.length ? officers[0].name : 'Dekan',
    taskMailCalendarHtml_(readTaskMailCalendar_(todayKey), [to]));
  const subject = '[GGN] UJIAN · Laporan Mingguan Dekan · ' + todayKey;
  sendModuleMail_({ to: to, subject: subject, htmlBody: report.html, inlineImages: moduleMailInlineImages_() });
  writeAudit_(ss, 'DeanReport', todayKey, 'TEST_SENT', '', '', context.identity, { to: to });
  return response_({ sent: true, to: to, from: MODULE_MAIL_FROM_ });
}

/** Installs (once) the daily digest (08:30 Ahad-Khamis) and weekly Dean report (Khamis 16:30) triggers. */
function installTaskDigestTrigger() {
  const context = orgIdentity_();
  if (!canManageDigest_(context)) throw new Error('Hanya PPS Admin boleh memasang trigger digest.');
  const triggers = ScriptApp.getProjectTriggers();
  const hasDaily = triggers.some(function(trigger) {
    return trigger.getHandlerFunction() === 'sendDailyTaskDigest' || trigger.getHandlerFunction() === 'sendTaskDigest';
  });
  const hasDean = triggers.some(function(trigger) {
    return trigger.getHandlerFunction() === 'sendWeeklyDeanReport';
  });
  let createdDaily = false, createdDean = false;
  if (!hasDaily) {
    ScriptApp.newTrigger('sendDailyTaskDigest').timeBased().atHour(8).nearMinute(30).everyDays(1).inTimezone('Asia/Kuala_Lumpur').create();
    createdDaily = true;
  }
  if (!hasDean) {
    ScriptApp.newTrigger('sendWeeklyDeanReport').timeBased().onWeekDay(ScriptApp.WeekDay.THURSDAY).atHour(16).nearMinute(30).inTimezone('Asia/Kuala_Lumpur').create();
    createdDean = true;
  }
  const installedNow = createdDaily || createdDean;
  let aliasReady = false;
  let aliasError = '';
  try { aliasReady = moduleMailAliasReady_(); } catch (error) { aliasError = String(error && error.message || error); }
  const dean = deanOfficers_(context.ss);
  const result = response_({
    installed: installedNow,
    dailyInstalled: hasDaily || createdDaily,
    deanInstalled: hasDean || createdDean,
    createdDaily: createdDaily,
    createdDean: createdDean,
    mailFrom: MODULE_MAIL_FROM_,
    aliasReady: aliasReady,
    aliasError: aliasError,
    deanRecipients: dean.map(function(r) { return r.email; }),
    message: installedNow ? 'Trigger dikemas kini.' : 'Kedua-dua trigger sudah wujud.'
  });
  Logger.log(JSON.stringify(result));
  return result;
}

/** Admin: switches the digest e-mail mirror on or off (script property NOTIFY_EMAIL). */
function setDigestSetting(enabled) {
  const context = orgIdentity_();
  if (!canManageDigest_(context)) throw new Error('Hanya PPS Admin boleh menukar tetapan digest.');
  const on = enabled === true || String(enabled).toLowerCase() === 'true' || String(enabled).toLowerCase() === 'on';
  PropertiesService.getScriptProperties().setProperty('NOTIFY_EMAIL', on ? 'on' : 'off');
  return response_({ notifyEmail: on ? 'on' : 'off' });
}

/** Admin: digest + weekly Dean report configuration status. */
function getDigestStatus() {
  const context = orgIdentity_();
  if (!canManageDigest_(context)) throw new Error('Hanya PPS Admin boleh melihat status digest.');
  const props = PropertiesService.getScriptProperties();
  let triggers = [];
  let triggersError = '';
  try {
    triggers = ScriptApp.getProjectTriggers().map(function(t) {
      return { handler: t.getHandlerFunction(), type: String(t.getEventType()) };
    });
  } catch (error) {
    triggersError = String(error && error.message || error);
  }
  let aliases = [];
  let aliasError = '';
  try { aliases = moduleMailAliases_(); } catch (error) { aliasError = String(error && error.message || error); }
  const dean = deanOfficers_(context.ss);
  const handlers = triggers.map(function(t) { return t.handler; });
  return response_({
    notifyEmail: clean_(props.getProperty('NOTIFY_EMAIL')) || 'off',
    lastDigestDate: clean_(props.getProperty('LAST_DIGEST_DATE')) || '',
    lastDeanReportDate: clean_(props.getProperty('LAST_DEAN_REPORT_DATE')) || '',
    triggers: triggers,
    triggersError: triggersError,
    isWorkdayToday: digestIsWorkday_(),
    mailFrom: MODULE_MAIL_FROM_,
    mailAliasReady: aliases.indexOf(MODULE_MAIL_FROM_) !== -1,
    mailAliasError: aliasError,
    deanRecipients: dean.map(function(r) { return { email: r.email, name: r.name }; }),
    dailyTriggerInstalled: handlers.indexOf('sendDailyTaskDigest') !== -1 || handlers.indexOf('sendTaskDigest') !== -1,
    deanTriggerInstalled: handlers.indexOf('sendWeeklyDeanReport') !== -1
  });
}

/** Admin helper to run from the Apps Script editor: checks Gmail alias pps@unisza.edu.my. */
function getMailSenderStatus() {
  const context = orgIdentity_();
  if (!canManageDigest_(context)) throw new Error('Hanya PPS Admin boleh menyemak status penghantar emel.');
  let aliases = [];
  let error = '';
  try { aliases = moduleMailAliases_(); } catch (e) { error = String(e && e.message || e); }
  const status = {
    sender: MODULE_MAIL_FROM_,
    aliasReady: aliases.indexOf(MODULE_MAIL_FROM_) !== -1,
    aliases: aliases,
    error: error
  };
  Logger.log(JSON.stringify(status));
  return status;
}

/** Admin: sends the digest HTML to one address as a test (does not touch LAST_DIGEST_DATE). */
function sendDigestTestMail(toEmail) {
  const context = orgIdentity_();
  if (!canManageDigest_(context)) throw new Error('Hanya PPS Admin boleh menghantar emel ujian.');
  const ss = context.ss;
  const to = email_(toEmail || context.identity.email, 'toEmail');
  const todayKey = digestDateKey_();
  const tasks = loadOperationalTasks_(ss).filter(function(task) { return clean_(task.recordState) === 'PUBLISHED' && clean_(task.status) !== 'COMPLETED'; });
  const view = tasks.map(function(task) { return taskView_(task, { email: to }, {}); });
  const overdue = view.filter(function(t) { return t.deadlineHealth === 'OVERDUE'; });
  const active = view.filter(function(t) { return t.deadlineHealth !== 'OVERDUE'; });
  const html = buildDigestHtml_('Aman (ujian)', 'Ini emel UJIAN bagi digest harian. Dalam penghantaran sebenar, setiap penerima menerima satu emel dengan senarai tugasan masing-masing.', [
    { title: 'Tertunggak (' + overdue.length + ' keseluruhan)', tasks: overdue.slice(0, 6), includeRecipient: true },
    { title: 'Aktif (' + active.length + ' keseluruhan)', tasks: active.slice(0, 6), includeRecipient: true }
  ], 'Ujian dihantar kepada ' + to + '. Trigger harian 8:30 pagi (Ahad–Khamis) akan menghantar secara automatik.',
  taskMailCalendarHtml_(readTaskMailCalendar_(todayKey), [to]));
  sendModuleMail_({ to: to, subject: '[GGN] UJIAN · Digest Tugasan Harian · ' + todayKey, htmlBody: html, inlineImages: moduleMailInlineImages_() });
  writeAudit_(ss, 'Digest', todayKey, 'TEST_SENT', '', '', context.identity, { to: to });
  return response_({ sent: true, to: to, from: MODULE_MAIL_FROM_ });
}

function HEALTH_LABEL_FOR_DIGEST_(health) {
  const labels = { ON_TRACK: 'mengikut jadual', DUE_SOON: 'hampir tamat', DUE_TODAY: 'tamat hari ini', OVERDUE: 'lewat', NO_DEADLINE: 'tiada tarikh' };
  return labels[health] || health;
}



/* ------------------------------------------------------------------ *
 * Chart node administration (parent, order, add, remove)
 * ------------------------------------------------------------------ */

function nodeSheetRows_(ss) {
  const sheet = ss.getSheetByName('OrgNodes');
  return readTable_(sheet).map(function(record, index) { return { record: record, row: index + 2 }; });
}

function assertNoNodeCycle_(nodes, nodeId, parentNodeId) {
  let cursor = clean_(parentNodeId);
  let guard = 0;
  while (cursor && guard < 50) {
    if (cursor === clean_(nodeId)) throw new Error('Hubungan ini akan membentuk kitaran (cycle) dalam carta.');
    const parent = orgFind_(nodes, 'nodeId', cursor);
    if (!parent) break;
    cursor = clean_(parent.parentNodeId);
    guard += 1;
  }
}

function saveOrgNode(payload) {
  const context = orgIdentity_();
  assertOrgAdmin_(context);
  const ss = context.ss;
  assertOrgReady_(ss);
  payload = payload || {};
  const lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    const departments = readOrgTable_(ss, 'Departments');
    const positions = readOrgTable_(ss, 'Positions');
    const nodes = readOrgTable_(ss, 'OrgNodes');
    const department = orgFind_(departments, 'departmentId', required_(payload.departmentId, 'departmentId'));
    if (!department) throw new Error('Jabatan tidak dijumpai.');
    const position = orgFind_(positions, 'positionId', required_(payload.positionId, 'positionId'));
    if (!position) throw new Error('Jawatan tidak dijumpai.');
    const parentNodeId = clean_(payload.parentNodeId);
    if (parentNodeId) {
      const parent = orgFind_(nodes, 'nodeId', parentNodeId);
      if (!parent) throw new Error('Nod induk tidak dijumpai.');
      if (clean_(parent.departmentId) !== clean_(department.departmentId)) throw new Error('Nod induk mesti dalam jabatan yang sama.');
    }
    const order = payload.displayOrder === undefined || clean_(payload.displayOrder) === '' ? 1 : Number(payload.displayOrder);
    if (isNaN(order)) throw new Error('Susunan mesti nombor.');
    const isActive = payload.isActive === undefined ? true : boolean_(payload.isActive, 'isActive');

    if (payload.nodeId) {
      const rows = nodeSheetRows_(ss);
      const target = rows.filter(function(entry) { return clean_(entry.record.nodeId) === clean_(payload.nodeId); })[0];
      if (!target) throw new Error('Nod tidak dijumpai.');
      assertNoNodeCycle_(nodes, payload.nodeId, parentNodeId);
      const children = nodes.filter(function(node) { return clean_(node.parentNodeId) === clean_(payload.nodeId); });
      if (children.length && clean_(target.record.departmentId) !== clean_(department.departmentId)) {
        throw new Error('Nod yang mempunyai anak tidak boleh dipindah ke jabatan lain.');
      }
      const duplicate = nodes.filter(function(node) {
        return clean_(node.nodeId) !== clean_(payload.nodeId) &&
          clean_(node.departmentId) === clean_(department.departmentId) && clean_(node.positionId) === clean_(position.positionId);
      })[0];
      if (duplicate) throw new Error('Jawatan ini sudah ada dalam carta jabatan tersebut.');
      const updated = Object.assign({}, target.record, {
        departmentId: department.departmentId, positionId: position.positionId,
        parentNodeId: parentNodeId, displayOrder: order, isActive: isActive, updatedAt: now_()
      });
      orgReplace_(ss, 'OrgNodes', target.row, updated);
      writeAudit_(ss, 'OrgNode', updated.nodeId, 'UPDATED', '', '', context.identity, {
        before: { parentNodeId: target.record.parentNodeId, displayOrder: target.record.displayOrder, isActive: target.record.isActive },
        after: { parentNodeId: updated.parentNodeId, displayOrder: updated.displayOrder, isActive: updated.isActive }
      });
      return response_({ node: updated });
    }

    const duplicateNew = nodes.filter(function(node) {
      return clean_(node.departmentId) === clean_(department.departmentId) && clean_(node.positionId) === clean_(position.positionId);
    })[0];
    if (duplicateNew) throw new Error('Jawatan ini sudah ada dalam carta jabatan tersebut.');
    const record = {
      nodeId: newId_('NODE'), departmentId: department.departmentId, positionId: position.positionId,
      parentNodeId: parentNodeId, displayOrder: order, isActive: isActive, createdAt: now_(), updatedAt: now_()
    };
    orgAppend_(ss, 'OrgNodes', record);
    writeAudit_(ss, 'OrgNode', record.nodeId, 'CREATED', '', 1, context.identity, {
      departmentCode: department.departmentCode, positionCode: position.positionCode, parentNodeId: parentNodeId
    });
    return response_({ node: record });
  } finally {
    lock.releaseLock();
  }
}

function deleteOrgNode(nodeId) {
  const context = orgIdentity_();
  assertOrgAdmin_(context);
  const ss = context.ss;
  assertOrgReady_(ss);
  const lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    const rows = nodeSheetRows_(ss);
    const target = rows.filter(function(entry) { return clean_(entry.record.nodeId) === clean_(nodeId); })[0];
    if (!target) throw new Error('Nod tidak dijumpai.');
    const children = readOrgTable_(ss, 'OrgNodes').filter(function(node) { return clean_(node.parentNodeId) === clean_(nodeId); });
    if (children.length) throw new Error('Nod ini mempunyai ' + children.length + ' anak. Pindahkan anak terlebih dahulu.');
    ss.getSheetByName('OrgNodes').deleteRow(target.row);
    writeAudit_(ss, 'OrgNode', nodeId, 'DELETED', '', '', context.identity, { positionId: target.record.positionId, departmentId: target.record.departmentId });
    return response_({ removed: true });
  } finally {
    lock.releaseLock();
  }
}

/* ------------------------------------------------------------------ *
 * Position administration (create / rename / deactivate / delete)
 * ------------------------------------------------------------------ */

function assertOrgAdmin_(context) {
  if (context.role !== 'PPS_ADMIN') throw new Error('Hanya PPS Admin boleh mengurus jawatan.');
}

function positionSheetRows_(ss) {
  const sheet = ss.getSheetByName('Positions');
  return readTable_(sheet).map(function(record, index) { return { record: record, row: index + 2 }; });
}

function createPosition(payload) {
  const context = orgIdentity_();
  assertOrgAdmin_(context);
  const ss = context.ss;
  assertOrgReady_(ss);
  payload = payload || {};
  const lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    const code = clean_(payload.positionCode).toUpperCase().replace(/[^A-Z0-9_]/g, '_');
    if (!code) throw new Error('Kod jawatan diperlukan (huruf, nombor, garis bawah).');
    if (orgFind_(readOrgTable_(ss, 'Positions'), 'positionCode', code)) throw new Error('Kod jawatan "' + code + '" sudah wujud.');
    const now = now_();
    const record = {
      positionId: newId_('POSITION'), positionCode: code,
      titleMY: required_(payload.titleMY, 'titleMY'), titleEN: clean_(payload.titleEN),
      description: clean_(payload.description), isActive: true, createdAt: now, updatedAt: now
    };
    orgAppend_(ss, 'Positions', record);
    writeAudit_(ss, 'Position', record.positionId, 'CREATED', '', 1, context.identity, { code: code, titleMY: record.titleMY });
    return response_({ position: record });
  } finally {
    lock.releaseLock();
  }
}

function updatePosition(payload) {
  const context = orgIdentity_();
  assertOrgAdmin_(context);
  const ss = context.ss;
  assertOrgReady_(ss);
  payload = payload || {};
  const lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    const rows = positionSheetRows_(ss);
    const target = rows.filter(function(entry) { return clean_(entry.record.positionId) === clean_(payload.positionId); })[0];
    if (!target) throw new Error('Jawatan tidak dijumpai.');
    const nextActive = payload.isActive === undefined ? isActiveRow_(target.record) : boolean_(payload.isActive, 'isActive');
    if (!nextActive && isActiveRow_(target.record)) {
      const appointments = readOrgTable_(ss, 'Appointments').filter(function(appointment) {
        return clean_(appointment.positionId) === clean_(target.record.positionId) && isActiveRow_(appointment);
      });
      if (appointments.length) throw new Error('Tidak boleh nyahaktif: masih ada ' + appointments.length + ' lantikan aktif bagi jawatan ini.');
    }
    const updated = Object.assign({}, target.record, {
      titleMY: payload.titleMY === undefined ? target.record.titleMY : required_(payload.titleMY, 'titleMY'),
      titleEN: payload.titleEN === undefined ? target.record.titleEN : clean_(payload.titleEN),
      description: payload.description === undefined ? target.record.description : clean_(payload.description),
      isActive: nextActive, updatedAt: now_()
    });
    orgReplace_(ss, 'Positions', target.row, updated);
    writeAudit_(ss, 'Position', updated.positionId, 'UPDATED', '', '', context.identity, {
      before: { titleMY: target.record.titleMY, titleEN: target.record.titleEN, isActive: target.record.isActive },
      after: { titleMY: updated.titleMY, titleEN: updated.titleEN, isActive: updated.isActive }
    });
    return response_({ position: updated });
  } finally {
    lock.releaseLock();
  }
}

/** Deletes a position only when nothing references it (no nodes, no appointments). */
function deletePosition(positionId) {
  const context = orgIdentity_();
  assertOrgAdmin_(context);
  const ss = context.ss;
  assertOrgReady_(ss);
  const lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    const rows = positionSheetRows_(ss);
    const target = rows.filter(function(entry) { return clean_(entry.record.positionId) === clean_(positionId); })[0];
    if (!target) throw new Error('Jawatan tidak dijumpai.');
    const nodeCount = readOrgTable_(ss, 'OrgNodes').filter(function(node) { return clean_(node.positionId) === clean_(positionId); }).length;
    const appointmentCount = readOrgTable_(ss, 'Appointments').filter(function(appointment) { return clean_(appointment.positionId) === clean_(positionId); }).length;
    if (nodeCount || appointmentCount) {
      throw new Error('Jawatan masih digunakan (' + nodeCount + ' nod carta, ' + appointmentCount + ' lantikan). Nyahaktifkan sahaja.');
    }
    ss.getSheetByName('Positions').deleteRow(target.row);
    writeAudit_(ss, 'Position', positionId, 'DELETED', '', '', context.identity, { code: target.record.positionCode, titleMY: target.record.titleMY });
    return response_({ removed: true });
  } finally {
    lock.releaseLock();
  }
}

/** Health check for the attachment folder; admin only, read-only. */
function checkAttachmentStorage() {
  const context = orgIdentity_();
  if (context.role !== 'PPS_ADMIN') throw new Error('Hanya PPS Admin boleh menyemak storan lampiran.');
  try {
    const root = DriveApp.getFolderById(DRIVE_ATTACHMENT_ROOT_ID_);
    return response_({
      ok: true, folderName: root.getName(), folderUrl: root.getUrl(),
      subFolders: root.getFolders().hasNext() ? 'ada' : 'kosong',
      reader: PPS_ATTACHMENT_READER_
    });
  } catch (error) {
    return { ok: false, error: String(error && error.message || error) };
  }
}

function uploadTaskAttachment(payload) {
  const context = orgIdentity_();
  const ss = context.ss;
  assertOrgReady_(ss);
  payload = payload || {};
  const taskId = required_(payload.taskId, 'taskId');
  const tasks = loadOperationalTasks_(ss);
  const task = orgFind_(tasks, 'taskId', taskId);
  if (!task) throw new Error('Tugasan tidak dijumpai.');
  const view = taskView_(task, { email: context.identity.email }, {});
  assertTaskParticipant_(view, context);
  if (clean_(task.recordState) === 'CANCELLED') throw new Error('Tugasan dibatalkan; lampiran tidak diterima.');

  const data = clean_(payload.dataBase64);
  if (!data) throw new Error('Tiada fail diterima.');
  if (data.length > ATTACHMENT_MAX_BYTES_ * 1.4) throw new Error('Saiz fail melebihi had 6 MB.');
  const fileName = required_(payload.fileName, 'fileName').slice(0, 180);
  const mimeType = clean_(payload.mimeType) || 'application/octet-stream';
  const bytes = Utilities.base64Decode(data);

  const folder = taskAttachmentFolder_(task.taskCode, true);
  const file = folder.createFile(Utilities.newBlob(bytes, mimeType, fileName));
  file.setDescription('GGN ' + task.taskCode + ' · dimuat naik oleh ' + context.identity.email + ' pada ' + now_());
  shareWithTaskAudience_(file, view);
  writeAudit_(ss, 'OperationalTask', taskId, 'ATTACHMENT_ADDED', '', '', context.identity, {
    fileId: file.getId(), fileName: fileName, size: bytes.length
  });
  return response_({
    attachment: {
      fileId: file.getId(), fileName: file.getName(), mimeType: mimeType,
      url: file.getUrl(), size: bytes.length, uploadedBy: context.identity.email, uploadedAt: now_()
    }
  });
}

function getTaskAttachments(taskId) {
  const context = orgIdentity_();
  const ss = context.ss;
  assertOrgReady_(ss);
  const task = orgFind_(loadOperationalTasks_(ss), 'taskId', required_(taskId, 'taskId'));
  if (!task) throw new Error('Tugasan tidak dijumpai.');
  const view = taskView_(task, { email: context.identity.email }, {});
  assertTaskParticipant_(view, context);
  const folder = taskAttachmentFolder_(task.taskCode, false);
  if (!folder) return response_({ attachments: [] });
  const files = folder.getFiles();
  const attachments = [];
  while (files.hasNext() && attachments.length < 100) {
    const file = files.next();
    attachments.push({
      fileId: file.getId(), fileName: file.getName(), mimeType: file.getMimeType(),
      url: file.getUrl(), size: file.getSize(), uploadedAt: file.getDateCreated().toISOString()
    });
  }
  attachments.sort(function(a, b) { return new Date(b.uploadedAt) - new Date(a.uploadedAt); });
  return response_({ attachments: attachments, folderUrl: folder.getUrl() });
}

function deleteTaskAttachment(taskId, fileId) {
  const context = orgIdentity_();
  const ss = context.ss;
  assertOrgReady_(ss);
  const task = orgFind_(loadOperationalTasks_(ss), 'taskId', required_(taskId, 'taskId'));
  if (!task) throw new Error('Tugasan tidak dijumpai.');
  const view = taskView_(task, { email: context.identity.email }, {});
  const canDelete = view.isIssuer || context.role === 'PPS_ADMIN';
  if (!canDelete) throw new Error('Hanya pemberi arahan atau PPS Admin boleh memadam lampiran.');
  const file = DriveApp.getFileById(required_(fileId, 'fileId'));
  file.setTrashed(true);
  writeAudit_(ss, 'OperationalTask', taskId, 'ATTACHMENT_REMOVED', '', '', context.identity, { fileId: fileId });
  return response_({ removed: true });
}

function getOrganisationalNotifications() {
  const context = orgIdentity_();
  const ss = context.ss;
  if (!ss.getSheetByName('OpNotifications')) return response_({ notifications: [], unread: 0 });
  const notifications = readOrgTable_(ss, 'OpNotifications')
    .filter(function(notification) { return clean_(notification.recipientUserId).toLowerCase() === context.identity.email; })
    .sort(function(a, b) { return new Date(b.createdAt) - new Date(a.createdAt); })
    .slice(0, 50);
  return response_({
    unread: notifications.filter(function(notification) { return String(notification.isRead).toLowerCase() !== 'true'; }).length,
    notifications: notifications.map(function(notification) {
      return {
        notificationId: notification.notificationId, taskId: notification.taskId, eventType: notification.eventType,
        title: notification.title, message: notification.message,
        isRead: String(notification.isRead).toLowerCase() === 'true', createdAt: notification.createdAt
      };
    })
  });
}

function markOrganisationalNotificationsRead(notificationIds) {
  const context = orgIdentity_();
  const ss = context.ss;
  const sheet = ss.getSheetByName('OpNotifications');
  if (!sheet) return response_({ updated: 0 });
  const ids = (notificationIds || []).map(clean_);
  const markAll = ids.length === 0 || ids.indexOf('ALL') !== -1;
  const rows = readTable_(sheet).map(function(record, index) { return { record: record, row: index + 2 }; });
  let updated = 0;
  rows.forEach(function(entry) {
    if (clean_(entry.record.recipientUserId).toLowerCase() !== context.identity.email) return;
    if (!markAll && ids.indexOf(clean_(entry.record.notificationId)) === -1) return;
    if (String(entry.record.isRead).toLowerCase() === 'true') return;
    orgReplace_(ss, 'OpNotifications', entry.row, Object.assign({}, entry.record, { isRead: true, readAt: now_() }));
    updated += 1;
  });
  return response_({ updated: updated });
}
