// «Strategie»: regole personali per filtrare le occasioni, senza scrivere codice. Una strategia
// lavora DOPO i controlli obbligatori del programma: non può farli saltare.
import { useState } from 'react'
import { locale, t } from './lib/lingua'
import {
  CAMPI,
  eCondizione,
  esportaStrategia,
  importaStrategia,
  OPERATORI_PER_TIPO,
  validaStrategia,
  type Campo,
  type Condizione,
  type ErroreStrategia,
  type Gruppo,
  type Operatore,
  type Strategia,
} from './lib/strategie'
import { attivaStrategia, salvaStrategia, togliStrategia, useStrategie } from './lib/strategieSalvate'

export const NOMI_CAMPI: Record<Campo, () => string> = {
  categoria: () => t('Categoria'),
  margine: () => t('Margine netto (%)'),
  volume: () => t('Scambi al giorno nella regione'),
  capitale: () => t('Capitale per un giro (ISK)'),
  durata: () => t('Giorni per comprare e rivendere'),
  profitto: () => t('Profitto atteso al giorno (ISK)'),
  cambi: () => t('Cambi di prezzo al giorno'),
  affidabilita: () => t('Affidabilità dei tuoi dati'),
  rischio: () => t('Rischio'),
}
const NOMI_OP: Record<Operatore, () => string> = {
  '>=': () => t('almeno'),
  '<=': () => t('al massimo'),
  '=': () => t('è'),
  '!=': () => t('non è'),
}
const NOMI_LIVELLI: Record<string, () => string> = {
  bassa: () => t('bassa'),
  media: () => t('media'),
  alta: () => t('alta'),
  basso: () => t('basso'),
  medio: () => t('medio'),
  alto: () => t('alto'),
}

export const testoValore = (campo: Campo, v: number | string) =>
  CAMPI[campo].tipo === 'numero' ? new Intl.NumberFormat(locale, { maximumFractionDigits: 2 }).format(Number(v)) : NOMI_LIVELLI[String(v)]?.() ?? String(v)

export const testoCondizione = (c: Condizione) => `${NOMI_CAMPI[c.campo]()} ${NOMI_OP[c.op]()} ${testoValore(c.campo, c.valore)}`

// Stato del modulo: i valori restano testo finché non si salva
interface RigaE {
  campo: Campo
  op: Operatore
  testo: string
}
interface GruppoE {
  tipo: Gruppo['tipo']
  regole: (RigaE | GruppoE)[]
}
const eRiga = (r: RigaE | GruppoE): r is RigaE => 'campo' in r
const numeroDa = (s: string) => Number(s.trim().replace(/\s/g, '').replace(',', '.'))

function daModulo(g: GruppoE): Gruppo {
  return {
    tipo: g.tipo,
    regole: g.regole.map((r) =>
      eRiga(r) ? { campo: r.campo, op: r.op, valore: CAMPI[r.campo].tipo === 'numero' ? numeroDa(r.testo) : r.testo.trim() } : daModulo(r),
    ),
  }
}
function aModulo(g: Gruppo): GruppoE {
  return {
    tipo: g.tipo,
    regole: g.regole.map((r) =>
      eCondizione(r) ? { campo: r.campo, op: r.op, testo: typeof r.valore === 'number' ? String(r.valore).replace('.', ',') : r.valore } : aModulo(r),
    ),
  }
}
const rigaValida = (r: RigaE) =>
  validaStrategia({ id: 'x', nome: 'x', gruppo: { tipo: 'tutte', regole: [daModulo({ tipo: 'tutte', regole: [r] }).regole[0]] } }).length === 0

const nuovaRiga = (): RigaE => ({ campo: 'margine', op: '>=', testo: '10' })

export function testoErrore(e: ErroreStrategia): string {
  switch (e.codice) {
    case 'nome':
      return t('Serve un nome (al massimo 60 caratteri).')
    case 'vuoto':
      return t('Un gruppo non ha condizioni.')
    case 'troppo-profondo':
      return t('Al massimo un gruppo dentro l’altro.')
    case 'campo':
      return t('Campo non consentito: {c}.', { c: e.campo })
    case 'operatore':
      return t('Operatore non valido per {c}.', { c: NOMI_CAMPI[e.campo]() })
    case 'valore':
      return t('Valore non valido per {c}.', { c: NOMI_CAMPI[e.campo]() })
    case 'impossibile':
      return t('{c}: «almeno» è più grande di «al massimo», nessun oggetto può passare.', { c: NOMI_CAMPI[e.campo]() })
    default:
      return t('File o strategia non validi.')
  }
}

export default function Strategie() {
  const archivio = useStrategie()
  const [modifica, setModifica] = useState<{ id: string; nome: string; gruppo: GruppoE } | null>(null)
  const [messaggio, setMessaggio] = useState<string | null>(null)
  const [daTogliere, setDaTogliere] = useState<string | null>(null)

  const nuova = () => setModifica({ id: `s${Date.now()}`, nome: '', gruppo: { tipo: 'tutte', regole: [nuovaRiga()] } })
  const errori = modifica ? validaStrategia({ id: modifica.id, nome: modifica.nome, gruppo: daModulo(modifica.gruppo) }) : []

  const scarica = (s: Strategia) => {
    const url = URL.createObjectURL(new Blob([esportaStrategia(s)], { type: 'application/json' }))
    const a = document.createElement('a')
    a.href = url
    a.download = `strategia-${s.nome.replace(/[^\w-]+/g, '-').toLowerCase() || 'senza-nome'}.json`
    a.click()
    URL.revokeObjectURL(url)
  }
  const importa = async (f: File | undefined) => {
    if (!f) return
    if (f.size > 100_000) return setMessaggio(t('File troppo grande per una strategia.'))
    const r = importaStrategia(await f.text(), `s${Date.now()}`)
    if (!r.ok) return setMessaggio(t('Strategia non importata: {e}', { e: r.errori.map(testoErrore).join(' ') }))
    salvaStrategia(r.strategia)
    setMessaggio(t('Strategia «{n}» importata. Non è attiva finché non la scegli.', { n: r.strategia.nome }))
  }

  return (
    <section className="strategie">
      <h2>{t('Strategie')}</h2>
      <p className="tenue piccolo">
        {t('Combina condizioni per scegliere le occasioni che fanno per te. La strategia attiva filtra la ricerca delle occasioni DOPO i controlli del programma su dati, capitale e costi: non può farli saltare, e se un dato manca la condizione non passa. Cambiare strategia rifà la classifica, non tocca ordini nel gioco.')}
      </p>
      <div className="azioni">
        <button onClick={nuova}>{t('Nuova strategia')}</button>
        <label className="bottone-file">
          {t('Importa (file JSON)')}
          <input type="file" accept="application/json,.json" onChange={(e) => importa(e.target.files?.[0]).finally(() => (e.target.value = ''))} />
        </label>
      </div>
      {messaggio && (
        <p className="piccolo" role="status">
          {messaggio}
        </p>
      )}

      {archivio.elenco.length === 0 && !modifica && <p className="tenue">{t('Nessuna strategia salvata.')}</p>}
      <ul className="elenco">
        {archivio.elenco.map((s) => (
          <li key={s.id} className="ordine strategia-riga">
            <div className="ordine-corpo">
              <strong className="nome">
                {s.nome} {archivio.attiva === s.id && <span className="etichetta-nuovo">{t('attiva')}</span>}
              </strong>
              <div className="tenue piccolo">{descriviGruppo(s.gruppo)}</div>
              <div className="azioni">
                <button onClick={() => attivaStrategia(archivio.attiva === s.id ? null : s.id)}>
                  {archivio.attiva === s.id ? t('Non usare') : t('Usa nelle occasioni')}
                </button>
                <button onClick={() => setModifica({ id: s.id, nome: s.nome, gruppo: aModulo(s.gruppo) })}>{t('Modifica')}</button>
                <button onClick={() => scarica(s)}>{t('Esporta')}</button>
                {daTogliere === s.id ? (
                  <button
                    className="pericolo"
                    onClick={() => {
                      togliStrategia(s.id)
                      setDaTogliere(null)
                    }}
                  >
                    {t('Conferma: elimina')}
                  </button>
                ) : (
                  <button onClick={() => setDaTogliere(s.id)}>{t('Elimina')}</button>
                )}
              </div>
            </div>
          </li>
        ))}
      </ul>

      {modifica && (
        <div className="pannello blocco modulo-strategia">
          <label>
            <span className={`etichetta ${errori.some((e) => e.codice === 'nome') ? 'da-correggere' : ''}`}>
              {t('Nome')} {errori.some((e) => e.codice === 'nome') && <em>{t('da correggere')}</em>}
            </span>
            <input value={modifica.nome} maxLength={60} onChange={(e) => setModifica({ ...modifica, nome: e.target.value })} />
          </label>
          <EditorGruppo g={modifica.gruppo} profondita={1} cambia={(g) => setModifica({ ...modifica, gruppo: g })} />
          {errori.length > 0 && (
            <ul className="piccolo negativo" role="alert">
              {[...new Set(errori.map(testoErrore))].map((e) => (
                <li key={e}>{e}</li>
              ))}
            </ul>
          )}
          <div className="azioni">
            <button
              className="primario"
              disabled={errori.length > 0}
              onClick={() => {
                salvaStrategia({ id: modifica.id, nome: modifica.nome.trim(), gruppo: daModulo(modifica.gruppo) })
                setModifica(null)
                setMessaggio(t('Strategia salvata.'))
              }}
            >
              {t('Salva')}
            </button>
            <button onClick={() => setModifica(null)}>{t('Annulla')}</button>
          </div>
        </div>
      )}
    </section>
  )
}

export function descriviGruppo(g: Gruppo): string {
  const parti = g.regole.map((r) => (eCondizione(r) ? testoCondizione(r) : `(${descriviGruppo(r)})`))
  return parti.join(g.tipo === 'tutte' ? ` ${t('e')} ` : ` ${t('oppure')} `)
}

function EditorGruppo({ g, profondita, cambia, togli }: { g: GruppoE; profondita: number; cambia: (g: GruppoE) => void; togli?: () => void }) {
  const metti = (i: number, r: RigaE | GruppoE) => cambia({ ...g, regole: g.regole.map((x, j) => (j === i ? r : x)) })
  const via = (i: number) => cambia({ ...g, regole: g.regole.filter((_, j) => j !== i) })
  return (
    <fieldset className="gruppo-strategia">
      <legend>
        <select value={g.tipo} onChange={(e) => cambia({ ...g, tipo: e.target.value as GruppoE['tipo'] })} aria-label={t('Come unire le condizioni')}>
          <option value="tutte">{t('Devono valere tutte')}</option>
          <option value="almeno-una">{t('Basta che ne valga una')}</option>
        </select>
      </legend>
      {g.regole.map((r, i) =>
        eRiga(r) ? (
          <EditorRiga key={i} r={r} cambia={(x) => metti(i, x)} togli={() => via(i)} />
        ) : (
          <EditorGruppo key={i} g={r} profondita={profondita + 1} cambia={(x) => metti(i, x)} togli={() => via(i)} />
        ),
      )}
      <div className="azioni">
        <button onClick={() => cambia({ ...g, regole: [...g.regole, nuovaRiga()] })}>{t('Aggiungi condizione')}</button>
        {profondita < 2 && (
          <button onClick={() => cambia({ ...g, regole: [...g.regole, { tipo: 'almeno-una', regole: [nuovaRiga()] }] })}>
            {t('Aggiungi gruppo')}
          </button>
        )}
        {togli && <button onClick={togli}>{t('Togli gruppo')}</button>}
      </div>
    </fieldset>
  )
}

function EditorRiga({ r, cambia, togli }: { r: RigaE; cambia: (r: RigaE) => void; togli: () => void }) {
  const def = CAMPI[r.campo]
  const ok = rigaValida(r)
  const cambiaCampo = (campo: Campo) => {
    const d = CAMPI[campo]
    cambia({ campo, op: OPERATORI_PER_TIPO[d.tipo][0], testo: d.tipo === 'livello' ? d.livelli![0] : '' })
  }
  return (
    <div className="riga-strategia">
      <select value={r.campo} onChange={(e) => cambiaCampo(e.target.value as Campo)} aria-label={t('Campo')}>
        {(Object.keys(CAMPI) as Campo[]).map((c) => (
          <option key={c} value={c}>
            {NOMI_CAMPI[c]()}
          </option>
        ))}
      </select>
      <select value={r.op} onChange={(e) => cambia({ ...r, op: e.target.value as Operatore })} aria-label={t('Condizione')}>
        {OPERATORI_PER_TIPO[def.tipo].map((o) => (
          <option key={o} value={o}>
            {NOMI_OP[o]()}
          </option>
        ))}
      </select>
      {def.tipo === 'livello' ? (
        <select value={r.testo} onChange={(e) => cambia({ ...r, testo: e.target.value })} aria-label={t('Valore')}>
          {def.livelli!.map((l) => (
            <option key={l} value={l}>
              {NOMI_LIVELLI[l]()}
            </option>
          ))}
        </select>
      ) : (
        <label className={ok ? '' : 'da-correggere'}>
          <input
            value={r.testo}
            inputMode={def.tipo === 'numero' ? 'decimal' : 'text'}
            aria-label={t('Valore')}
            aria-invalid={!ok || undefined}
            onChange={(e) => cambia({ ...r, testo: e.target.value })}
          />
          {!ok && <em className="piccolo">{t('da correggere')}</em>}
        </label>
      )}
      <button onClick={togli} aria-label={t('Togli condizione')}>
        ✕
      </button>
    </div>
  )
}
