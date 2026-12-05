import { useCallback, useEffect, useState } from 'react'
import { formattaBreve as breve, formattaIsk, formattaNumero } from './lib/esi'
import { locale, t } from './lib/lingua'
import { cambiaImpostazioni, useImpostazioni } from './lib/impostazioni'
import { caricaPiano, type Attivita, type Piano, type VocePiano } from './lib/pianoSkill'

const ORA = 3_600_000

/** Tempo di allenamento a parole: minuti, ore, oppure giorni e ore. */
function durata(ms: number): string {
  if (ms <= 0) return t('pronta')
  if (ms < ORA) return t('{n} minuti', { n: formattaNumero(Math.max(1, Math.round(ms / 60_000))) })
  const ore = (n: number) => (n === 1 ? t('1 ora') : t('{n} ore', { n }))
  if (ms < 24 * ORA) return ore(Math.max(1, Math.round(ms / ORA)))
  const g = Math.floor(ms / (24 * ORA))
  const h = Math.round((ms % (24 * ORA)) / ORA)
  const giorni = g === 1 ? t('1 giorno') : t('{n} giorni', { n: formattaNumero(g) })
  return h ? t('{giorni} e {ore}', { giorni, ore: ore(h) }) : giorni
}

const quando = (iso: string) => new Date(iso).toLocaleString(locale, { dateStyle: 'short', timeStyle: 'short' })

const ATTIVITA: { id: Attivita; icona: string; nome: string; nota: string }[] = [
  { id: 'trading', icona: '💰', nome: t('Trading'), nota: t('Comprare e vendere al mercato: tasse più basse e più ordini.') },
  { id: 'industria', icona: '🏭', nome: t('Industria'), nota: t('Costruire oggetti e fare ricerca sui blueprint.') },
  { id: 'mining', icona: '⛏️', nome: t('Mining'), nota: t('Estrarre minerale e ghiaccio e raffinarli.') },
  { id: 'risorse', icona: '♻️', nome: t('Processo di risorse'), nota: t('Raffinare minerale, ghiaccio, rocce lunari e rottami, e fare reazioni: più materiali da ogni roccia.') },
  { id: 'trasporto', icona: '🚚', nome: t('Trasporto'), nota: t('Navi da carico, Blockade Runner e Freighter: portare la merce da un hub all’altro.') },
  { id: 'pi', icona: '🪐', nome: t('Pianeti (PI)'), nota: t('Planetary Interaction: colonie sui pianeti che producono materiali da sole.') },
  { id: 'ricerca', icona: '🔬', nome: t('Ricerca e invenzione'), nota: t('Migliorare i blueprint (ME e TE) e inventare i blueprint T2.') },
  { id: 'pve', icona: '🎯', nome: t('PvE'), nota: t('Missioni e anomalie contro gli NPC: droni, difesa e paga delle missioni.') },
  { id: 'pvp', icona: '⚔️', nome: t('PvP'), nota: t('Combattere contro altri giocatori. Torrette e missili insieme: allena le armi della tua nave.') },
  { id: 'esplorazione', icona: '🔭', nome: t('Esplorazione'), nota: t('Trovare siti con le sonde e aprire i contenitori di dati e reliquie.') },
  { id: 'salvage', icona: '🛠️', nome: t('Salvage e Abyssal'), nota: t('Recuperare materiali dai relitti, montare i rig e affrontare i siti Abyssal.') },
  { id: 'basi', icona: '🧰', nome: t('Base'), nota: t('Skill utili con qualsiasi nave: montaggio, capacitore, velocità e resistenza.') },
]

export default function PianoSkill({ characterId }: { characterId: number }) {
  const attivita = useImpostazioni().attivitaSkill
  const scelta = ATTIVITA.find((a) => a.id === attivita) ?? ATTIVITA[0]
  const [piano, setPiano] = useState<Piano | null>(null)
  const [errore, setErrore] = useState<string | null>(null)
  const [caricamento, setCaricamento] = useState(false)

  const carica = useCallback(
    async (rileggi: boolean) => {
      setCaricamento(true)
      try {
        setPiano(await caricaPiano(characterId, scelta.id, rileggi))
        setErrore(null)
      } catch (e) {
        setErrore((e as Error).message)
      } finally {
        setCaricamento(false)
      }
    },
    [characterId, scelta.id],
  )

  useEffect(() => {
    carica(false)
  }, [carica])

  return (
    <section className="piano-skill">
      <div className="ordini-testata">
        <h2>{t('Piano skill')}</h2>
        <button onClick={() => carica(true)} disabled={caricamento}>
          {caricamento ? t('Calcolo…') : t('Aggiorna')}
        </button>
      </div>
      <p className="tenue piccolo">
        {t('Quale skill allenare dopo, quanto ci metti e quanto ti fa guadagnare. Le skill le alleni tu nel gioco.')}
      </p>

      <fieldset className="scelta-attivita">
        <legend>{t('Cosa vuoi fare nel gioco?')}</legend>
        <div className="attivita-pulsanti">
          {ATTIVITA.map((a) => (
            <button
              key={a.id}
              type="button"
              aria-pressed={a.id === scelta.id}
              className={a.id === scelta.id ? 'attiva' : ''}
              onClick={() => cambiaImpostazioni({ attivitaSkill: a.id })}
            >
              <span aria-hidden="true">{a.icona}</span> {a.nome}
            </button>
          ))}
        </div>
        <p className="tenue piccolo">{scelta.nota}</p>
      </fieldset>

      {errore && (
        <div className="errore" role="alert">
          {errore}
        </div>
      )}
      {(!piano || piano.attivita !== scelta.id) && !errore && <p className="tenue">{t('Calcolo…')}</p>}

      {piano && piano.attivita === scelta.id && (
        <>
          <div className="pannello blocco">
            <h3>{t('Il consiglio')}</h3>
            {piano.consigliata ? (
              <div className="prossimo-traguardo">
                <span className="medaglia" aria-hidden="true">
                  🎓
                </span>
                <div>
                  <div className="etichetta">
                    {piano.perche === 'isk' ? t('Allena questa per prima') : t('Allena questa per prima: è la più importante che ti manca')}
                  </div>
                  <strong>
                    {piano.consigliata.info.nome} {piano.consigliata.prossimo}
                  </strong>{' '}
                  — {piano.consigliata.vantaggio}
                  <div className="piano-dati">
                    {piano.perche === 'isk' && (
                      <span className="positivo">
                        {t('+{isk} ISK al mese', { isk: breve(piano.consigliata.iskMese ?? 0) })}
                      </span>
                    )}
                    <span>⏱ {durata(piano.consigliata.tempoMs ?? 0)}</span>
                    {piano.consigliata.inCoda !== null && piano.consigliata.inCoda >= piano.consigliata.prossimo! && (
                      <span className="stato-ok">✔ {t('già in coda')}</span>
                    )}
                  </div>
                </div>
              </div>
            ) : piano.totaleMs === 0 ? (
              <p className="stato-ok">✔ {t('Hai già tutte le skill di questa attività al livello consigliato. Ottimo lavoro!')}</p>
            ) : (
              <p className="tenue">
                {t('Le skill che ti mancano sono già in coda oppure ti servono prima altre skill: guarda l’elenco qui sotto.')}
              </p>
            )}
            <Avanzamento piano={piano} />
            {piano.attivita === 'trading' && piano.ordini.usati >= piano.ordini.massimo * 0.8 && (
              <p className="avviso-ordini" role="status">
                ⚠{' '}
                {t('Usi {usati} ordini su {massimo}: per averne di più allena Trade, Retail, Wholesale o Tycoon.', piano.ordini)}
              </p>
            )}
            <p className="tenue piccolo">
              {piano.attivita === 'trading'
                ? t(
                'Gli ISK al mese vengono dalle tue vendite degli ultimi 30 giorni: incassato {incasso}, commissioni pagate {commissioni}. I tempi sono una stima dai tuoi attributi e dai punti skill che hai già.',
                { incasso: formattaIsk(piano.incasso30), commissioni: formattaIsk(piano.commissioni30) },
              )
                : t('Le skill sono in ordine di importanza per questa attività. I tempi sono una stima dai tuoi attributi e dai punti skill che hai già.')}
              {piano.alpha && ' ' + t("Account Alpha: l'allenamento va a metà velocità e alcune skill si fermano a un livello basso.")}
            </p>
          </div>

          <div className="pannello blocco">
            <h3>{t('Skill per: {attivita}', { attivita: scelta.nome })}</h3>
            <p className="tenue piccolo">
              {t('Gli account Alpha (gratis) possono allenare solo una parte delle skill, e alcune solo fino a un certo livello. Le Omega (con abbonamento) le allenano tutte fino al 5.')}
              {piano.alpha && ' ' + t('Il tuo account è Alpha: ti consiglio solo quello che puoi allenare adesso.')}
            </p>
            {(() => {
              const perAlpha = piano.voci.filter((v) => v.limiteAlpha !== 0)
              const soloOmega = piano.voci.filter((v) => v.limiteAlpha === 0)
              return (
                <>
                  {perAlpha.length > 0 && (
                    <>
                      <h4 className="gruppo-clone">
                        <span className="clone clone-alpha">α</span> {t('Per Alpha e Omega')}{' '}
                        <span className="tenue piccolo">({perAlpha.length})</span>
                      </h4>
                      <ul className="elenco piano-elenco">
                        {perAlpha.map((v) => (
                          <RigaSkill key={v.info.id} v={v} consigliata={v === piano.consigliata} alpha={piano.alpha} />
                        ))}
                      </ul>
                    </>
                  )}
                  {soloOmega.length > 0 && (
                    <>
                      <h4 className="gruppo-clone">
                        <span className="clone clone-omega">Ω</span> {t('Solo Omega')}{' '}
                        <span className="tenue piccolo">({soloOmega.length})</span>
                      </h4>
                      <ul className="elenco piano-elenco">
                        {soloOmega.map((v) => (
                          <RigaSkill key={v.info.id} v={v} consigliata={v === piano.consigliata} alpha={piano.alpha} />
                        ))}
                      </ul>
                    </>
                  )}
                </>
              )
            })()}
          </div>

          <Coda piano={piano} />
        </>
      )}
    </section>
  )
}

/** Etichetta Alpha/Omega di una skill, sempre con il testo e non solo il colore. */
function Clone({ limite }: { limite: number | null }) {
  if (limite === null) return null
  if (limite === 0) return <span className="clone clone-omega">Ω {t('solo Omega')}</span>
  if (limite >= 5) return <span className="clone clone-alpha">α {t('Alpha: tutti i livelli')}</span>
  return <span className="clone clone-alpha">α {t('Alpha fino al livello {lv}', { lv: limite })}</span>
}

function RigaSkill({ v, consigliata, alpha }: { v: VocePiano; consigliata: boolean; alpha: boolean }) {
  const inCoda = v.prossimo !== null && v.inCoda !== null && v.inCoda >= v.prossimo
  const oltreAlpha = alpha && v.limiteAlpha !== null && v.prossimo !== null && v.prossimo > v.limiteAlpha
  return (
    <li className={`piano-riga ${consigliata ? 'consigliata' : ''}`}>
      <div className="piano-testa">
        <strong>{v.info.nome}</strong>
        <span className="piano-livello">
          {v.prossimo === null
            ? '✔ ' + t('livello {lv}', { lv: 5 })
            : t('livello {lv} → {prossimo}', { lv: v.allenato, prossimo: v.prossimo })}
          {' · '}
          {v.obiettivoPossibile > 0 && v.allenato >= v.obiettivoPossibile ? (
            <span className="stato-ok">✔ {t('obiettivo {lv} raggiunto', { lv: v.obiettivoPossibile })}</span>
          ) : v.obiettivoPossibile > 0 && v.obiettivoPossibile < v.obiettivo ? (
            t('obiettivo {lv} (con Omega {omega})', { lv: v.obiettivoPossibile, omega: v.obiettivo })
          ) : (
            t('obiettivo {lv}', { lv: v.obiettivo })
          )}
        </span>
      </div>
      <div className="piccolo">{v.vantaggio}</div>
      <div className="piccolo">
        <Clone limite={v.limiteAlpha} />
      </div>
      {oltreAlpha && (
        <div className="piccolo da-sbloccare">
          🔒{' '}
          {v.limiteAlpha === 0
            ? t('Con il tuo account Alpha non puoi allenarla: serve Omega.')
            : t('Con il tuo account Alpha arrivi al livello {lv}: per andare oltre serve Omega.', { lv: v.limiteAlpha! })}
        </div>
      )}
      {v.prossimo !== null && (
        <div className="piano-dati piccolo">
          {v.iskMese !== null && v.iskMese > 0 && (
            <span className="positivo">{t('+{isk} ISK al mese', { isk: breve(v.iskMese) })}</span>
          )}
          {v.tempoMs !== null && <span>⏱ {durata(v.tempoMs)}</span>}
          {inCoda && <span className="stato-ok">✔ {t('già in coda')}</span>}
          {consigliata && <span className="etichetta-consigliata">🎓 {t('consigliata')}</span>}
        </div>
      )}
      {v.mancano.length > 0 && (
        <div className="piccolo da-sbloccare">
          🔒 {t('Prima ti serve: {skill}', { skill: v.mancano.map((m) => `${m.nome} ${m.livello}`).join(', ') })}
        </div>
      )}
      {v.allenato > v.livello && (
        <div className="piccolo tenue">
          {t('Allenata al livello {allenato}, ma con Alpha ne usi il {lv}.', { allenato: v.allenato, lv: v.livello })}
        </div>
      )}
    </li>
  )
}

/** Quante skill sono già al livello consigliato e quanto allenamento manca per tutte. */
function Avanzamento({ piano }: { piano: Piano }) {
  // Con un account Alpha conto solo le skill che può allenare, fino al livello che può raggiungere
  const contano = piano.voci.filter((v) => v.obiettivoPossibile > 0)
  const fatte = contano.filter((v) => v.allenato >= v.obiettivoPossibile).length
  const tot = contano.length
  return (
    <div className="avanzamento-attivita">
      <div className="barra sottile" aria-hidden="true">
        <div className="barra-piena" style={{ width: `${tot ? (fatte / tot) * 100 : 0}%` }} />
      </div>
      <p className="piccolo">
        {t('{fatte} skill su {tot} al livello consigliato', { fatte, tot })}
        {piano.totaleMs > 0 && <> · {t('per arrivarci tutte: circa {tempo} di allenamento', { tempo: durata(piano.totaleMs) })}</>}
        {piano.totaleMs > 0 && piano.voci.some((v) => v.mancano.length) && ' ' + t('(più le skill da sbloccare prima)')}
      </p>
    </div>
  )
}

function Coda({ piano }: { piano: Piano }) {
  const c = piano.coda
  return (
    <div className="pannello blocco">
      <h3>{t('Coda di allenamento')}</h3>
      {c === null ? (
        <p>
          <b>
            {t('Per vedere la coda esci e rifai il login una volta: il programma chiede un permesso nuovo, solo per leggerla.')}
          </b>
        </p>
      ) : c.length === 0 ? (
        <p className="tenue">{t('La coda è vuota: nel gioco non stai allenando niente.')}</p>
      ) : (
        <>
          <p>
            {t('In allenamento: {skill} {lv}', { skill: c[0].nome, lv: c[0].livello })}{' '}
            {c[0].fine ? (
              <b>{t('finisce il {quando}', { quando: quando(c[0].fine) })}</b>
            ) : (
              <b className="negativo">{t('coda in pausa')}</b>
            )}
          </p>
          {c.length > 1 && (
            <ol className="coda-skill piccolo">
              {c.slice(1, 10).map((x, i) => (
                <li key={i}>
                  <span>
                    {x.nome} {x.livello}
                  </span>
                  <span className="tenue">{x.fine ? quando(x.fine) : t('in pausa')}</span>
                </li>
              ))}
            </ol>
          )}
          {c.length > 10 && <p className="tenue piccolo">{t('…e altre {n} in coda.', { n: c.length - 10 })}</p>}
          {c[c.length - 1].fine && (
            <p className="tenue piccolo">{t('La coda finisce il {quando}.', { quando: quando(c[c.length - 1].fine!) })}</p>
          )}
        </>
      )}
    </div>
  )
}
