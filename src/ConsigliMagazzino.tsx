// «Cosa conviene fare» con il magazzino: per ogni cosa che hai, vendere, raffinare o costruire.
// Per vendere prepara la scheda dell'ordine; per raffinare e costruire spiega i passi nel gioco.
import { useEffect, useState } from 'react'
import { HUB, INDUSTRIA } from './config'
import { caricaMieiBlueprint, type MieiBlueprint } from './lib/blueprint'
import {
  consigliBase,
  consigliIndustria,
  segnaUsi,
  type Consigli,
  type DaCostruire,
  type DaRaffinare,
  type DaVendere,
  type ParametriConsigli,
} from './lib/consigliMagazzino'
import { formattaBreve as breve, formattaIsk, formattaNumero, iconaOggetto } from './lib/esi'
import { useImpostazioni } from './lib/impostazioni'
import { locale, t } from './lib/lingua'
import type { Magazzino } from './lib/magazzino'
import { prezzoSotto } from './lib/prezzi'
import { caricaSkill, type Skill } from './lib/skill'
import { tasseDelPersonaggio, type Tasse } from './lib/tasse'
import Rotta from './Rotta'
import SchedaVendita, { useOrdiniLiberi } from './SchedaVendita'

const percento = (n: number) => (n * 100).toLocaleString(locale, { maximumFractionDigits: 1 }) + '%'

function durata(secondi: number): string {
  const ore = secondi / 3600
  if (ore < 1) return t('{m} min', { m: Math.max(1, Math.round(secondi / 60)) })
  if (ore < 48) return t('{h} h', { h: Math.round(ore) })
  return t('{n} giorni', { n: Math.round(ore / 24) })
}

async function copia(testo: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(testo)
    return true
  } catch {
    return false
  }
}

export default function ConsigliMagazzino({ characterId, dati }: { characterId: number; dati: Magazzino }) {
  const imp = useImpostazioni()
  const hub = HUB[imp.hubIndice] ?? HUB[0]
  const ordiniLiberi = useOrdiniLiberi(characterId)
  const [tasse, setTasse] = useState<Tasse | null>(null)
  const [consigli, setConsigli] = useState<Consigli | null>(null)
  const [industria, setIndustria] = useState<string | null>(null) // ricerca in corso: dove
  const [errore, setErrore] = useState<string | null>(null)

  useEffect(() => {
    let vivo = true
    setConsigli(null)
    setErrore(null)
    ;(async () => {
      const [tx, skill, miei] = await Promise.all([
        tasseDelPersonaggio(characterId, hub.stazione),
        caricaSkill(characterId).catch(() => null as Skill | null),
        (caricaMieiBlueprint(characterId) ?? Promise.resolve(null)).catch(() => null as MieiBlueprint | null),
      ])
      if (!vivo) return
      setTasse(tx)
      const par: ParametriConsigli = {
        hub,
        sistema: imp.base?.sistemaId ?? hub.sistema,
        me: imp.me,
        te: imp.te,
        modoVendita: 'ordine',
        resaBase: imp.resaBaseRaffinazione,
        tassaRaffinazione: imp.tassaRaffinazione,
        profili: imp.profiliRaffinazione,
        tasse: tx,
        skill,
        miei,
      }
      const base = await consigliBase(dati, characterId, par)
      if (!vivo) return
      setConsigli(base.consigli)
      // Poi, con calma, cosa costruire con i materiali
      if (base.dati && base.depositi.length) {
        setIndustria('…')
        try {
          const costruire = await consigliIndustria(base.depositi, base.dati, base.prezzi, par, (dove) => vivo && setIndustria(dove))
          if (!vivo) return
          setConsigli({ ...base.consigli, costruire, vendere: segnaUsi(base.consigli.vendere, costruire) })
        } finally {
          if (vivo) setIndustria(null)
        }
      }
    })().catch((e: Error) => vivo && setErrore(e.message))
    return () => {
      vivo = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [characterId, dati, hub, imp.me, imp.te, imp.resaBaseRaffinazione, imp.tassaRaffinazione, imp.profiliRaffinazione, imp.base?.sistemaId])

  const totale = (l: { valore: number }[]) => l.reduce((s, x) => s + x.valore, 0)

  return (
    <div className="consigli-magazzino">
      <h3>🧭 {t('Cosa conviene fare con il tuo magazzino')}</h3>
      <p className="tenue piccolo">
        {t(
          'Per ogni cosa che hai controllo se conviene venderla, raffinarla o usarla per costruire. Prezzi di {hub}; vendere, raffinare e costruire lo fai tu nel gioco.',
          { hub: hub.nome },
        )}
      </p>
      {errore && (
        <div className="errore" role="alert">
          {errore}
        </div>
      )}
      {!consigli && !errore && <p className="tenue">{t('Calcolo…')}</p>}

      {consigli && (
        <>
          <div className="riepilogo">
            <div className="riquadro">
              <div className="etichetta">💰 {t('Da vendere')}</div>
              <div className="valore">{formattaNumero(consigli.vendere.length)}</div>
              <div className="tenue piccolo">{breve(totale(consigli.vendere))} ISK</div>
            </div>
            <div className="riquadro">
              <div className="etichetta">⚗ {t('Da raffinare')}</div>
              <div className="valore">{formattaNumero(consigli.raffinare.length)}</div>
              <div className="tenue piccolo">
                {t('+{isk} ISK rispetto a venderle grezze', {
                  isk: breve(consigli.raffinare.reduce((s, r) => s + r.raffinato - r.grezzo, 0)),
                })}
              </div>
            </div>
            <div className="riquadro">
              <div className="etichetta">🏭 {t('Da costruire')}</div>
              <div className="valore">{industria ? '…' : formattaNumero(consigli.costruire.length)}</div>
              <div className="tenue piccolo">
                {industria
                  ? t('cerco…')
                  : t('+{isk} ISK rispetto a vendere', {
                      isk: breve(Math.max(0, ...consigli.costruire.map((c) => c.k.calcolo.profitto))),
                    })}
              </div>
            </div>
          </div>
          {consigli.senzaPermesso && (
            <p className="tenue piccolo">
              {t('Per controllare rocce e materiali serve il permesso del magazzino: esci e rifai il login una volta.')}
            </p>
          )}

          <div className="pannello blocco">
            <h3>💰 {t('Da vendere')}</h3>
            {consigli.vendere.length === 0 ? (
              <p className="tenue">{t('Niente da vendere: tutto quello che vale qualcosa è già in vendita.')}</p>
            ) : (
              <ul className="elenco-acquisti">
                {consigli.vendere.map((v, i) => (
                  <Vendere key={`${v.typeId}:${v.luogoId}`} v={v} aperta={i === 0} tasse={tasse} ordiniLiberi={ordiniLiberi} />
                ))}
              </ul>
            )}
          </div>

          <div className="pannello blocco">
            <h3>⚗ {t('Da raffinare')}</h3>
            {consigli.raffinare.length === 0 ? (
              <p className="tenue">{t('Nessuna roccia rende di più raffinata: vendile così come sono.')}</p>
            ) : (
              <ul className="elenco-acquisti">
                {consigli.raffinare.map((r) => (
                  <Raffinare key={`${r.roccia.id}:${r.luogoId}`} r={r} costruire={consigli.costruire} />
                ))}
              </ul>
            )}
          </div>

          <div className="pannello blocco">
            <h3>🏭 {t('Da usare nell’industria')}</h3>
            {industria ? (
              <p className="tenue">
                <span className="rotella" aria-hidden="true" />{' '}
                {t('Cerco cosa costruire con i materiali di {luogo}…', { luogo: industria })}
              </p>
            ) : consigli.costruire.length === 0 ? (
              <p className="tenue">
                {t('Con i tuoi materiali non trovo niente da costruire che renda più che venderli: conviene venderli.')}
              </p>
            ) : (
              <ul className="elenco-acquisti">
                {consigli.costruire.map((c) => (
                  <Costruire
                    key={`${c.k.calcolo.ricetta.blueprint}:${c.luogoId}`}
                    c={c}
                    tasse={tasse}
                    ordiniLiberi={ordiniLiberi}
                    regione={hub.regione}
                    rocceDaRaffinare={consigli.raffinare.some((r) => r.luogoId === c.luogoId)}
                  />
                ))}
              </ul>
            )}
            <p className="tenue piccolo">
              {t('ME {me}, TE {te} e luogo di produzione sono quelli della scheda «Cosa costruire».', { me: imp.me, te: imp.te })}
            </p>
          </div>
        </>
      )}
    </div>
  )
}

function Vendere({
  v,
  aperta,
  tasse,
  ordiniLiberi,
}: {
  v: DaVendere
  aperta: boolean
  tasse: Tasse | null
  ordiniLiberi: { liberi: number; massimi: number } | null
}) {
  const imp = useImpostazioni()
  const hub = HUB[imp.hubIndice] ?? HUB[0]
  return (
    <li>
      <div className="ea-testa">
        <strong>
          <img src={iconaOggetto(v.typeId, 32)} alt="" width={24} height={24} className="icona-riga" /> {v.nome} ×{' '}
          {formattaNumero(v.quantita)}
        </strong>
        <span className="positivo">{breve(v.valore)} ISK</span>
      </div>
      <div className="piccolo">
        {v.nelHub ? (
          <span className="stato-ok">✔ {t('è già a {hub}: puoi metterla in vendita subito', { hub: hub.nome })}</span>
        ) : (
          <span>
            {t('È a {luogo}: portala a {hub} per venderla a questo prezzo, o vendila sul posto.', {
              luogo: v.luogo,
              hub: hub.nome,
            })}
          </span>
        )}
      </div>
      {v.usatoPer.length > 0 && (
        <div className="piccolo">
          💡 {t('Puoi anche usarla per costruire: {prodotti} (vedi «Da usare nell’industria»).', { prodotti: v.usatoPer.join(', ') })}
        </div>
      )}
      {!v.nelHub && (
        <div className="azioni">
          <Rotta destinazione={hub.stazione} nome={hub.nome} />
        </div>
      )}
      <details className="dettagli-scheda" open={aperta}>
        <summary className="piccolo">📝 {t('Scheda dell’ordine di vendita')}</summary>
        <SchedaVendita
          d={{
            typeId: v.typeId,
            nome: v.nome,
            luogo: hub.nomeStazione,
            regioneId: hub.regione,
            pezzi: v.quantita,
            prezzoConsigliato: v.prezzoConsigliato,
            prezzoAcquisto: v.costoMedio,
          }}
          tasse={tasse ?? undefined}
          ordiniLiberi={ordiniLiberi}
        />
        {v.costoMedio === null && (
          <p className="tenue piccolo">{t('Non so quanto l’hai pagata: il guadagno non è calcolato.')}</p>
        )}
      </details>
    </li>
  )
}

function Raffinare({ r, costruire }: { r: DaRaffinare; costruire: DaCostruire[] }) {
  const usi = costruire.filter((c) => c.luogoId === r.luogoId && c.dallaRaffinazione)
  const nomiUsi = [...new Set(usi.map((c) => c.nomi[c.k.calcolo.ricetta.prodotto] ?? String(c.k.calcolo.ricetta.prodotto)))]
  return (
    <li>
      <div className="ea-testa">
        <strong>
          <img src={iconaOggetto(r.roccia.id, 32)} alt="" width={24} height={24} className="icona-riga" /> {r.roccia.nome} ×{' '}
          {formattaNumero(r.quantita)}
        </strong>
        <span className="positivo">{t('+{isk} ISK', { isk: breve(r.raffinato - r.grezzo) })}</span>
      </div>
      <div className="piccolo">
        {t('Grezza vale {grezzo} ISK, raffinata {raffinato} ISK (resa {resa}). Si trova a {luogo}.', {
          grezzo: breve(r.grezzo),
          raffinato: breve(r.raffinato),
          resa: percento(r.resa),
          luogo: r.luogo,
        })}
      </div>
      <details className="dettagli-scheda">
        <summary className="piccolo">🎮 {t('Come raffinarla, passo per passo')}</summary>
        <ol className="passi-gioco piccolo">
          <li>
            {t('Vai a {luogo}. Serve una stazione o una struttura con il servizio di raffinazione (Reprocessing Plant).', {
              luogo: r.luogo,
            })}
          </li>
          <li>{t('Apri l’hangar, seleziona {roccia}, fai clic destro e scegli «Reprocess».', { roccia: r.roccia.nome })}</li>
          <li>
            {t(
              'Nella finestra controlla la resa: con le tue skill dovrebbe essere circa {resa}. Se è molto diversa, correggi la resa base in Mining → Cosa farne.',
              { resa: percento(r.resa) },
            )}
          </li>
          <li>
            {r.avanzo > 0
              ? t('Premi «Reprocess». Si raffinano {porzioni} porzioni da {porzione} pezzi; {avanzo} pezzi restano grezzi.', {
                  porzioni: formattaNumero(r.porzioni),
                  porzione: formattaNumero(r.roccia.porzione),
                  avanzo: formattaNumero(r.avanzo),
                })
              : t('Premi «Reprocess». Si raffinano {porzioni} porzioni da {porzione} pezzi.', {
                  porzioni: formattaNumero(r.porzioni),
                  porzione: formattaNumero(r.roccia.porzione),
                })}
          </li>
          <li>
            {nomiUsi.length
              ? t('Con i materiali puoi costruire {prodotti} (vedi «Da usare nell’industria»), oppure venderli.', {
                  prodotti: nomiUsi.join(', '),
                })
              : t('Poi vendi i materiali: al prossimo aggiornamento li trovi in «Da vendere» con la loro scheda.')}
          </li>
        </ol>
        <div className="piccolo">
          <b>{t('Otterrai circa:')}</b>
          <ul className="materiali-ottenuti">
            {r.materiali
              .filter((m) => m.quantita > 0)
              .map((m) => (
                <li key={m.id}>
                  {m.nome} × {formattaNumero(m.quantita)}
                  {m.valore !== null && <span className="tenue"> · {breve(m.valore)} ISK</span>}
                </li>
              ))}
          </ul>
        </div>
      </details>
    </li>
  )
}

function Costruire({
  c,
  tasse,
  ordiniLiberi,
  regione,
  rocceDaRaffinare,
}: {
  c: DaCostruire
  tasse: Tasse | null
  ordiniLiberi: { liberi: number; massimi: number } | null
  regione: number
  rocceDaRaffinare: boolean
}) {
  const imp = useImpostazioni()
  const hub = HUB[imp.hubIndice] ?? HUB[0]
  const [messaggio, setMessaggio] = useState<string | null>(null)
  const k = c.k
  const calc = k.calcolo
  const r = calc.ricetta
  const nome = (id: number) => c.nomi[id] ?? String(id)
  const prodotto = nome(r.prodotto)
  const blueprint = nome(r.blueprint)
  const giorniPerVendere = Math.ceil(calc.pezzi / Math.max(1e-9, k.vendutiAlGiorno * INDUSTRIA.quotaMercato))
  const multibuy = k.daComprare.map((m) => `${nome(m.id)} ${m.quantita}`).join('\n')

  return (
    <li>
      <div className="ea-testa">
        <strong>
          <img src={iconaOggetto(r.prodotto, 32)} alt="" width={24} height={24} className="icona-riga" /> {prodotto} ×{' '}
          {formattaNumero(calc.pezzi)}
        </strong>
        <span className="positivo">{t('+{isk} ISK rispetto a vendere', { isk: breve(calc.profitto) })}</span>
      </div>
      <div className="piccolo">
        {t('{run} run a {luogo}, circa {tempo}. Copre il {quota} del costo con i tuoi materiali; se ne vendono {n} al giorno.', {
          run: formattaNumero(k.run),
          luogo: c.luogo,
          tempo: durata(calc.secondi),
          quota: percento(k.quota),
          n: formattaNumero(Math.round(k.vendutiAlGiorno)),
        })}
      </div>
      {c.skillMancanti.length > 0 && (
        <div className="piccolo negativo">
          ⚠{' '}
          {t('Prima ti servono queste skill: {elenco}.', {
            elenco: c.skillMancanti.map((s) => `${s.nome} ${s.lv} (${t('hai {n}', { n: s.hai })})`).join(', '),
          })}
        </div>
      )}
      {giorniPerVendere > 14 && (
        <div className="piccolo negativo">
          ⚠{' '}
          {t('Mercato piccolo per tanti pezzi: per venderli tutti senza far crollare il prezzo servono circa {n} giorni. Puoi fare meno run.', {
            n: formattaNumero(giorniPerVendere),
          })}
        </div>
      )}

      <details className="dettagli-scheda">
        <summary className="piccolo">🎮 {t('Cosa fare, passo per passo')}</summary>
        <dl className="sv-conti piccolo">
          <dt>{t('Materiali (al prezzo di mercato)')}</dt>
          <dd>{formattaIsk(calc.costoMateriali)}</dd>
          <dt>{t('Costo del lavoro')}</dt>
          <dd>{formattaIsk(calc.costoLavoro)}</dd>
          <dt>{t('Ricavo dalla vendita (tasse tolte)')}</dt>
          <dd>{formattaIsk(calc.ricavo)}</dd>
          <dt className="sv-forte">{t('In più rispetto a vendere i materiali')}</dt>
          <dd className="sv-forte positivo">{formattaIsk(calc.profitto)}</dd>
        </dl>
        <ol className="passi-gioco piccolo">
          {calc.mio ? (
            <li className="stato-ok">
              ✔ {t('Il blueprint «{bp}» ce l’hai (ME {me}): portalo a {luogo} se è altrove.', { bp: blueprint, me: calc.mio.me, luogo: c.luogo })}
            </li>
          ) : (
            <li>
              {c.prezzoBlueprint
                ? t('Compra il blueprint «{bp}» al mercato (circa {prezzo} ISK) e portalo a {luogo}.', {
                    bp: blueprint,
                    prezzo: breve(c.prezzoBlueprint),
                    luogo: c.luogo,
                  })
                : t('Compra il blueprint «{bp}» (al mercato o nei contratti) e portalo a {luogo}.', { bp: blueprint, luogo: c.luogo })}
            </li>
          )}
          {c.dallaRaffinazione && (
            <li>
              {rocceDaRaffinare
                ? t('Raffina prima le rocce (vedi «Da raffinare»): servono anche quei materiali.')
                : t('Raffina prima le rocce che hai a {luogo}: venderle raffinate non conviene, ma per costruire questo sì.', {
                    luogo: c.luogo,
                  })}
            </li>
          )}
          <li>
            {t('Materiali tuoi che usi: {elenco}.', {
              elenco: k.usati.map((m) => `${nome(m.id)} × ${formattaNumero(m.quantita)}`).join(', '),
            })}
          </li>
          {k.daComprare.length > 0 && (
            <li>
              {t('Compra quelli che mancano con «Multibuy» nella finestra del mercato: {elenco}.', {
                elenco: k.daComprare.map((m) => `${nome(m.id)} × ${formattaNumero(m.quantita)}`).join(', '),
              })}{' '}
              <button
                className="collegamento"
                onClick={async () =>
                  setMessaggio(
                    (await copia(multibuy))
                      ? t('Lista copiata: incollala in Multibuy con Ctrl+V.')
                      : t('Non riesco a copiare: scrivi la lista a mano'),
                  )
                }
              >
                {t('Copia la lista per Multibuy')}
              </button>
            </li>
          )}
          <li>
            {t(
              'Apri la finestra Industry (Alt+S), scegli il blueprint, attività «Manufacturing», {run} run; Input e Output nell’hangar di {luogo}. Il lavoro costa circa {costo} ISK: premi «Start».',
              { run: formattaNumero(k.run), luogo: c.luogo, costo: breve(calc.costoLavoro) },
            )}
          </li>
          <li>{t('Dopo circa {tempo} premi «Deliver» nella scheda «Jobs».', { tempo: durata(calc.secondi) })}</li>
          <li>{t('Vendi i {n} {prodotto}: ecco la scheda dell’ordine di vendita.', { n: formattaNumero(calc.pezzi), prodotto })}</li>
        </ol>
        {messaggio && (
          <p className="messaggio" role="status">
            {messaggio}
          </p>
        )}
        <SchedaVendita
          d={{
            typeId: r.prodotto,
            nome: prodotto,
            luogo: hub.nomeStazione,
            regioneId: regione,
            pezzi: calc.pezzi,
            prezzoConsigliato: calc.prezzoVendita > 0 ? prezzoSotto(calc.prezzoVendita) : null,
            prezzoAcquisto: calc.pezzi > 0 ? calc.costo / calc.pezzi : null,
          }}
          tasse={tasse ?? undefined}
          ordiniLiberi={ordiniLiberi}
        />
      </details>
    </li>
  )
}
