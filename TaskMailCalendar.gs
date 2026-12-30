const TASK_MAIL_CALENDAR_COLOURS_ = {
  amber: ['#fbf3dd', '#e7c374', '#644306'],
  rose: ['#fceef1', '#efb1be', '#8f2338'],
  orange: ['#fff0e5', '#ebb980', '#793400'],
  violet: ['#f1effb', '#c6b9ec', '#463284'],
  cobalt: ['#eef2ff', '#bbc9f0', '#213183'],
  mint: ['#e8f6f1', '#9ed3bf', '#185747'],
  slate: ['#eff3f6', '#cdd8e2', '#30465a']
};

function taskMailAddress_(value) {
  const email = clean_(value).toLowerCase();
  return /^[a-z0-9.!#$%&'*+/=?^_`{|}~-]+@unisza\.edu\.my$/.test(email) ? email : '';
}

function readTaskMailCalendar_(todayKey) {
  const id = clean_(PropertiesService.getScriptProperties().getProperty('TASK_MAIL_CALENDAR_SPREADSHEET_ID'));
  if (!id) return null;
  try {
    const cell = SpreadsheetApp.openById(id).getSheetByName('TaskMailCalendar').getRange('A1');
    const snapshot = JSON.parse(cell.getValue());
    const age = Date.now() - Date.parse(snapshot.generatedAt);
    if (snapshot.version !== 1 || snapshot.month !== todayKey.slice(0, 7) ||
        !Number.isFinite(age) || age < 0 || age > 2 * 60 * 60 * 1000 ||
        !Array.isArray(snapshot.events) || !Array.isArray(snapshot.viewerEmails) || !Array.isArray(snapshot.memberEmails)) {
      throw new Error('Invalid or stale snapshot.');
    }
    return snapshot;
  } catch (error) {
    console.warn('Task mail calendar snapshot unavailable.');
    return null;
  }
}

function deanReportCc_(calendar, to) {
  if (!calendar) return [];
  const excluded = new Set(to.map(taskMailAddress_).concat([MODULE_MAIL_FROM_, '']));
  return Array.from(new Set(calendar.memberEmails.map(taskMailAddress_)))
    .filter(function (email) { return !excluded.has(email); }).sort();
}

function taskMailCalendarHtml_(calendar, recipients) {
  const url = configuredLeaveCalendarUrl_();
  const button = url ? '<p style="margin:12px 0;"><a href="' + emailEscapeAttr_(url) +
    '" style="display:inline-block;background:#2856d7;color:#fff;padding:9px 12px;border-radius:6px;text-decoration:none;font-weight:bold;">Buka Kalendar Cuti PPS</a></p>' : '';
  const allowed = new Set(calendar ? calendar.viewerEmails.map(taskMailAddress_).filter(Boolean) : []);
  const heading = '<h2 style="margin:24px 0 8px;font-size:18px;color:#15223a;">Kalendar Cuti PPS';
  if (!calendar || !recipients.length || !recipients.every(function (email) { return allowed.has(taskMailAddress_(email)); })) {
    return heading + '</h2><p style="font-size:12px;color:#475569;">Semak paparan terkini melalui aplikasi menggunakan akaun UniSZA yang dibenarkan.</p>' + button;
  }

  const monthNames = ['Januari', 'Februari', 'Mac', 'April', 'Mei', 'Jun', 'Julai', 'Ogos', 'September', 'Oktober', 'November', 'Disember'];
  const year = Number(calendar.month.slice(0, 4));
  const month = Number(calendar.month.slice(5, 7));
  const weekday = new Date(Date.UTC(year, month - 1, 1)).getUTCDay();
  const lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const days = new Map();
  const legend = new Map();
  calendar.events.forEach(function (event) {
    if (!event || !clean_(event.name) || !Array.isArray(event.dates)) return;
    const label = clean_(event.label) || 'Cuti';
    const colours = Object.prototype.hasOwnProperty.call(TASK_MAIL_CALENDAR_COLOURS_, event.colour)
      ? TASK_MAIL_CALENDAR_COLOURS_[event.colour] : TASK_MAIL_CALENDAR_COLOURS_.slate;
    event.dates.forEach(function (date) {
      if (typeof date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(date) || date.slice(0, 7) !== calendar.month) return;
      const day = Number(date.slice(8));
      if (day < 1 || day > lastDay) return;
      if (!days.has(day)) days.set(day, []);
      days.get(day).push({ text: clean_(event.name) + ' · ' + label, colours: colours });
      legend.set(label, colours);
    });
  });
  const chip = function (text, colours) {
    return '<div style="margin-top:3px;padding:3px;border:1px solid ' + colours[1] +
      ';border-radius:4px;background:' + colours[0] + ';color:' + colours[2] +
      ';font-size:11px;line-height:1.3;overflow-wrap:anywhere;">' + escapeHtml_(text) + '</div>';
  };
  const headers = ['Ahd', 'Isn', 'Sel', 'Rab', 'Kha', 'Jum', 'Sab'].map(function (label) {
    return '<th scope="col" style="width:14.28%;padding:4px 1px;font-size:11px;color:#44576a;">' + label + '</th>';
  }).join('');
  const rows = [];
  for (let start = 1 - weekday; start <= lastDay; start += 7) {
    const cells = [];
    for (let day = start; day < start + 7; day++) {
      if (day < 1 || day > lastDay) { cells.push('<td></td>'); continue; }
      const entries = days.get(day) || [];
      const count = entries.length ? '<td align="right"><span style="display:inline-block;background:#15223a;color:#fff;border-radius:10px;padding:1px 4px;font-size:10px;">' + entries.length + '</span></td>' : '';
      cells.push('<td valign="top" style="height:54px;padding:4px;border:1px solid #d9e2ea;border-radius:7px;background:#fff;">' +
        '<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td><strong style="font-size:13px;color:#15223a;">' +
        day + '</strong></td>' + count + '</tr></table>' +
        entries.map(function (entry) { return chip(entry.text, entry.colours); }).join('') + '</td>');
    }
    rows.push('<tr>' + cells.join('') + '</tr>');
  }
  const details = Array.from(days.keys()).sort(function (a, b) { return a - b; }).map(function (day) {
    return '<li>' + day + ' ' + monthNames[month - 1] + ' · ' +
      days.get(day).map(function (entry) { return escapeHtml_(entry.text); }).join('; ') + '</li>';
  }).join('');
  return heading + ' · ' + monthNames[month - 1] + ' ' + year + '</h2>' +
    '<p style="font-size:12px;color:#475569;">Rekod disahkan · dikemas kini ' +
    Utilities.formatDate(new Date(calendar.generatedAt), 'Asia/Kuala_Lumpur', 'dd/MM/yyyy HH:mm') + ' MYT</p>' +
    '<table width="100%" cellspacing="3" cellpadding="0" style="table-layout:fixed;border-top:1px solid #d9e2ea;">' +
    '<thead><tr>' + headers + '</tr></thead><tbody>' + rows.join('') + '</tbody></table>' +
    (details ? '<p style="margin:12px 0 0;font-size:12px;"><strong>Petunjuk</strong></p>' +
      Array.from(legend, function (item) { return '<span style="display:inline-block;margin-right:6px;">' + chip(item[0], item[1]) + '</span>'; }).join('') +
      '<h3 style="font-size:14px;">Ringkasan mengikut tarikh</h3><ul style="font-size:12px;line-height:1.6;">' + details + '</ul>'
      : '<p style="font-size:12px;">Tiada rekod cuti yang disahkan untuk bulan ini.</p>') + button;
}
