import { useEffect, useState } from 'react'
import { HUB, SKILL } from './config'
import { esiGet } from './lib/esi'
import { cambiaImpostazioni, cercaSistema, salti, useImpostazioni } from './lib/impostazioni'
import { attivaNotifiche, percheNoNotifiche, suonaAvviso } from './lib/avvisi'
import { t, tx } from './lib/lingua'
import Backup from './Backup'
import SpazioDati from './SpazioDati'
import Omega from './Omega'
import StandingCommissioni from './Standing'
import {
  arriva,
  caricaSkill,
  descriviRaggio,
  livello,
  livelloAllenato,
  ordiniMassimi,
  type Skill,
} from './lib/skill'

/** Il livello minimo che serve per arrivare a una certa distanza. */
function livelloNecessario(distanza: number, stessaRegione: boolean): number | null {
  for (let lv = 1; lv <= 5; lv++) if (arriva(lv, distanza, stessaRegione)) return lv
  return null // fuori regione: oltre i 20 salti non si arriva
}

export default function Profilo({ characterId }: { characterId: number }) {
  const imp = useImpostazioni()
  const hub = HUB[imp.hubIndice] ?? HUB[0]
  const [testoBase, setTestoBase] = useState(imp.base?.nome ?? '')
  const [erroreBase, setErroreBase] = useState<string | null>(null)
  const [salvataggio, setSalvataggio] = useState(false)
  const [skill, setSkill] = useState<Skill | null>(null)
  const [ordiniAttivi, setOrdiniAttivi] = useState<number | null>(null)
  const [distanza, setDistanza] = useState<number | null>(null)
  const [errore, setErrore] = useState<string | null>(null)
  const [rilettura, setRilettura] = useState(false)

  const rileggiSkill = async () => {
    setRilettura(true)
    try {
      setSkill(await caricaSkill(characterId, true))
      setErrore(null)
    } catch (e) {
      setErrore((e as Error).message)
    } finally {
      setRilettura(false)
    }
  }

  useEffect(() => {
    caricaSkill(characterId)
      .then(setSkill)
      .catch((e: Error) => setErrore(e.message))
    esiGet<unknown[]>(`/characters/${characterId}/orders`, true)
      .then((o) => setOrdiniAttivi(o.length))
      .catch(() => {})
  }, [characterId])

  useEffect(() => {
    setDistanza(null)
    if (imp.base) salti(imp.base.sistemaId, hub.sistema).then(setDistanza).catch(() => {})
  }, [imp.base, hub.sistema])

  const salvaBase = async () => {
    setErroreBase(null)
    if (!testoBase.trim()) {
      setErroreBase(t('Scrivi il nome del sistema della tua base.'))
      document.getElementById('base')?.focus()
      return
    }
    setSalvataggio(true)
    try {
      cambiaImpostazioni({ base: await cercaSistema(testoBase) })
    } catch (e) {
      setErroreBase((e as Error).message)
      document.getElementById('base')?.focus()
    } finally {
      setSalvataggio(false)
    }
  }

  const stessaRegione = imp.base?.regioneId === hub.regione
  const massimi = skill ? ordiniMassimi(skill) : null

  const righe = skill
    ? [
        { cosa: t('Comprare (ordini di acquisto)'), id: SKILL.procurement, nome: 'Procurement' },
        { cosa: t('Vendere (ordini di vendita)'), id: SKILL.marketing, nome: 'Marketing' },
        { cosa: t('Modificare i prezzi'), id: SKILL.daytrading, nome: 'Daytrading' },
      ].map((r) => {
        const lv = livello(skill, r.id)
        const allenato = livelloAllenato(skill, r.id)
        const ok = distanza !== null && imp.base ? arriva(lv, distanza, stessaRegione) : null
        const serve = distanza !== null ? livelloNecessario(distanza, stessaRegione) : null
        return { ...r, lv, allenato, ok, serve }
      })
    : []

  return (
    <section className="profilo">
      <h2>{t('Profilo e skill')}</h2>

      <div className="pannello blocco">
        <h3>{t('La tua base')}</h3>
        <div className="filtri">
          <label>
            <span className={`etichetta ${erroreBase ? 'da-correggere' : ''}`}>
              {t('Sistema solare della base')} {erroreBase && <em>{t('da correggere')}</em>}
            </span>
            <input
              id="base"
              name="base"
              value={testoBase}
              placeholder={t('es. Perimeter')}
              aria-invalid={erroreBase ? true : undefined}
              onChange={(e) => {
                setTestoBase(e.target.value)
                setErroreBase(null)
              }}
              onKeyDown={(e) => e.key === 'Enter' && salvaBase()}
            />
          </label>
          <button className="primario" onClick={salvaBase} disabled={salvataggio}>
            {salvataggio ? t('Cerco…') : t('Salva')}
          </button>
        </div>
        {erroreBase && (
          <div className="errore" role="alert">
            {erroreBase}
          </div>
        )}
        {imp.base && (
          <p className="tenue">
            {tx('Base: {nome} ({regione})', { nome: <b>{imp.base.nome}</b>, regione: imp.base.regioneNome })}
          </p>
        )}

        <h3>{t('Hub preferito')}</h3>
        <div className="filtri">
          <label>
            <span className="etichetta">{t('Dove fai trading')}</span>
            <select
              value={imp.hubIndice}
              onChange={(e) => cambiaImpostazioni({ hubIndice: Number(e.target.value) })}
            >
              {HUB.map((h, i) => (
                <option key={h.stazione} value={i}>
                  {h.nome}
                </option>
              ))}
            </select>
          </label>
        </div>
        <p className="tenue piccolo">
          {tx('Nella finestra «Select Station» del gioco scegli: {stazione}', {
            stazione: <b>{hub.nomeStazione}</b>,
          })}
        </p>
        {imp.base && distanza !== null && (
          <p>
            {tx('Da {base} a {hub}: {salti}', {
              base: imp.base.nome,
              hub: hub.nome,
              salti: <b>{t('{n} salti', { n: distanza })}</b>,
            })}
            {stessaRegione ? t(', stessa regione') : t(', regione diversa')}.
          </p>
        )}
      </div>

      <StandingCommissioni characterId={characterId} hubScelto={imp.hubIndice} />
      <Omega characterId={characterId} />

      <div className="pannello blocco">
        <div className="ordini-testata">
          <h3>{t('Cosa puoi fare a distanza')}</h3>
          <button onClick={rileggiSkill} disabled={rilettura}>
            {rilettura ? t('Rileggo…') : t('Rileggi le skill')}
          </button>
        </div>
        <p className="tenue piccolo">
          {t('CCP aggiorna le skill per i programmi esterni con qualche minuto di ritardo.')}
        </p>
        {!imp.base && <p className="tenue">{t('Salva prima la tua base per vedere i controlli.')}</p>}
        {errore && (
          <div className="errore" role="alert">
            {errore}
          </div>
        )}
        <ul className="controlli">
          {righe.map((r) => (
            <li key={r.id}>
              <span className={`esito ${r.ok === null ? '' : r.ok ? 'si' : 'no'}`}>
                {r.ok === null ? '…' : r.ok ? '✔ ' + t('Sì') : '✘ ' + t('No')}
              </span>
              <div>
                {tx('{cosa} a {hub}', { cosa: <b>{r.cosa}</b>, hub: hub.nome })}
                <div className="tenue piccolo">
                  {t('{skill} livello {lv}: {raggio}.', { skill: r.nome, lv: r.lv, raggio: descriviRaggio(r.lv) })}
                  {r.ok === false &&
                    r.allenato <= r.lv &&
                    ' ' +
                      (r.serve
                        ? t('Ti serve {skill} {lv}, oppure devi volare a {hub}.', {
                            skill: r.nome,
                            lv: r.serve,
                            hub: hub.nome,
                          })
                        : t('Fuori regione non arrivi: devi volare a {hub}.', { hub: hub.nome }))}
                </div>
                {r.allenato > r.lv && (
                  <div className="avviso-omega piccolo">
                    {tx(
                      'Hai allenato {skill} {allenato}, ma il gioco te ne fa usare solo il livello {lv}: succede con un account {alpha}, quando la skill (o quel livello) richiede {omega}. Con Omega varrebbe {raggio}.',
                      {
                        skill: r.nome,
                        allenato: r.allenato,
                        lv: r.lv,
                        alpha: <b>Alpha</b>,
                        omega: <b>Omega</b>,
                        raggio: descriviRaggio(r.allenato),
                      },
                    )}
                  </div>
                )}
              </div>
            </li>
          ))}
        </ul>

        {massimi !== null && (
          <p>
            {tx('Ordini attivi: {attivi} su {massimi} possibili', {
              attivi: <b>{ordiniAttivi ?? '…'}</b>,
              massimi: <b>{massimi}</b>,
            })}
            <span className="tenue piccolo">
              {' '}
              (Trade {livello(skill!, SKILL.trade)}, Retail {livello(skill!, SKILL.retail)}, Wholesale{' '}
              {livello(skill!, SKILL.wholesale)}, Tycoon {livello(skill!, SKILL.tycoon)})
            </span>
          </p>
        )}
      </div>

      <div className="pannello blocco">
        <h3>{t('Avvisi quando vieni superato')}</h3>
        <label className="interruttore">
          <input
            type="checkbox"
            checked={imp.avvisoSonoro}
            onChange={(e) => cambiaImpostazioni({ avvisoSonoro: e.target.checked })}
          />
          {t('Suono')}
        </label>
        <button onClick={suonaAvviso}>{t('Prova il suono')}</button>
        <label className="interruttore">
          <input
            type="checkbox"
            checked={imp.notifiche}
            onChange={async (e) => {
              if (!e.target.checked) return cambiaImpostazioni({ notifiche: false })
              const ok = await attivaNotifiche()
              cambiaImpostazioni({ notifiche: ok })
              if (!ok) setErrore(percheNoNotifiche())
            }}
          />
          {t('Notifiche sul computer e sul telefono (anche mentre guardi il gioco)')}
        </label>
        <p className="tenue piccolo">
          {t('Funzionano finché il programma resta aperto, anche in secondo piano o ridotto a icona. Sul telefono il sistema lo mette in pausa poco dopo che cambi app: per riceverle tienilo aperto, meglio come app installata.')}
        </p>
      </div>

      <Backup />
      <SpazioDati />
    </section>
  )
}
