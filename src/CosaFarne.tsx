import { useEffect, useMemo, useState } from 'react'
import CampiRaffinazione, { ProfiloLuogo } from './CampiRaffinazione'
import { parametriPer } from './lib/profiliRaffinazione'
import { HUB, INDUSTRIA } from './config'
import { caricaMieiBlueprint, type MieiBlueprint } from './lib/blueprint'
import {
  analizza,
  caricaDepositi,
  cosaCostruire,
  usiDeiMateriali,
  type Costruzione,
  type Deposito,
  type UsoMateriale,
} from './lib/cosaFarne'
import { formattaBreve as breve, formattaNumero, iconaOggetto } from './lib/esi'
import { cambiaImpostazioni, useImpostazioni } from './lib/impostazioni'
import { t } from './lib/lingua'
import { prezziMinerale, type DatiMinerale, type Lato } from './lib/minerale'
import { caricaSkill, type Skill } from './lib/skill'
import { tasseDelPersonaggio } from './lib/tasse'

const UGUALE = 0.02 // sotto il 2% di differenza le due strade valgono uguale

export default function CosaFarne({ characterId }: { characterId: number }) {
  const imp = useImpostazioni()
  const hub = HUB[imp.hubIndice] ?? HUB[0]
  const [lato, setLato] = useState<Lato>('subito')
  const [depositi, setDepositi] = useState<Deposito[] | null | undefined>(undefined) // null = manca il permesso
  const [dati, setDati] = useState<DatiMinerale | null>(null)
  const [scelto, setScelto] = useState<number | null>(null)
  const [skill, setSkill] = useState<Skill | null>(null)
  const [prezzi, setPrezzi] = useState<Map<number, number> | null>(null)
  const [usi, setUsi] = useState<Map<number, UsoMateriale> | null>(null)
  const [errore, setErrore] = useState<string | null>(null)
  const [costruire, setCostruire] = useState<{ proposte: Costruzione[]; nomi: Record<number, string> } | null>(null)
  const [cerco, setCerco] = useState<string | null>(null)

  useEffect(() => {
    let vivo = true
    Promise.all([caricaDepositi(characterId), caricaSkill(characterId).catch(() => null)])
      .then(([d, s]) => {
        if (!vivo) return
        setSkill(s)
        if (!d) return setDepositi(null)
        setDati(d.dati)
        setDepositi(d.depositi)
      })
      .catch((e: Error) => vivo && setErrore(e.message))
    return () => {
      vivo = false
    }
  }, [characterId])

  // Prezzi di tutte le rocce e di tutti i materiali che compaiono nei depositi
  useEffect(() => {
    if (!depositi || !dati) return
    let vivo = true
    setPrezzi(null)
    const perId = new Map(dati.rocce.map((r) => [r.id, r]))
    const ids = new Set<number>()
    depositi.forEach((d) => {
      d.rocce.forEach((p) => {
        ids.add(p.typeId)
        perId.get(p.typeId)?.materiali.forEach((m) => ids.add(m.id))
      })
      d.materiali.forEach((p) => ids.add(p.typeId))
    })
    if (!ids.size) return setPrezzi(new Map())
    prezziMinerale(hub, [...ids], lato)
      .then((p) => vivo && setPrezzi(p))
      .catch((e: Error) => vivo && setErrore(e.message))
    return () => {
      vivo = false
    }
  }, [depositi, dati, hub, lato])

  // Il deposito con più roba, all'inizio
  const deposito = useMemo(() => {
    if (!depositi?.length) return null
    return depositi.find((d) => d.id === scelto) ?? [...depositi].sort((a, b) => b.rocce.length + b.materiali.length - (a.rocce.length + a.materiali.length))[0]
  }, [depositi, scelto])

  // Resa e tassa del posto dove sta la merce (o quelle generali, se il posto non ne ha)
  const raff = parametriPer(deposito?.id ?? null, imp.profiliRaffinazione, { resa: imp.resaBaseRaffinazione, tassa: imp.tassaRaffinazione })
  const analisi = useMemo(
    () => (deposito && dati && prezzi ? analizza(deposito, dati, skill, prezzi, raff.resa, raff.tassa) : null),
    [deposito, dati, prezzi, skill, raff.resa, raff.tassa],
  )

  useEffect(() => {
    if (!analisi) return
    let vivo = true
    usiDeiMateriali(analisi.materiali.map((m) => m.id))
      .then((u) => vivo && setUsi(u))
      .catch(() => {})
    return () => {
      vivo = false
    }
  }, [analisi])

  // Cambiando deposito o parametri la ricerca vecchia non vale più
  useEffect(() => setCostruire(null), [analisi, hub])

  const cerca = async () => {
    if (!analisi) return
    setCerco(t('Carico le ricette dei blueprint…'))
    try {
      const scorta = new Map(analisi.materiali.map((m) => [m.id, m.hangar + m.daRaffinare]))
      const p = caricaMieiBlueprint(characterId)
      const [tasse, miei] = await Promise.all([tasseDelPersonaggio(characterId, hub.stazione), p ? p.catch(() => null) : Promise.resolve(null as MieiBlueprint | null)])
      const alpha = skill ? [...skill.values()].some((s) => s.allenato > s.attivo) : false
      setCostruire(
        await cosaCostruire(
          scorta,
          {
            hub,
            sistema: imp.base?.sistemaId ?? hub.sistema,
            me: imp.me,
            te: imp.te,
            alpha,
            modoVendita: imp.venditaIndustria,
            tasse,
            skill,
            miei,
          },
          (fase) => setCerco(fase === 'prezzi' ? t('Prezzi di materiali e prodotti…') : t('Controllo quanto si vende ogni prodotto…')),
        ),
      )
      setErrore(null)
    } catch (e) {
      setErrore((e as Error).message)
    } finally {
      setCerco(null)
    }
  }

  return (
    <section className="cosa-farne">
      <h2>{t('Cosa farne del minerale')}</h2>
      <p className="tenue piccolo">
        {t(
          'Le rocce e i materiali che hai in hangar: se conviene venderli grezzi o raffinarli, a cosa servono e cosa puoi costruirci guadagnando di più. Raffinare, costruire e vendere lo fai tu nel gioco.',
        )}
      </p>

      {errore && (
        <div className="errore" role="alert">
          {errore}
        </div>
      )}
      {depositi === undefined && !errore && <p className="tenue">{t('Calcolo…')}</p>}
      {depositi === null && (
        <p>
          <b>{t('Per vedere il magazzino esci e rifai il login una volta: il programma chiede un permesso nuovo, solo per leggerlo.')}</b>
        </p>
      )}
      {depositi && depositi.length === 0 && (
        <p className="tenue">{t('Nel tuo hangar non ci sono rocce né materiali di raffinazione.')}</p>
      )}

      {depositi && depositi.length > 0 && deposito && (
        <>
          <div className="filtri">
            <label>
              <span className="etichetta">{t('Dove sono')}</span>
              <select value={deposito.id} onChange={(e) => setScelto(Number(e.target.value))}>
                {depositi.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.nome}
                  </option>
                ))}
              </select>
            </label>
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
            <CampiRaffinazione />
          </div>
          {deposito && <ProfiloLuogo key={deposito.id} luogo={deposito.id} nome={deposito.nome} />}

          {!analisi ? (
            <p className="tenue">{t('Calcolo…')}</p>
          ) : (
            <>
              <div className="riepilogo">
                <div className="riquadro">
                  <div className="etichetta">{t('Vendendo tutto così com’è')}</div>
                  <div className="valore">{breve(analisi.totaleGrezzo)} ISK</div>
                </div>
                <div className="riquadro raggiunto">
                  <div className="etichetta">{t('Raffinando dove conviene')}</div>
                  <div className="valore positivo">{breve(analisi.totaleMigliore)} ISK</div>
                </div>
              </div>

              {analisi.rocce.length > 0 && (
                <div className="pannello blocco">
                  <h3>{t('1. Le rocce: grezze o raffinate?')}</h3>
                  <ul className="elenco preferiti-elenco">
                    {analisi.rocce.map((r) => {
                      const d = r.confronto.differenza
                      return (
                        <li key={r.pila.typeId} className="preferito">
                          <img src={iconaOggetto(r.pila.typeId)} alt="" width={40} height={40} />
                          <div className="preferito-corpo">
                            <div className="piano-testa">
                              <strong>
                                {r.pila.nome} × {formattaNumero(r.pila.quantita)}
                              </strong>
                              {d === null ? (
                                <span className="tenue">{t('mancano i prezzi (o ci sono pochi ordini)')}</span>
                              ) : d > UGUALE ? (
                                <span className="positivo">⚗ {t('Raffinala')}</span>
                              ) : d < -UGUALE ? (
                                <span>💰 {t('Vendila grezza')}</span>
                              ) : (
                                <span className="tenue">= {t('Più o meno uguale')}</span>
                              )}
                            </div>
                            <div className="piano-dati piccolo">
                              {r.grezzo !== null && <span>{t('grezza: {isk} ISK', { isk: breve(r.grezzo) })}</span>}
                              {r.raffinato !== null && <span>{t('raffinata: {isk} ISK', { isk: breve(r.raffinato) })}</span>}
                              <span className="tenue">{t('resa {p}', { p: formattaNumero(Math.round(r.confronto.resa * 1000) / 10) + '%' })}</span>
                            </div>
                          </div>
                        </li>
                      )
                    })}
                  </ul>
                </div>
              )}

              <div className="pannello blocco">
                <h3>{t('2. I materiali: cosa hai e a cosa servono')}</h3>
                <p className="tenue piccolo">{t('Quelli già in hangar più quelli che otterresti raffinando tutte le rocce qui sopra.')}</p>
                <ul className="elenco preferiti-elenco">
                  {analisi.materiali.map((m) => {
                    const u = usi?.get(m.id)
                    return (
                      <li key={m.id} className="preferito">
                        <img src={iconaOggetto(m.id)} alt="" width={40} height={40} />
                        <div className="preferito-corpo">
                          <div className="piano-testa">
                            <strong>
                              {m.nome} × {formattaNumero(m.hangar + m.daRaffinare)}
                            </strong>
                            {m.valore !== null && <span className="positivo">{breve(m.valore)} ISK</span>}
                          </div>
                          <div className="piano-dati piccolo tenue">
                            {m.hangar > 0 && <span>{t('in hangar: {n}', { n: formattaNumero(m.hangar) })}</span>}
                            {m.daRaffinare > 0 && <span>{t('dalla raffinazione: {n}', { n: formattaNumero(m.daRaffinare) })}</span>}
                          </div>
                          {u && (
                            <div className="piccolo">
                              {u.ricette === 0
                                ? t('Non entra in nessuna ricetta di produzione: si usa nelle reazioni o si vende.')
                                : t('Serve in {n} ricette; è l’ingrediente principale di: {esempi}.', {
                                    n: formattaNumero(u.ricette),
                                    esempi: u.esempi.join(', '),
                                  })}
                            </div>
                          )}
                        </div>
                      </li>
                    )
                  })}
                </ul>
              </div>

              <div className="pannello blocco">
                <h3>{t('3. Cosa costruire con i tuoi materiali')}</h3>
                <p className="tenue piccolo">
                  {t(
                    'Cerco gli oggetti T1 fatti soprattutto con i tuoi materiali che rendono più che venderli. I tuoi materiali sono contati al prezzo di mercato: il guadagno è quanto ottieni in più rispetto a venderli. ME, TE e luogo di produzione sono quelli della scheda «Cosa costruire».',
                  )}
                </p>
                <button className="primario" onClick={cerca} disabled={!!cerco}>
                  {cerco ?? t('Cerca cosa costruire')}
                </button>
                {costruire && costruire.proposte.length === 0 && (
                  <p>💰 {t('Con questi materiali non trovo niente da costruire che renda più che venderli: conviene venderli.')}</p>
                )}
                {costruire && costruire.proposte.length > 0 && (
                  <ul className="elenco preferiti-elenco">
                    {costruire.proposte.map((k) => (
                      <Proposta key={k.calcolo.ricetta.blueprint} k={k} nomi={{ ...dati!.nomi, ...costruire.nomi }} />
                    ))}
                  </ul>
                )}
              </div>
              <p className="tenue piccolo">
                {t('Prezzi di {hub} da Fuzzwork Market. La resa usa le tue skill di raffinazione, la resa base e la tassa scritte qui sopra; gli impianti non sono contati.', {
                  hub: hub.nome,
                })}
              </p>
            </>
          )}
        </>
      )}
    </section>
  )
}

function Proposta({ k, nomi }: { k: Costruzione; nomi: Record<number, string> }) {
  const c = k.calcolo
  const r = c.ricetta
  // Vendendo una parte ragionevole del mercato ogni giorno (come in «Cosa costruire»)
  const giorniPerVendere = Math.ceil(c.pezzi / Math.max(1e-9, k.vendutiAlGiorno * INDUSTRIA.quotaMercato))
  const elenco = (l: { id: number; quantita: number }[]) => l.map((m) => `${nomi[m.id] ?? m.id} × ${formattaNumero(m.quantita)}`).join(', ')
  return (
    <li className="preferito buono">
      <img src={iconaOggetto(r.prodotto)} alt="" width={40} height={40} />
      <div className="preferito-corpo">
        <div className="piano-testa">
          <strong>
            {nomi[r.prodotto] ?? r.prodotto} × {formattaNumero(c.pezzi)}
          </strong>
          <span className="positivo">{t('+{isk} ISK rispetto a vendere', { isk: breve(c.profitto) })}</span>
        </div>
        <div className="piano-dati piccolo">
          <span>{t('{n} run', { n: k.run })}</span>
          <span>{t('copre il {p} del costo con i tuoi materiali', { p: formattaNumero(Math.round(k.quota * 100)) + '%' })}</span>
          <span className="tenue">{t('{n} pezzi al giorno', { n: formattaNumero(Math.round(k.vendutiAlGiorno)) })}</span>
        </div>
        {giorniPerVendere > 14 && (
          <div className="piccolo negativo">
            ⚠ {t('Mercato piccolo per tanti pezzi: per venderli tutti senza far crollare il prezzo servono circa {n} giorni. Puoi fare meno run.', { n: formattaNumero(giorniPerVendere) })}
          </div>
        )}
        <div className="piccolo tenue">{t('Usi dei tuoi: {elenco}', { elenco: elenco(k.usati) })}</div>
        {k.daComprare.length > 0 && <div className="piccolo">{t('Da comprare: {elenco}', { elenco: elenco(k.daComprare) })}</div>}
        <div className="piano-dati piccolo">
          {c.mio ? (
            <span className="stato-ok">✔ {t('Hai il blueprint (ME {me})', { me: c.mio.me })}</span>
          ) : (
            <span>{t('Il blueprint non ce l’hai: va comprato')}</span>
          )}
          {c.skillMancanti.length > 0 ? (
            <span className="negativo">{t('Ti mancano {n} skill', { n: c.skillMancanti.length })}</span>
          ) : (
            <span className="stato-ok">✔ {t('Hai le skill')}</span>
          )}
        </div>
      </div>
    </li>
  )
}
