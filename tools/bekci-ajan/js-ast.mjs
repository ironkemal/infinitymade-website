// tools/bekci-ajan/js-ast.mjs
// Ne: JS metnini ayrıştırıp düz bir AST döner (çalıştırmadan).
// Niye: mevzuat-kapi.mjs ajanın yazdığı kodu izinli yapı listesine karşı denetler. Ayrıştırıcı, zaten
// kurulu olan typescript 7 (typecheck için); yeni paket yok. API "unstable" → sürüm yükseltmesinde
// mevzuat-kapi.test.js kırılır, kapı sessizce gevşemez.

/** @typedef {{ tur: string, metin: string, cocuk: AstDugum[], ham: any }} AstDugum */

/** @returns {Promise<{ kindAdi: Record<number, string>, API: any, vfs: (d: Record<string, string>) => any }>} */
async function yukle() {
  // @ts-ignore typescript/unstable tipleri depo ayarında çözülmüyor
  const [sync, ast, fs] = await Promise.all([import('typescript/unstable/sync'), import('typescript/unstable/ast'), import('typescript/unstable/fs')]);
  /** @type {Record<number, string>} */
  const kindAdi = {};
  // First*/Last* takma adları aynı numarayı paylaşır; gerçek adı tut
  for (const k of Object.keys(ast.SyntaxKind)) if (!/^\d/.test(k) && !/^(First|Last)/.test(k)) kindAdi[/** @type {any} */ (ast.SyntaxKind)[k]] = k;
  return { kindAdi, API: sync.API, vfs: fs.createVirtualFileSystem };
}

/**
 * @param {Record<string, string>} dosyalar ad (a.js) → içerik
 * @returns {Promise<Record<string, { hataSayisi: number, kok: AstDugum }>>}
 */
export async function ayristir(dosyalar) {
  const { kindAdi, API, vfs } = await yukle();
  const adlar = Object.keys(dosyalar);
  /** @type {Record<string, string>} */
  const sanal = { '/p/tsconfig.json': JSON.stringify({ compilerOptions: { allowJs: true, noLib: true, types: [], noResolve: true }, files: adlar }) };
  for (const a of adlar) sanal[`/p/${a}`] = dosyalar[a];
  const api = new API({ cwd: '/p', fs: vfs(sanal) });
  try {
    const program = api.updateSnapshot({ openProject: '/p/tsconfig.json' }).getProjects()[0].program;
    /** @type {Record<string, { hataSayisi: number, kok: AstDugum }>} */
    const sonuc = {};
    for (const a of adlar) {
      const sf = program.getSourceFile(`/p/${a}`);
      if (!sf) throw new Error(`ayrıştırılamadı: ${a}`);
      const cevir = (/** @type {any} */ n) => {
        /** @type {AstDugum} */
        const d = { tur: kindAdi[n.kind] || `Bilinmeyen${n.kind}`, metin: n.getText(sf), cocuk: [], ham: n };
        n.forEachChild((/** @type {any} */ c) => { d.cocuk.push(cevir(c)); });
        return d;
      };
      sonuc[a] = { hataSayisi: program.getSyntacticDiagnostics(`/p/${a}`).length, kok: cevir(sf) };
    }
    return sonuc;
  } finally {
    api.close();
  }
}
