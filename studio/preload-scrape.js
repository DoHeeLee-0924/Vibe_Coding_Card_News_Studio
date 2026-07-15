const { ipcRenderer } = require('electron');

const send = (text) => {
  if (typeof text === 'string' && text.length > 0) {
    ipcRenderer.send('scrape:json-blob', text);
  }
};

const originalFetch = window.fetch;
window.fetch = async function (...args) {
  const response = await originalFetch.apply(this, args);
  response
    .clone()
    .text()
    .then(send)
    .catch(() => {});
  return response;
};

const XHR = window.XMLHttpRequest;
const originalSend = XHR.prototype.send;
XHR.prototype.send = function (...args) {
  this.addEventListener('load', () => {
    try {
      send(this.responseText);
    } catch {
      /* ignore */
    }
  });
  return originalSend.apply(this, args);
};
