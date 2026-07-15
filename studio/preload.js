const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('api', {
  igCheckLogin: () => ipcRenderer.invoke('ig:check-login'),
  igLogin: () => ipcRenderer.invoke('ig:login'),
  igSearch: (type, query) => ipcRenderer.invoke('ig:search', { type, query }),
  igPostDetail: (shortcode) => ipcRenderer.invoke('ig:post-detail', shortcode),
  igDownloadImage: (url) => ipcRenderer.invoke('ig:download-image', url),
  onDownloadProgress: (callback) => {
    const handler = (event, progress) => callback(progress);
    ipcRenderer.on('download:progress', handler);
    return () => ipcRenderer.removeListener('download:progress', handler);
  },
  igListArchive: () => ipcRenderer.invoke('ig:list-archive'),
  igPickImages: () => ipcRenderer.invoke('ig:pick-images'),
  getTokenStatus: () => ipcRenderer.invoke('settings:get-token-status'),
  setToken: (token) => ipcRenderer.invoke('settings:set-token', token),
  saveWork: (payload) => ipcRenderer.invoke('work:save', payload),
  loadWork: () => ipcRenderer.invoke('work:load'),
  clearWork: () => ipcRenderer.invoke('work:clear'),
  libraryList: () => ipcRenderer.invoke('library:list'),
  librarySave: (entry) => ipcRenderer.invoke('library:save', entry),
  libraryDelete: (id) => ipcRenderer.invoke('library:delete', id),
  analyzeCardNews: (images, caption) => ipcRenderer.invoke('analyze:cardnews', { images, caption }),
  generateCardNews: (params) => ipcRenderer.invoke('creator:generate', params),
  regenerateCardPage: (params) => ipcRenderer.invoke('creator:regenerate-page', params),
  exportZip: (params) => ipcRenderer.invoke('export:zip', params),
  exportPdf: (params) => ipcRenderer.invoke('export:pdf', params),
  onExportProgress: (callback) => {
    const handler = (event, progress) => callback(progress);
    ipcRenderer.on('export:progress', handler);
    return () => ipcRenderer.removeListener('export:progress', handler);
  },
  regenerateBackground: (params) => ipcRenderer.invoke('creator:regenerate-background', params),
  editCardPage: (params) => ipcRenderer.invoke('creator:edit-page', params),
});
