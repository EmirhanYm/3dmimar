/* ───────── katman sınıflandırma (Türkçe ve İngilizce yaygın adlar) ───────── */
const LAYER_RULES = [
  ['hatch', /-patt$/iu],
  ['wall', /duvar|wall|perde|kolon|column|beton|tu[gğ]la|bims|gazbeton|^steni/iu],
  ['stair', /merdiven|stair|basamak|^stalbi/iu],
  ['door', /kap[ıi]|door/iu],
  ['window', /pencere|window|do[gğ]rama|^cam|glaz/iu],
  ['tag', /^poz|tag/iu],
  ['material', /malzeme|material/iu],
  ['room', /mahal|room|space|oda ad/iu],
  ['dim', /[öo]l[çc]|dim|kot|nolcu|razmer/iu],
  ['furniture', /tefri[şs]|furn|mobil|e[şs]ya|obzavejd|^wc$/iu],
  ['hatch', /tarama|hatch|desen/iu],
  ['frame', /pafta|[çc]er[çc]eve|frame|logo|yaz[ıi]|title|ba[şs]l[ıi]k/iu]
];
export function classifyLayer(name) {
  if (name == null) return 'none';
  for (const [k, re] of LAYER_RULES) if (re.test(name)) return k;
  return 'other';
}

/* ───────── pafta başlığı: kat planı mı, başka çizim mi ───────── */
export const up = s => s.toLocaleUpperCase('tr');
export const PLAN = /(KAT(I)?\s*(PLANI|PLAN)|ZEM[İI]N KAT|NORMAL KAT|BODRUM|FLOOR PLAN|ПЛАН|ЕТАЖ|РАЗПРЕДЕЛЕНИЕ|(^|\s)PLAN[Iİ]?(\s|$))/u;
export const NOPLAN = /(KES[İI]T|G[ÖO]R[ÜU]N[ÜU][ŞS]|CEPHE|DETAY|[ÇC]ATI|VAZ[İI]YET|MERD[İI]VEN PLANI|TEMEL|KALIP|DONATI|APL[İI]KASYON|TES[İI]SAT|MAHAL L[İI]STES[İI]|SECTION|ELEVATION|ROOF|SITE PLAN|DETAIL|РАЗРЕЗ|ФАСАДА|ДЕТАЙЛ|ПОКРИВ|СИТУАЦ|КОНСТРУКТИВ|ЛЕГЕНДА)/u;
