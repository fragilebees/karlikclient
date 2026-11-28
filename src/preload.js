'use strict';
const { contextBridge, ipcRenderer } = require('electron');

const methods = [
  'getState', 'connect', 'disconnect', 'toggle', 'importText', 'importClipboard', 'importFile', 'scanScreen', 'scanFile',
  'select', 'removeServer', 'clearConfigurations', 'renameServer', 'setServerNote', 'copyLink', 'addSubscription', 'updateSubscription',
  'updateAllSubscriptions', 'editSubscription', 'removeSubscription', 'ping', 'realDelay', 'measureSpeed', 'setSettings',
  'setRouting', 'ruleCatalog', 'refreshRuleSource', 'addCheck', 'removeCheck', 'runChecks', 'restartAsAdmin', 'clearLogs', 'openDataDir', 'minimize', 'close',
];

const api = {};
for (const m of methods) api[m] = (...args) => ipcRenderer.invoke(m, ...args);
api.on = (channel, fn) => {
  if (!['state', 'status', 'traffic', 'log', 'ping', 'check'].includes(channel)) return;
  ipcRenderer.on(channel, (_e, data) => fn(data));
};

contextBridge.exposeInMainWorld('vpn', api);
