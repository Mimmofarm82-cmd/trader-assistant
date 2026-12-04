import { useEffect, useState } from 'react'
import { HUB, SKILL } from './config'
import { esiGet } from './lib/esi'
import { cambiaImpostazioni, cercaSistema, salti, useImpostazioni } from './lib/impostazioni'
import { attivaNotifiche, suonaAvviso } from './lib/avvisi'
import {
  arriva,
  caricaSkill,
  livello,
  livelloAllenato,
  ordiniMassimi,
  raggio,
  type Skill,
} from './lib/skill'

const descriviRaggio = (lv: number) => {
  const r = raggio(lv)
  if (r < 0) return 'solo stando attraccato in stazione'
  if (r === 0) return 'stesso sistema'
  if (r === Infinity) return 'tutta la regione'
  return `fino a ${r} salti`
}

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
      setErroreBase('Scrivi il nome del sistema della tua base.')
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
        { cosa: 'Comprare (ordini di acquisto)', id: SKILL.procurement, nome: 'Procurement' },
        { cosa: 'Vendere (ordini di vendita)', id: SKILL.marketing, nome: 'Marketing' },
        { cosa: 'Modificare i prezzi', id: SKILL.daytrading, nome: 'Daytrading' },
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
      <h2>Base e skill</h2>

      <div className="pannello blocco">
        <h3>La tua base</h3>
        <div className="filtri">
          <label>
            <span className={`etichetta ${erroreBase ? 'da-correggere' : ''}`}>
              Sistema solare della base {erroreBase && <em>da correggere</em>}
            </span>
            <input
              id="base"
              name="base"
              value={testoBase}
              placeholder="es. Ardene"
              aria-invalid={erroreBase ? true : undefined}
              onChange={(e) => {
                setTestoBase(e.target.value)
                setErroreBase(null)
              }}
              onKeyDown={(e) => e.key === 'Enter' && salvaBase()}
            />
          </label>
          <button className="primario" onClick={salvaBase} disabled={salvataggio}>
            {salvataggio ? 'Cerco…' : 'Salva'}
          </button>
        </div>
        {erroreBase && (
          <div className="errore" role="alert">
            {erroreBase}
          </div>
        )}
        {imp.base && (
          <p className="tenue">
            Base: <b>{imp.base.nome}</b> ({imp.base.regioneNome})
          </p>
        )}

        <h3>Hub preferito</h3>
        <div className="filtri">
          <label>
            <span className="etichetta">Dove fai trading</span>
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
          Nella finestra «Select Station» del gioco scegli: <b>{hub.nomeStazione}</b>
        </p>
        {imp.base && distanza !== null && (
          <p>
            Da {imp.base.nome} a {hub.nome}: <b>{distanza} salti</b>
            {stessaRegione ? ', stessa regione' : ', regione diversa'}.
          </p>
        )}
      </div>

      <div className="pannello blocco">
        <div className="ordini-testata">
          <h3>Cosa puoi fare a distanza</h3>
          <button onClick={rileggiSkill} disabled={rilettura}>
            {rilettura ? 'Rileggo…' : 'Rileggi le skill'}
          </button>
        </div>
        <p className="tenue piccolo">
          CCP aggiorna le skill per i programmi esterni con qualche minuto di ritardo.
        </p>
        {!imp.base && <p className="tenue">Salva prima la tua base per vedere i controlli.</p>}
        {errore && (
          <div className="errore" role="alert">
            {errore}
          </div>
        )}
        <ul className="controlli">
          {righe.map((r) => (
            <li key={r.id}>
              <span className={`esito ${r.ok === null ? '' : r.ok ? 'si' : 'no'}`}>
                {r.ok === null ? '…' : r.ok ? '✔ Sì' : '✘ No'}
              </span>
              <div>
                <b>{r.cosa}</b> a {hub.nome}
                <div className="tenue piccolo">
                  {r.nome} livello {r.lv}: {descriviRaggio(r.lv)}.
                  {r.ok === false &&
                    r.allenato <= r.lv &&
                    (r.serve
                      ? ` Ti serve ${r.nome} ${r.serve}, oppure devi volare a ${hub.nome}.`
                      : ` Fuori regione non arrivi: devi volare a ${hub.nome}.`)}
                </div>
                {r.allenato > r.lv && (
                  <div className="avviso-omega piccolo">
                    Hai allenato {r.nome} {r.allenato}, ma il gioco te ne fa usare solo il livello{' '}
                    {r.lv}: succede con un account <b>Alpha</b>, quando la skill (o quel livello)
                    richiede <b>Omega</b>. Con Omega varrebbe {descriviRaggio(r.allenato)}.
                  </div>
                )}
              </div>
            </li>
          ))}
        </ul>

        {massimi !== null && (
          <p>
            Ordini attivi: <b>{ordiniAttivi ?? '…'}</b> su <b>{massimi}</b> possibili
            <span className="tenue piccolo">
              {' '}
              (Trade {livello(skill!, SKILL.trade)}, Retail {livello(skill!, SKILL.retail)}, Wholesale{' '}
              {livello(skill!, SKILL.wholesale)}, Tycoon {livello(skill!, SKILL.tycoon)})
            </span>
          </p>
        )}
      </div>

      <div className="pannello blocco">
        <h3>Avvisi quando vieni superato</h3>
        <label className="interruttore">
          <input
            type="checkbox"
            checked={imp.avvisoSonoro}
            onChange={(e) => cambiaImpostazioni({ avvisoSonoro: e.target.checked })}
          />
          Suono
        </label>
        <button onClick={suonaAvviso}>Prova il suono</button>
        <label className="interruttore">
          <input
            type="checkbox"
            checked={imp.notifiche}
            onChange={async (e) => {
              if (!e.target.checked) return cambiaImpostazioni({ notifiche: false })
              const ok = await attivaNotifiche()
              cambiaImpostazioni({ notifiche: ok })
              if (!ok) setErrore('Il browser non ha dato il permesso per le notifiche.')
            }}
          />
          Notifica di Windows (anche mentre guardi il gioco)
        </label>
        <p className="tenue piccolo">
          Funzionano finché la pagina del programma resta aperta, anche in secondo piano.
        </p>
      </div>
    </section>
  )
}
