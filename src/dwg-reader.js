// DWG okuyucu. Dosya hiçbir sunucuya gönderilmez; tarayıcının içinde, ayrı bir iş parçacığında okunur.
/** @param {ArrayBuffer} data @returns {Promise<{pages: Array, skipped: string[]}>} */
export function readDwg(data) {
  return new Promise((resolve, reject) => {
    const w = new Worker(new URL('./dwg-worker.js', import.meta.url), { type: 'module' });
    const end = (f, v) => { w.terminate(); f(v); };
    w.onmessage = e => (e.data.error ? end(reject, new Error(e.data.error)) : end(resolve, e.data.ok));
    w.onerror = () => end(reject, new Error('DWG okuyucu yüklenemedi. İnternet bağlantınızı kontrol edin.'));
    w.postMessage(data, [data]);
  });
}
