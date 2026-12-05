// Controlla che ogni testo passato a t() o tx() abbia la traduzione in ogni lingua.
// Uso: node scripts/controlla-traduzioni.ts        (esce con errore se manca qualcosa)
//      node scripts/controlla-traduzioni.ts --elenco   (stampa i testi da tradurre)
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { INGLESE } from '../src/lingue/en.ts'

const DIZIONARI: Record<string, Record<string, string>> = { en: INGLESE }

// Testi tradotti con t(variabile): vanno elencati a mano.
const DINAMICI = ['Inizio', 'Commercio', 'I miei ordini', 'Industria', 'Mining', 'Risultati', 'Personaggio'] // etichette dei menù (src/Inizio.tsx)

function file(cartella: string): string[] {
  return readdirSync(cartella).flatMap((n) => {
    const p = join(cartella, n)
    if (statSync(p).isDirectory()) return n === 'lingue' ? [] : file(p)
    return /\.tsx?$/.test(n) ? [p] : []
  })
}

const chiavi = new Set(DINAMICI)
const sospetti: string[] = []
for (const f of file('src')) {
  const s = readFileSync(f, 'utf8')
  // t('…') t("…") tx('…') — anche su più righe
  for (const m of s.matchAll(/\btx?\(\s*(['"])((?:\\.|(?!\1).)*)\1\s*[,)]/gs)) chiavi.add(m[2].replace(/\\(.)/g, '$1'))
  for (const m of s.matchAll(/\btx?\(\s*`/g)) sospetti.push(`${f}: t() con \`…\` non si può tradurre (${m.index})`)
}

if (process.argv.includes('--elenco')) {
  for (const k of chiavi) if (!(k in INGLESE)) console.log(JSON.stringify(k))
  process.exit(0)
}

let errori = sospetti.length
sospetti.forEach((x) => console.log(x))
for (const [lingua, d] of Object.entries(DIZIONARI)) {
  const mancanti = [...chiavi].filter((k) => !(k in d))
  const inutili = Object.keys(d).filter((k) => !chiavi.has(k))
  const segnaposto = [...chiavi].filter((k) => k in d).filter((k) => {
    const nomi = (x: string) => [...x.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort().join(',')
    return nomi(k) !== nomi(d[k])
  })
  mancanti.forEach((k) => console.log(`[${lingua}] manca: ${k}`))
  segnaposto.forEach((k) => console.log(`[${lingua}] {segnaposto} diversi: ${k}`))
  inutili.forEach((k) => console.log(`[${lingua}] non più usato (si può togliere): ${k}`))
  errori += mancanti.length + segnaposto.length
  console.log(`[${lingua}] ${chiavi.size - mancanti.length}/${chiavi.size} testi tradotti`)
}
process.exit(errori ? 1 : 0)
