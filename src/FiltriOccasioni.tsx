// Filtri della ricerca delle occasioni: categoria, prezzo, margine, vendite al giorno,
// tempo massimo per comprare e per rivendere, e ricerca di un prodotto per nome.
// I valori restano salvati in questo browser (tranne il nome, che serve una volta).
import { RICERCA } from './config'
import { useImpostazioni } from './lib/impostazioni'
import { POLITICHE_MOTORE } from './lib/motoreOccasioni'
import { lingua, t } from './lib/lingua'
import type { FiltriRicerca } from './lib/occasioni'

export interface TestiFiltri {
  categoria: string // '' = tutte
  prezzoMin: string // ISK
  prezzoMax: string
  margineMin: string // %
  pezziGiornoMin: string
  compraMax: string // giorni, '' = qualsiasi
  vendiMax: string
}

export const FILTRI_VUOTI: TestiFiltri = {
  categoria: '',
  prezzoMin: '',
  prezzoMax: '',
  margineMin: '',
  pezziGiornoMin: '',
  compraMax: '',
  vendiMax: '',
}

// Rami principali del mercato utili al trading. Il valore è il nome di CCP (in inglese).
export const CATEGORIE: { id: string; nome: () => string }[] = [
  { id: 'Ammunition & Charges', nome: () => t('Munizioni e cariche') },
  { id: 'Drones', nome: () => t('Droni') },
  { id: 'Ship Equipment', nome: () => t('Moduli delle navi') },
  { id: 'Ship and Module Modifications', nome: () => t('Rig e modifiche') },
  { id: 'Ships', nome: () => t('Navi') },
  { id: 'Manufacture & Research', nome: () => t('Materiali (minerali, PI, lune, salvage)') },
  { id: 'Implants & Boosters', nome: () => t('Impianti e booster') },
  { id: 'Planetary Infrastructure', nome: () => t('Strutture planetarie (PI)') },
  { id: 'Trade Goods', nome: () => t('Merci') },
  { id: 'Structures', nome: () => t('Strutture') },
  { id: 'Structure Equipment', nome: () => t('Moduli delle strutture') },
  { id: 'Blueprints & Reactions', nome: () => t('Blueprint e formule') },
  { id: 'Skills', nome: () => t('Skill book') },
]

const TEMPI: { giorni: string; nome: () => string }[] = [
  { giorni: '', nome: () => t('Qualsiasi') },
  { giorni: String(1 / 24), nome: () => t('1 ora') },
  { giorni: '0.25', nome: () => t('6 ore') },
  { giorni: '1', nome: () => t('1 giorno') },
  { giorni: '3', nome: () => t('3 giorni') },
  { giorni: '7', nome: () => t('1 settimana') },
]

type Campo = keyof TestiFiltri

/** Numero scritto da te (virgola o punto), null se vuoto, NaN se sbagliato. */
function numero(s: string): number | null {
  let v = s.trim().replace(/\s/g, '')
  if (v === '') return null
  const ultimaVirgola = v.lastIndexOf(',')
  const ultimoPunto = v.lastIndexOf('.')
  if (ultimaVirgola >= 0 && ultimoPunto >= 0) {
    // 1.234,5 oppure 1,234.5: il separatore che viene dopo è quello dei decimali
    v = ultimaVirgola > ultimoPunto ? v.replace(/\./g, '').replace(',', '.') : v.replace(/,/g, '')
  } else if (ultimaVirgola >= 0) {
    v = lingua === 'it' || !/^\d{1,3}(,\d{3})+$/.test(v) ? v.replace(',', '.') : v.replace(/,/g, '')
  } else if (lingua === 'it' && /^\d{1,3}(\.\d{3})+$/.test(v)) {
    v = v.replace(/\./g, '') // 1.000.000 in italiano
  }
  const n = Number(v)
  return Number.isFinite(n) && n >= 0 ? n : NaN
}

/** Trasforma i testi nei filtri della ricerca; elenca i campi da correggere. */
export function leggiFiltri(f: TestiFiltri): { filtri: FiltriRicerca; sbagliati: Campo[] } {
  const sbagliati: Campo[] = []
  const n = (c: Campo) => {
    const v = numero(f[c])
    if (Number.isNaN(v)) sbagliati.push(c)
    return v === null || Number.isNaN(v) ? null : v
  }
  const prezzoMin = n('prezzoMin')
  const prezzoMax = n('prezzoMax')
  if (prezzoMin !== null && prezzoMax !== null && prezzoMin > prezzoMax) sbagliati.push('prezzoMax')
  const margine = n('margineMin')
  return {
    filtri: {
      categoria: f.categoria || null,
      prezzoMin,
      prezzoMax,
      margineMin: margine === null ? null : margine / 100,
      pezziGiornoMin: n('pezziGiornoMin'),
      tipi: null,
    },
    sbagliati,
  }
}

/** Quanti filtri sono attivi (per il titolo del riquadro). */
export const filtriAttivi = (f: TestiFiltri) => Object.values(f).filter((v) => v !== '').length

export default function FiltriOccasioni({
  valori,
  cambia,
  sbagliati,
  nome,
  cambiaNome,
  erroreNome,
}: {
  valori: TestiFiltri
  cambia: (v: TestiFiltri) => void
  sbagliati: Campo[]
  nome: string
  cambiaNome: (s: string) => void
  erroreNome: string | null
}) {
  const imp = useImpostazioni()
  const attivi = filtriAttivi(valori)
  const campo = (c: Campo, etichetta: string, aiuto?: string) => {
    const male = sbagliati.includes(c)
    return (
      <label>
        <span className={`etichetta ${male ? 'da-correggere' : ''}`}>
          {etichetta} {male && <em>{t('da correggere')}</em>}
        </span>
        <input
          inputMode="decimal"
          value={valori[c]}
          placeholder={aiuto ?? t('nessun limite')}
          onChange={(e) => cambia({ ...valori, [c]: e.target.value })}
          aria-invalid={male || undefined}
        />
      </label>
    )
  }
  const tempo = (c: 'compraMax' | 'vendiMax', etichetta: string) => (
    <label>
      <span className="etichetta">{etichetta}</span>
      <select value={valori[c]} onChange={(e) => cambia({ ...valori, [c]: e.target.value })}>
        {TEMPI.map((x) => (
          <option key={x.giorni} value={x.giorni}>
            {x.nome()}
          </option>
        ))}
      </select>
    </label>
  )

  return (
    <details className="pannello filtri-occasioni" open={attivi > 0 || nome !== '' || sbagliati.length > 0}>
      <summary>
        🔍 {t('Filtri di ricerca')}
        {attivi > 0 && <span className="badge">{attivi}</span>}
      </summary>

      <div className="filtri">
        <label className="fo-largo">
          <span className={`etichetta ${erroreNome ? 'da-correggere' : ''}`}>
            {t('Cerca un prodotto per nome')} {erroreNome && <em>{t('da correggere')}</em>}
          </span>
          <input
            type="search"
            value={nome}
            placeholder={t('es. Nocxium, Hobgoblin I')}
            onChange={(e) => cambiaNome(e.target.value)}
            aria-invalid={!!erroreNome || undefined}
          />
          {erroreNome ? (
            <span className="piccolo negativo">{erroreNome}</span>
          ) : (
            <span className="tenue piccolo">
              {t('Il nome esatto, in inglese come nel gioco. Ti mostro i suoi numeri anche se non conviene; gli altri filtri non contano.')}
            </span>
          )}
        </label>
      </div>

      <div className="filtri">
        <label>
          <span className="etichetta">{t('Categoria')}</span>
          <select value={valori.categoria} onChange={(e) => cambia({ ...valori, categoria: e.target.value })}>
            <option value="">{t('Tutte')}</option>
            {CATEGORIE.map((c) => (
              <option key={c.id} value={c.id}>
                {c.nome()}
              </option>
            ))}
          </select>
        </label>
        {campo('prezzoMin', t('Prezzo d’acquisto minimo (ISK)'))}
        {campo('prezzoMax', t('Prezzo d’acquisto massimo (ISK)'))}
      </div>

      <div className="filtri">
        {campo('margineMin', t('Margine minimo (%)'), t('almeno {n}', { n: `${Math.round(Math.max(RICERCA.margineMinimo, POLITICHE_MOTORE[imp.profilo].margine) * 100)}%` }))}
        {campo('pezziGiornoMin', t('Pezzi venduti al giorno, minimo'), t('nessun limite'))}
      </div>

      <div className="filtri">
        {tempo('compraMax', t('Comprare in al massimo'))}
        {tempo('vendiMax', t('Rivendere in al massimo'))}
      </div>

      <p className="tenue piccolo">
        {t('Categoria, prezzo, margine e pezzi al giorno valgono alla prossima ricerca; i tempi filtrano subito l’elenco.')}
        {attivi > 0 && (
          <>
            {' '}
            <button className="collegamento" onClick={() => cambia(FILTRI_VUOTI)}>
              {t('Azzera i filtri')}
            </button>
          </>
        )}
      </p>
    </details>
  )
}
