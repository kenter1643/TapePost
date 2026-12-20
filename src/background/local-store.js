// Shared by price, wallet, growth and hot. Read lastError within the callback.
function readLocal(keys) {
  return new Promise(resolve => {
    try {
      chrome.storage.local.get(keys, values => {
        const error = chrome.runtime && chrome.runtime.lastError;
        resolve(error ? {} : values || {});
      });
    } catch { resolve({}); }
  });
}

function writeLocal(values) {
  return new Promise(resolve => {
    try {
      chrome.storage.local.set(values, () => {
        resolve(!(chrome.runtime && chrome.runtime.lastError));
      });
    } catch { resolve(false); }
  });
}
