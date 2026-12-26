'use strict';
const { contextBridge, ipcRenderer, webUtils } = require('electron');
const call = (n) => (...a) => ipcRenderer.invoke(n, ...a);
contextBridge.exposeInMainWorld('diablo', {
  state: call('state'), chooseReceive: call('chooseReceive'), openReceive: call('openReceive'), showItem: call('showItem'),
  setAutoStart: call('setAutoStart'), setSort: call('setSort'), pair: call('pair'), removePhone: call('removePhone'),
  check: call('check'), sendAll: call('sendAll'), setExplorer: call('setExplorer'), setClip: call('setClip'), diagnose: call('diagnose'), allowFirewall: call('allowFirewall'), speedTest: call('speedTest'), checkUpdate: call('checkUpdate'), openInstaller: call('openInstaller'), installUpdate: call('installUpdate'), pairStart: call('pairStart'), pairStop: call('pairStop'), requestKeys: call('requestKeys'), clearKeys: call('clearKeys'), command: call('command'), chat: call('chat'), snap: call('snap'), change: call('change'), sendClipboard: call('sendClipboard'), ring: call('ring'), pickAndSend: call('pickAndSend'), pickFolderAndSend: call('pickFolderAndSend'),
  searchFiles: call('searchFiles'), thumb: call('thumb'), openRemote: call('openRemote'), downloadFolder: call('downloadFolder'), cancelFolder: call('cancelFolder'), presenceNow: call('presenceNow'), reindex: call('reindex'), openPath: call('openPath'), protection: call('protection'), setTidy: call('setTidy'), quietAll: call('quietAll'), clipList: call('clipList'), clipCopy: call('clipCopy'), setClipShare: call('setClipShare'), setNick: call('setNick'), setMyName: call('setMyName'), setNightShift: call('setNightShift'), engineOverview: call('engineOverview'), engineInstall: call('engineInstall'), engineGetModel: call('engineGetModel'), engineCancel: call('engineCancel'), engineRemoveModel: call('engineRemoveModel'), runNightShift: call('runNightShift'), setPhoneCmds: call('setPhoneCmds'), setRemoteOn: call('setRemoteOn'), chatsLoad: call('chatsLoad'), chatsSave: call('chatsSave'), chatsNew: call('chatsNew'), chatsOpen: call('chatsOpen'), chatsDelete: call('chatsDelete'), phoneGuard: call('phoneGuard'), setReport: call('setReport'), runNight: call('runNight'),
  sendPaths: call('sendPaths'), browse: call('browse'), download: call('download'), addRoot: call('addRoot'), removeRoot: call('removeRoot'),
  pathOf: (f) => webUtils.getPathForFile(f),
  onBusy: (cb) => ipcRenderer.on('busy', (e, b) => cb(b)),
  onGotoChat: (cb) => ipcRenderer.on('goto-chat', () => cb()),
  onSendTo: (cb) => ipcRenderer.on('sendto', (e, f) => cb(f)),
  onPresence: (cb) => ipcRenderer.on('presence', (e, x) => cb(x)),
  onFolderProgress: (cb) => ipcRenderer.on('folderProgress', (e, x) => cb(x)),
  activityClear: call('activityClear'), builderView: call('builderView'), builderModel: call('builderModel'), builderDisconnect: call('builderDisconnect'), builderNew: call('builderNew'), builderChange: call('builderChange'), builderSelf: call('builderSelf'), builderAdvance: call('builderAdvance'), builderAdvanceAll: call('builderAdvanceAll'), builderStop: call('builderStop'), builderMerge: call('builderMerge'), builderPublish: call('builderPublish'), onBuilderStatus: (cb) => ipcRenderer.on('builderStatus', (e, t) => cb(t)), dailySeen: call('dailySeen'), meterGet: call('meterGet'), meterPlan: call('meterPlan'), meterIcon: call('meterIcon'),
  onRecent: (cb) => ipcRenderer.on('recent', () => cb()),
});
