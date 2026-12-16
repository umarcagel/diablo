'use strict';
// A plain-words look at this PC's protection. Windows only; reads settings, changes nothing.
const SCRIPT = `$ErrorActionPreference='SilentlyContinue';
$d=Get-MpComputerStatus; $f=Get-NetFirewallProfile; $s=(Get-CimInstance Win32_StartupCommand | Measure-Object).Count; $c=Get-PSDrive C;
[pscustomobject]@{ av=$d.AntivirusEnabled; rt=$d.RealTimeProtectionEnabled; sig=if($d.AntivirusSignatureLastUpdated){[int]((Get-Date)-$d.AntivirusSignatureLastUpdated).TotalDays}else{-1}; fw=@($f | ForEach-Object { [pscustomobject]@{n=$_.Name;e=[bool]$_.Enabled} }); startup=$s; freeGb=[math]::Round($c.Free/1GB,1) } | ConvertTo-Json -Compress`;

/** raw json from the script -> rows [{ id, ok, label, hint }] */
function summarize(j) {
  if (!j) return [{ id: 'na', ok: false, label: 'Could not read the protection settings', hint: 'Windows did not answer. Try again, or open Windows Security yourself.' }];
  const rows = [];
  rows.push(j.av === true && j.rt === true ? { id: 'av', ok: true, label: 'Windows Defender is on', hint: 'Real-time protection is running.' }
    : j.av === null || j.av === undefined ? { id: 'av', ok: false, label: 'No Defender information', hint: 'Another antivirus may be in charge. Check that one is running.' }
    : { id: 'av', ok: false, label: 'Windows Defender protection is off', hint: 'Open Windows Security › Virus & threat protection and switch real-time protection on.' });
  if (typeof j.sig === 'number' && j.sig >= 0) rows.push(j.sig <= 7 ? { id: 'sig', ok: true, label: 'Virus definitions are fresh', hint: j.sig === 0 ? 'Updated today.' : 'Updated ' + j.sig + ' day(s) ago.' } : { id: 'sig', ok: false, label: 'Virus definitions are old', hint: 'Last updated ' + j.sig + ' days ago. Run Windows Update while online.' });
  const off = (j.fw || []).filter((x) => !x.e).map((x) => x.n);
  if ((j.fw || []).length) rows.push(off.length ? { id: 'fw', ok: false, label: 'Windows firewall is off for: ' + off.join(', '), hint: 'Open Windows Security › Firewall & network protection and turn it on.' } : { id: 'fw', ok: true, label: 'Windows firewall is on', hint: 'All network types are protected.' });
  if (typeof j.startup === 'number') rows.push(j.startup > 25 ? { id: 'st', ok: false, label: j.startup + ' programs start with Windows', hint: 'That many slows the PC down. Open Task Manager › Startup apps and switch off ones you do not need.' } : { id: 'st', ok: true, label: j.startup + ' programs start with Windows', hint: 'A normal number.' });
  if (typeof j.freeGb === 'number') rows.push(j.freeGb < 15 ? { id: 'disk', ok: false, label: 'Only ' + j.freeGb + ' GB free on C:', hint: 'Low space makes Windows slow and updates fail. Clear downloads and old files.' } : { id: 'disk', ok: true, label: j.freeGb + ' GB free on C:', hint: 'Enough room.' });
  return rows;
}

module.exports = { SCRIPT, summarize };
