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

function doGet() {
  const access = resolveAccess_();
  if (!access.ok) return renderAccessDenied_(access);
  return HtmlService.createTemplateFromFile('index').evaluate()
    .setTitle('Pelan Taktikal PPS')
    .addMetaTag('viewport', 'width=device-width, initial-scale=1')
    .setXFrameOptionsMode(HtmlService.XFrameOptionsMode.DEFAULT);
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
      result[name] = readTable_(ss.getSheetByName(name));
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
