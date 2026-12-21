// DWG'yi arka planda açar, böylece sayfa donmaz. Okuyucu: LibreDWG (GPL-3.0), WebAssembly olarak tarayıcıda çalışır.
import { LibreDwg, Dwg_File_Type } from 'https://cdn.jsdelivr.net/npm/@mlightcad/libredwg-web@0.9.16/dist/libredwg-web.js';
import { extractPlans } from './dwg-plans.js';

const BROKEN = 'Dosya açılamadı: bozuk, eksik indirilmiş ya da desteklenmeyen bir DWG sürümü.';
onmessage = async e => {
  try {
    if (!/^AC1\d/.test(String.fromCharCode(...new Uint8Array(e.data, 0, Math.min(4, e.data.byteLength))))) throw new Error('Bu dosya bir DWG çizimi değil.');
    const lib = await LibreDwg.create();
    const dwg = lib.dwg_read_data(e.data, Dwg_File_Type.DWG);
    const db = dwg && lib.convert(dwg);
    if (!db?.entities?.length) throw new Error(BROKEN);
    postMessage({ ok: extractPlans(db) });
  } catch (err) { postMessage({ error: err.message || String(err) }); }
};
