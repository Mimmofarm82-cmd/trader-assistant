import { useEffect, useMemo, useState } from 'react'
import { HUB, MINING, RAFFINAZIONE, type Hub } from './config'
import { formattaBreve, formattaNumero } from './lib/esi'
import { cambiaImpostazioni, useImpostazioni } from './lib/impostazioni'
import { locale, t } from './lib/lingua'
import {
  affidabile,
  caricaMinerale,
  confronta,
  miglioreM3,
  nomeZona,
  prezziMinerale,
  resa,
  zonaDi,
  type DatiMinerale,
  type Lato,
  type Zona,
} from './lib/minerale'
import { livello, type Skill } from './lib/skill'

const percentuale = (n: number) => new Intl.NumberFormat(locale, { style: 'percent', maximumFractionDigits: 1 }).format(n)
const isk = (n: number | null) => (n === null ? '—' : formattaNumero(Math.round(n)))
const UGUALE = 0.02 // sotto il 2% di differenza le due strade valgono uguale

export default function Minerale({ skill }: { skill: Skill | null }) {
  const imp = useImpostazioni()
  const hub: Hub = HUB[imp.hubIndice] ?? HUB[0]
  const [dati, setDati] = useState<DatiMinerale | null>(null)
  const [prezzi, setPrezzi] = useState<Map<number, number> | null>(null)
  const [errore, setErrore] = useState<string | null>(null)
  const [lato, setLato] = useState<Lato>('subito')
  const [gruppo, setGruppo] = useState('')
  const [cerca, setCerca] = useState('')
  const [compresse, setCompresse] = useState(false)
  const [varieta, setVarieta] = useState(false)
  const [tassa, setTassa] = useState(String(RAFFINAZIONE.tassaPredefinita * 100))
  const [base, setBase] = useState(String(RAFFINAZIONE.resaBaseStazione * 100))
  const [zona, setZona] = useState<Zona | ''>('')
  const [m3Ora, setM3Ora] = useState(String(MINING.m3OraPredefiniti))
  const [ordine, setOrdine] = useState<'valore' | 'nome'>('valore')

  const numero = (s: string) => Number(s.replace(',', '.'))
  const tassaOk = tassa.trim() !== '' && numero(tassa) >= 0 && numero(tassa) <= 100
  const baseOk = base.trim() !== '' && numero(base) > 0 && numero(base) <= 100
  const m3 = Number(m3Ora.replace(/[.\s]/g, '').replace(',', '.'))
  const m3Ok = m3Ora.trim() !== '' && Number.isFinite(m3) && m3 > 0 && m3 <= 1_000_000

  useEffect(() => {
    let vivo = true
    setPrezzi(null)
    caricaMinerale()
      .then(async (d) => {
        if (!vivo) return
        setDati(d)
        const ids = [...new Set([...d.rocce.map((r) => r.id), ...d.rocce.flatMap((r) => r.materiali.map((m) => m.id))])]
        const p = await prezziMinerale(hub, ids, lato)
        if (vivo) {
          setPrezzi(p)
          setErrore(null)
        }
      })
      .catch((e: Error) => vivo && setErrore(e.message))
    return () => {
      vivo = false
    }
  }, [hub, lato])

  const gruppi = useMemo(() => (dati ? [...new Set(dati.rocce.map((r) => r.gruppo))] : []), [dati])

  const righe = useMemo(() => {
    if (!dati || !prezzi) return null
    const testo = cerca.trim().toLowerCase()
    const scelte = dati.rocce.filter(
      (r) =>
        (!gruppo || r.gruppo === gruppo) &&
        (!zona || zonaDi(r) === zona) &&
        (compresse || !r.compressa) &&
        (varieta || !/-Grade$/.test(r.nome)) &&
        (!testo || r.nome.toLowerCase().includes(testo)),
    )
    const c = confronta(scelte, skill, prezzi, tassaOk ? numero(tassa) / 100 : 0, baseOk ? numero(base) / 100 : undefined)
    return ordine === 'valore' ? c.sort((a, b) => (miglioreM3(b) ?? -1) - (miglioreM3(a) ?? -1)) : c
  }, [dati, prezzi, gruppo, zona, cerca, compresse, varieta, skill, tassa, tassaOk, base, baseOk, ordine])

  const daMinare = righe?.filter((r) => !r.roccia.compressa && miglioreM3(r) !== null).sort((a, b) => miglioreM3(b)! - miglioreM3(a)!).slice(0, 3)

  const conviene = righe?.filter((r) => r.differenza !== null && affidabile(r.differenza))
  const daRaffinare = conviene?.filter((r) => r.differenza! > UGUALE).length ?? 0

  return (
    <div className="minerale">
      <h2>{t('Minerale: cosa minare e se raffinarlo')}</h2>
      <p className="tenue piccolo">
        {t(
          'Per ogni roccia confronto quanto incassi per m³ vendendola così com’è e raffinandola per vendere i materiali. La resa viene dalle tue skill; la stiva si misura in m³, per questo i valori sono per m³.',
        )}
      </p>

      <ResaSkill skill={skill} base={baseOk ? numero(base) / 100 : RAFFINAZIONE.resaBaseStazione} />

      <div className="filtri">
        <label>
          <span className="etichetta">{t('Hub dove vendi')}</span>
          <select value={imp.hubIndice} onChange={(e) => cambiaImpostazioni({ hubIndice: Number(e.target.value) })}>
            {HUB.map((h, i) => (
              <option key={h.stazione} value={i}>
                {h.nome}
              </option>
            ))}
          </select>
        </label>
        <label>
          <span className="etichetta">{t('Come vendi')}</span>
          <select value={lato} onChange={(e) => setLato(e.target.value as Lato)}>
            <option value="subito">{t('Subito, agli ordini di acquisto')}</option>
            <option value="ordine">{t('Con un ordine di vendita')}</option>
          </select>
        </label>
        <label>
          <span className="etichetta">{t('Dove mini')}</span>
          <select value={zona} onChange={(e) => setZona(e.target.value as Zona | '')}>
            <option value="">{t('Ovunque')}</option>
            {(['alta', 'bassa', 'nulla', 'pochven', 'lune', 'ghiaccio', 'altro'] as Zona[]).map((z) => (
              <option key={z} value={z}>
                {nomeZona(z)}
              </option>
            ))}
          </select>
        </label>
        <label>
          <span className={`etichetta ${m3Ok ? '' : 'da-correggere'}`}>
            {t('m³ che estrai in un’ora')} {!m3Ok && <em>{t('da correggere')}</em>}
          </span>
          <input inputMode="numeric" value={m3Ora} aria-invalid={!m3Ok || undefined} onChange={(e) => setM3Ora(e.target.value)} />
        </label>
        <label>
          <span className="etichetta">{t('Ordina per')}</span>
          <select value={ordine} onChange={(e) => setOrdine(e.target.value as 'valore' | 'nome')}>
            <option value="valore">{t('Quanto rende')}</option>
            <option value="nome">{t('Nome')}</option>
          </select>
        </label>
        <label>
          <span className="etichetta">{t('Gruppo')}</span>
          <select value={gruppo} onChange={(e) => setGruppo(e.target.value)}>
            <option value="">{t('Tutti')}</option>
            {gruppi.map((g) => (
              <option key={g} value={g}>
                {g}
              </option>
            ))}
          </select>
        </label>
        <label>
          <span className="etichetta">{t('Cerca')}</span>
          <input value={cerca} placeholder="Veldspar" onChange={(e) => setCerca(e.target.value)} />
        </label>
        <label>
          <span className={`etichetta ${baseOk ? '' : 'da-correggere'}`}>
            {t('Resa base della struttura (%)')} {!baseOk && <em>{t('da correggere')}</em>}
          </span>
          <input inputMode="decimal" value={base} aria-invalid={!baseOk || undefined} onChange={(e) => setBase(e.target.value)} />
        </label>
        <label>
          <span className={`etichetta ${tassaOk ? '' : 'da-correggere'}`}>
            {t('Tassa di raffinazione (%)')} {!tassaOk && <em>{t('da correggere')}</em>}
          </span>
          <input inputMode="decimal" value={tassa} aria-invalid={!tassaOk || undefined} onChange={(e) => setTassa(e.target.value)} />
        </label>
      </div>
      <label className="interruttore">
        <input type="checkbox" checked={compresse} onChange={(e) => setCompresse(e.target.checked)} />
        {t('Mostra anche il minerale compresso')}
      </label>
      <label className="interruttore">
        <input type="checkbox" checked={varieta} onChange={(e) => setVarieta(e.target.checked)} />
        {t('Mostra anche le varietà più ricche (II-Grade, III-Grade, IV-Grade)')}
      </label>
      <p className="tenue piccolo">
        {t(
          'Resa base: 50% in una stazione NPC, di più in una struttura dei giocatori con i rig giusti. La tassa la vedi nella finestra di raffinazione del gioco.',
        )}
      </p>

      {errore && (
        <div className="errore" role="alert">
          {errore}
        </div>
      )}
      {!righe && !errore && <p className="tenue">{t('Calcolo…')}</p>}

      {righe && (
        <>
          {daMinare && daMinare.length > 0 && (
            <div className="pannello blocco">
              <h3>⛏ {t('Da minare adesso')}</h3>
              <ol className="orari-migliori">
                {daMinare.map((r) => (
                  <li key={r.roccia.id}>
                    <b>{r.roccia.nome}</b>{' '}
                    <span className="tenue">
                      {t('{isk} ISK/m³', { isk: isk(miglioreM3(r)) })}
                      {m3Ok && ' · ' + t('circa {isk} ISK all’ora', { isk: formattaBreve(miglioreM3(r)! * m3) })}
                      {' · '}
                      {r.raffinatoM3 !== null && r.grezzoM3 !== null && r.raffinatoM3 > r.grezzoM3 * (1 + UGUALE)
                        ? t('raffinato')
                        : t('venduto grezzo')}
                    </span>
                  </li>
                ))}
              </ol>
              <p className="tenue piccolo">
                {t(
                  'Ai prezzi di adesso, con i filtri scelti. Le zone sono indicative; gli ISK all’ora dipendono dalla tua nave: cambia i m³ con quelli che estrai davvero.',
                )}
              </p>
            </div>
          )}
          {conviene && conviene.length > 0 && (
            <p>
              {t('Su {n} rocce con i prezzi, conviene raffinarne {r}.', { n: conviene.length, r: daRaffinare })}
            </p>
          )}
          <div className="tabella-scorre">
            <table className="tabella-minerale">
              <thead>
                <tr>
                  <th scope="col">{t('Roccia')}</th>
                  <th scope="col">{t('Resa')}</th>
                  <th scope="col">{t('Grezzo (ISK/m³)')}</th>
                  <th scope="col">{t('Raffinato (ISK/m³)')}</th>
                  <th scope="col">{t('Conviene')}</th>
                  <th scope="col">{t('ISK all’ora')}</th>
                </tr>
              </thead>
              <tbody>
                {righe.map((r) => (
                  <tr key={r.roccia.id}>
                    <th scope="row">
                      {r.roccia.nome}
                      {r.roccia.gruppo !== r.roccia.nome && <div className="tenue piccolo">{r.roccia.gruppo}</div>}
                    </th>
                    <td>{percentuale(r.resa)}</td>
                    <td>{isk(r.grezzoM3)}</td>
                    <td>{isk(r.raffinatoM3)}</td>
                    <td>
                      {r.differenza === null ? (
                        <span className="tenue">{t('mancano i prezzi (o ci sono pochi ordini)')}</span>
                      ) : !affidabile(r.differenza) ? (
                        <span className="tenue">⚠ {t('prezzi poco affidabili')}</span>
                      ) : r.differenza > UGUALE ? (
                        <span className="positivo">⚗ {t('Raffina (+{p})', { p: percentuale(r.differenza) })}</span>
                      ) : r.differenza < -UGUALE ? (
                        <span>💰 {t('Vendi grezzo (+{p})', { p: percentuale(1 / (1 + r.differenza) - 1) })}</span>
                      ) : (
                        <span className="tenue">= {t('Più o meno uguale')}</span>
                      )}
                    </td>
                    <td>{m3Ok ? isk(miglioreM3(r) === null ? null : miglioreM3(r)! * m3) : '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {righe.length === 0 && <p className="tenue">{t('Nessuna roccia con questi filtri.')}</p>}
          <p className="tenue piccolo">
            {t('Prezzi di {hub} da Fuzzwork Market. Le tasse di vendita pesano uguale sulle due strade, quindi non cambiano la scelta.', {
              hub: hub.nome,
            })}
          </p>
        </>
      )}
    </div>
  )
}

function ResaSkill({ skill, base }: { skill: Skill | null; base: number }) {
  if (!skill) return null
  const r = livello(skill, RAFFINAZIONE.reprocessing)
  const e = livello(skill, RAFFINAZIONE.reprocessingEfficiency)
  return (
    <p className="piccolo">
      {t(
        'Le tue skill: Reprocessing {r} e Reprocessing Efficiency {e}. Con la resa base {base} arrivi a {totale}, più il bonus della skill di ogni roccia (+2% per livello).',
        {
          r,
          e,
          base: percentuale(base),
          totale: percentuale(
            resa(skill, { id: 0, nome: '', gruppo: '', porzione: 1, volume: 1, skill: 0, materiali: [], compressa: false }, base),
          ),
        },
      )}
    </p>
  )
}
