// Load large export-only libraries when a user first needs them.
(() => {
  const base = new URL('./', document.currentScript.src);
  const pending = new Map();
  const files = { XLSX: 'xlsx.full.min.js', html2canvas: 'html2canvas.min.js' };

  window.woflLoadLibrary = name => {
    if (window[name]) return Promise.resolve(window[name]);
    if (pending.has(name)) return pending.get(name);
    if (!files[name]) return Promise.reject(new Error(`Unknown library: ${name}`));

    const promise = new Promise((resolve, reject) => {
      const script = document.createElement('script');
      script.src = new URL(`lib/${files[name]}`, base).href;
      script.async = true;
      script.onload = () => resolve(window[name]);
      script.onerror = () => {
        pending.delete(name);
        reject(new Error(`Could not load ${files[name]}`));
      };
      document.head.append(script);
    });
    pending.set(name, promise);
    return promise;
  };
  window.woflLoadXlsx = () => window.woflLoadLibrary('XLSX');
  window.woflLoadHtml2Canvas = () => window.woflLoadLibrary('html2canvas');
})();
