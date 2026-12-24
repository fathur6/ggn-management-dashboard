'use strict';

// Static checks for the read-only GGN Leave Tracking calendar embed integration.
// Run: node scripts/check-leave-calendar-embed.js

const fs = require('fs');
const path = require('path');

const root = path.resolve(__dirname, '..');
const code = fs.readFileSync(path.join(root, 'Code.gs'), 'utf8');
const index = fs.readFileSync(path.join(root, 'index.html'), 'utf8');

const checks = [];
function check(name, condition) {
  checks.push({ name, ok: !!condition });
}

check('server reads private Script Property LEAVE_CALENDAR_EMBED_URL',
  /getScriptProperties\(\)\.getProperty\('LEAVE_CALENDAR_EMBED_URL'\)/.test(code));
check('server exposes getLeaveCalendarEmbedUrl()',
  /function getLeaveCalendarEmbedUrl\(\)/.test(code));
check('client fetches embed URL from server config',
  /callServer\("getLeaveCalendarEmbedUrl"\)/.test(index));
check('iframe has id ggn-leave-calendar-frame',
  /id="ggn-leave-calendar-frame"/.test(index));
check('iframe has descriptive title',
  /title="Kalendar Cuti PPS"/.test(index));
check('iframe uses lazy loading and safe referrer policy',
  /loading="lazy"/.test(index) && /referrerPolicy="strict-origin-when-cross-origin"/.test(index));
check('fallback new-tab link uses configured URL',
  /Buka Kalendar Cuti dalam tab baharu/.test(index) && /href=\{leaveCalendarUrl\}/.test(index));
check('auto-height message listener clamps 320..1400 and scales iframe to fill card',
  /ggn-leave-calendar-height/.test(index) && /Math\.max\(320, Math\.min\(1400/.test(index) && /leaveEmbedScale/.test(index) && /width > 1280/.test(index));
check('no hardcoded Leave Tracking embed URL/ID in source',
  !/script\.google\.com\/macros\/s\/AKfycb[A-Za-z0-9_-]+\/exec\?embed=calendar/.test(code + '\n' + index) &&
  !/AKfycbzVYUy8GYxQT4dfKbwrzo8E4BuqKKhuYJdpyjrcfH7Xk6Wa6gUfM86v8ICJ2S0xF28Uow/.test(code + '\n' + index));
check('no literal embed=calendar production URL in source',
  !/https:\/\/script\.google\.com\/macros\/s\/[A-Za-z0-9_-]{20,}\/exec/.test(code + '\n' + index));
check('scripts folder ignored by clasp push',
  fs.readFileSync(path.join(root, '.claspignore'), 'utf8').split(/\r?\n/).map(function (line) { return line.trim(); }).indexOf('scripts/**') !== -1);

checks.forEach(function (item) {
  console.log((item.ok ? 'PASS' : 'FAIL') + ' - ' + item.name);
});
const failed = checks.filter(function (item) { return !item.ok; });
if (failed.length) {
  console.error(failed.length + ' static check(s) failed');
  process.exit(1);
}
console.log('All ' + checks.length + ' Leave Calendar embed static checks passed.');
