'use strict';

// Static checks for the read-only GGN Leave Tracking calendar embed integration.
// Run: node scripts/check-leave-calendar-embed.js

const fs = require('fs');
const path = require('path');

const root = path.resolve(__dirname, '..');
const code = fs.readFileSync(path.join(root, 'Code.gs'), 'utf8');
const index = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
const board = fs.readFileSync(path.join(root, 'board.html'), 'utf8');

const checks = [];
function check(name, condition) {
  checks.push({ name, ok: !!condition });
}

check('server reads private Script Property LEAVE_CALENDAR_EMBED_URL',
  /getScriptProperties\(\)\.getProperty\('LEAVE_CALENDAR_EMBED_URL'\)/.test(code));
check('server exposes getLeaveCalendarEmbedUrl()',
  /function getLeaveCalendarEmbedUrl\(\)/.test(code));
['index.html', 'board.html'].forEach(function (name) {
  const html = name === 'index.html' ? index : board;
  check(name + ': client fetches embed URL from server config', /callServer\("getLeaveCalendarEmbedUrl"\)/.test(html));
  check(name + ': iframe has id ggn-leave-calendar-frame', /id="ggn-leave-calendar-frame"/.test(html));
  check(name + ': iframe has descriptive title', /title="Kalendar Cuti PPS"/.test(html));
  check(name + ': iframe uses lazy loading and safe referrer policy', /loading="lazy"/.test(html) && /referrerPolicy="strict-origin-when-cross-origin"/.test(html));
  check(name + ': fallback new-tab link uses configured URL', /Buka Kalendar Cuti dalam tab baharu/.test(html) && /href=\{leaveCalendarUrl\}/.test(html));
  check(name + ': auto-height clamp + fill-card scale', /ggn-leave-calendar-height/.test(html) && /Math\.max\(320, Math\.min\(1400/.test(html) && /leaveEmbedScale/.test(html) && /width > 1280/.test(html));
  check(name + ': keeps calendar iframe mounted instead of auto-hiding it on a nested-frame timeout', !/leaveFailed/.test(html) && !/startLeaveLoadWatch/.test(html) && /id="ggn-leave-calendar-frame"/.test(html));
  check(name + ': offers manual reload and optional cookie/troubleshooting help', /retryLeaveEmbed/.test(html) && /leaveFrameNonce/.test(html) && /Bantuan paparan/.test(html) && /chrome:\/\/settings\/content\/cookies/.test(html) && /Buka \/ Salin URL Tetapan/.test(html));
});
check('no hardcoded Leave Tracking embed URL/ID in source',
  !/script\.google\.com\/macros\/s\/AKfycb[A-Za-z0-9_-]+\/exec\?embed=calendar/.test(code + '\n' + index + '\n' + board) &&
  !/AKfycbzVYUy8GYxQT4dfKbwrzo8E4BuqKKhuYJdpyjrcfH7Xk6Wa6gUfM86v8ICJ2S0xF28Uow/.test(code + '\n' + index + '\n' + board));
check('no literal embed=calendar production URL in source',
  !/https:\/\/script\.google\.com\/macros\/s\/[A-Za-z0-9_-]{20,}\/exec/.test(code + '\n' + index + '\n' + board));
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
