'use strict';
// Safe file names for Windows (and for the phones).
const RESERVED = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(\..*)?$/i;

function safeName(n) {
  let s = String(n || '').replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_').trim().replace(/^\.+/, '').replace(/[. ]+$/, '');
  if (s.length > 120) {
    const dot = s.lastIndexOf('.');
    const ext = dot > 0 && s.length - dot <= 12 ? s.slice(dot) : '';
    s = s.slice(0, 120 - ext.length) + ext;
  }
  if (RESERVED.test(s)) s = '_' + s;
  if (/\.(part|tmp|bak)$/i.test(s)) s += '.file';
  return s || 'file';
}

function safeRel(rel) {
  return String(rel || '').split('/').filter((p) => p.trim() && p !== '.' && p !== '..').map(safeName).slice(0, 10);
}

module.exports = { safeName, safeRel };
