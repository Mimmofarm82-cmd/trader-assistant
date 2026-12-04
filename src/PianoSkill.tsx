import { useCallback, useEffect, useState } from 'react'
import { formattaBreve as breve, formattaIsk, formattaNumero } from './lib/esi'
import { locale, t } from './lib/lingua'
import { caricaPiano, type GruppoSkill, type Piano, type VocePiano } from './lib/pianoSkill'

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

const GRUPPI: { id: GruppoSkill; nome: string }[] = [
  { id: 'trading', nome: t('Skill di trading') },
  { id: 'industria', nome: t('Skill di industria') },
]

export default function PianoSkill({ characterId }: { characterId: number }) {
  const [piano, setPiano] = useState<Piano | null>(null)
  const [errore, setErrore] = useState<string | null>(null)
  const [caricamento, setCaricamento] = useState(false)

  const carica = useCallback(
    async (rileggi: boolean) => {
      setCaricamento(true)
      try {
        setPiano(await caricaPiano(characterId, rileggi))
        setErrore(null)
      } catch (e) {
        setErrore((e as Error).message)
      } finally {
        setCaricamento(false)
      }
    },
    [characterId],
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

      {errore && (
        <div className="errore" role="alert">
          {errore}
        </div>
      )}
      {!piano && !errore && <p className="tenue">{t('Calcolo…')}</p>}

      {piano && (
        <>
          <Coda piano={piano} />

          <div className="pannello blocco">
            <h3>{t('Il consiglio')}</h3>
            {piano.consigliata ? (
              <div className="prossimo-traguardo">
                <span className="medaglia" aria-hidden="true">
                  🎓
                </span>
                <div>
                  <div className="etichetta">{t('Allena questa per prima')}</div>
                  <strong>
                    {piano.consigliata.info.nome} {piano.consigliata.prossimo}
                  </strong>{' '}
                  — {piano.consigliata.vantaggio}
                  <div className="piano-dati">
                    <span className="positivo">
                      {t('+{isk} ISK al mese', { isk: breve(piano.consigliata.iskMese ?? 0) })}
                    </span>
                    <span>⏱ {durata(piano.consigliata.tempoMs ?? 0)}</span>
                    {piano.consigliata.inCoda !== null && piano.consigliata.inCoda >= piano.consigliata.prossimo! && (
                      <span className="stato-ok">✔ {t('già in coda')}</span>
                    )}
                  </div>
                </div>
              </div>
            ) : (
              <p className="tenue">
                {t('Ancora nessun consiglio in ISK: si basa sulle tue vendite degli ultimi 30 giorni. Torna dopo aver venduto qualcosa.')}
              </p>
            )}
            {piano.ordini.usati >= piano.ordini.massimo * 0.8 && (
              <p className="avviso-ordini" role="status">
                ⚠{' '}
                {t('Usi {usati} ordini su {massimo}: per averne di più allena Trade, Retail, Wholesale o Tycoon.', piano.ordini)}
              </p>
            )}
            <p className="tenue piccolo">
              {t(
                'Gli ISK al mese vengono dalle tue vendite degli ultimi 30 giorni: incassato {incasso}, commissioni pagate {commissioni}. I tempi sono una stima dai tuoi attributi e dai punti skill che hai già.',
                { incasso: formattaIsk(piano.incasso30), commissioni: formattaIsk(piano.commissioni30) },
              )}
              {piano.alpha && ' ' + t("Account Alpha: l'allenamento va a metà velocità e alcune skill si fermano a un livello basso.")}
            </p>
          </div>

          {GRUPPI.map((g) => (
            <div key={g.id} className="pannello blocco">
              <h3>{g.nome}</h3>
              <ul className="elenco piano-elenco">
                {piano.voci
                  .filter((v) => v.gruppo === g.id)
                  .map((v) => (
                    <RigaSkill key={v.info.id} v={v} consigliata={v === piano.consigliata} />
                  ))}
              </ul>
            </div>
          ))}
        </>
      )}
    </section>
  )
}

function RigaSkill({ v, consigliata }: { v: VocePiano; consigliata: boolean }) {
  const inCoda = v.prossimo !== null && v.inCoda !== null && v.inCoda >= v.prossimo
  return (
    <li className={`piano-riga ${consigliata ? 'consigliata' : ''}`}>
      <div className="piano-testa">
        <strong>{v.info.nome}</strong>
        <span className="piano-livello">
          {v.prossimo === null
            ? '✔ ' + t('livello {lv}', { lv: 5 })
            : t('livello {lv} → {prossimo}', { lv: v.allenato, prossimo: v.prossimo })}
        </span>
      </div>
      <div className="piccolo">{v.vantaggio}</div>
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
