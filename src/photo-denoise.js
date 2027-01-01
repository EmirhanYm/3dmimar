// Gürültü temizleme: Intel Open Image Denoise ağı, WebGPU ile bu cihazda çalışır (görüntü dışarı gönderilmez).
const VERSION = '0.5.0';
const LIB = `https://cdn.jsdelivr.net/npm/oidn-web@${VERSION}/dist/oidn.js`;
const WEIGHTS = `https://cdn.jsdelivr.net/gh/pissang/oidn-web@v${VERSION}/weights/rt_hdr_calb_cnrm.tza`;
let net = null, turn = Promise.resolve();

const load = () => (net ??= import(LIB).then(m => m.initUNetFromURL(WEIGHTS, undefined, { aux: true, hdr: true })).catch(e => { net = null; throw e; }));

/**
 * color: doğrusal HDR (Float32Array, RGBA); albedo ve normal: Uint8 RGBA. Hepsi aynı boyda ve aynı satır sırasında.
 * WebGPU yoksa ya da ağ indirilemezse hata verir; çağıran ham görüntüyle devam eder.
 * İstekler sırayla işlenir: ağ aynı anda iki görüntüyü temizleyemez (fotoğraf kapatılıp hemen yenisi açılınca olabilir).
 */
export function denoise(job) {
  const r = turn.then(() => run(job));
  turn = r.catch(() => {});
  return r;
}
async function run({ color, albedo, normal, w, h }) {
  if (!navigator.gpu) throw new Error('WebGPU yok');
  const unet = await load(), img = d => new ImageData(new Uint8ClampedArray(d.buffer, d.byteOffset, d.length), w, h);
  return new Promise((resolve, reject) => {
    unet.tileExecute({ color: { data: color, width: w, height: h }, albedo: img(albedo), normal: img(normal), done: r => resolve(r.data), error: e => { net = null; reject(e); } });
  });
}
