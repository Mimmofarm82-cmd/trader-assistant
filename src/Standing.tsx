import { useEffect, useState } from 'react'
import { HUB, SKILL, TASSE } from './config'
import { formattaBreve as breve } from './lib/esi'
import { locale, t } from './lib/lingua'
import { aggiornaStorico } from './lib/profitti'
import { caricaSkill, livello } from './lib/skill'
import { caricaStanding } from './lib/standing'
import { calcolaTasse } from './lib/tasse'

const GIORNO = 86_400_000
const percentuale = (n: number) => new Intl.NumberFormat(locale, { style: 'percent', maximumFractionDigits: 2 }).format(n)
const numero = (n: number) => n.toLocaleString(locale, { minimumFractionDigits: 2, maximumFractionDigits: 2 })

interface Dati {
  standing: Map<number, number> | null
  broker: number // livello di Broker Relations
  commissioni30: number
}

/** Standing con chi possiede le stazioni degli hub e quanto abbassano la commissione broker. */
export default function StandingCommissioni({ characterId, hubScelto }: { characterId: number; hubScelto: number }) {
  const [dati, setDati] = useState<Dati | null>(null)
  const [errore, setErrore] = useState<string | null>(null)

  useEffect(() => {
    Promise.all([caricaStanding(characterId), caricaSkill(characterId), aggiornaStorico(characterId)])
      .then(([standing, skill, { registro }]) => {
        const da = new Date(Date.now() - 30 * GIORNO).toISOString()
        const commissioni30 = 0 - registro.filter((v) => v.ref_type === 'brokers_fee' && v.date >= da).reduce((a, v) => a + (v.amount ?? 0), 0)
        setDati({ standing, broker: livello(skill, SKILL.brokerRelations), commissioni30 })
      })
      .catch((e: Error) => setErrore(e.message))
  }, [characterId])

  return (
    <div className="pannello blocco">
      <h3>{t('Standing e commissioni')}</h3>
      <p className="tenue piccolo">
        {t(
          'Nelle stazioni NPC la commissione broker scende con lo standing verso chi possiede la stazione: −0,03 punti per ogni punto di standing con la fazione e −0,02 con la corporazione, fino a un minimo dell’1%.',
        )}
      </p>
      {errore && (
        <div className="errore" role="alert">
          {errore}
        </div>
      )}
      {!dati && !errore && <p className="tenue">{t('Calcolo…')}</p>}
      {dati && !dati.standing && (
        <p>
          <b>{t('Per leggere i tuoi standing esci e rifai il login una volta: il programma chiede un permesso nuovo, solo per leggerli.')}</b>
        </p>
      )}
      {dati?.standing && (
        <>
          <div className="tabella-scorre">
            <table className="tabella-minerale">
              <thead>
                <tr>
                  <th scope="col">{t('Hub')}</th>
                  <th scope="col">{t('Corporazione')}</th>
                  <th scope="col">{t('Fazione')}</th>
                  <th scope="col">{t('Broker')}</th>
                </tr>
              </thead>
              <tbody>
                {HUB.map((h, i) => {
                  const st = { corp: dati.standing!.get(h.corp.id) ?? 0, fazione: dati.standing!.get(h.fazione.id) ?? 0 }
                  const tasse = calcolaTasse(0, dati.broker, st)
                  return (
                    <tr key={h.stazione} className={i === hubScelto ? 'riga-scelta' : ''}>
                      <th scope="row">
                        {h.nome}
                        {i === hubScelto && <div className="tenue piccolo">{t('il tuo hub')}</div>}
                      </th>
                      <td>
                        {numero(st.corp)}
                        <div className="tenue piccolo">{h.corp.nome}</div>
                      </td>
                      <td>
                        {numero(st.fazione)}
                        <div className="tenue piccolo">{h.fazione.nome}</div>
                      </td>
                      <td>{percentuale(tasse.broker)}</td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
          <Guadagno dati={dati} hub={HUB[hubScelto] ?? HUB[0]} />
        </>
      )}
    </div>
  )
}

function Guadagno({ dati, hub }: { dati: Dati; hub: (typeof HUB)[number] }) {
  const st = { corp: dati.standing!.get(hub.corp.id) ?? 0, fazione: dati.standing!.get(hub.fazione.id) ?? 0 }
  const oggi = calcolaTasse(0, dati.broker, st)
  if (oggi.broker <= TASSE.brokerMinimo) {
    return <p className="stato-ok">✔ {t('A {hub} paghi già la commissione più bassa possibile.', { hub: hub.nome })}</p>
  }
  // Valore degli ordini su cui hai pagato commissioni negli ultimi 30 giorni
  const ordinato = oggi.broker > 0 ? dati.commissioni30 / oggi.broker : 0
  const piuCorp = calcolaTasse(0, dati.broker, { ...st, corp: Math.min(10, st.corp + 1) })
  const piuFazione = calcolaTasse(0, dati.broker, { ...st, fazione: Math.min(10, st.fazione + 1) })
  return (
    <>
      {ordinato > 0 ? (
        <p>
          {t(
            'Con le commissioni che hai pagato negli ultimi 30 giorni, se fai trading a {hub} un punto di standing in più con {corp} ti fa risparmiare circa {isk_corp} ISK al mese; con {fazione} circa {isk_fazione} ISK.',
            {
              hub: hub.nome,
              corp: hub.corp.nome,
              fazione: hub.fazione.nome,
              isk_corp: breve(ordinato * (oggi.broker - piuCorp.broker)),
              isk_fazione: breve(ordinato * (oggi.broker - piuFazione.broker)),
            },
          )}
        </p>
      ) : (
        <p className="tenue">{t('Quando avrai pagato qualche commissione ti dirò anche quanti ISK al mese valgono gli standing.')}</p>
      )}
      <p className="tenue piccolo">
        {t(
          'Lo standing si alza facendo le missioni degli agenti di {corp} o di un’altra corporazione della fazione {fazione}. La skill Connections non conta per la commissione: conta lo standing di base.',
          { corp: hub.corp.nome, fazione: hub.fazione.nome },
        )}
      </p>
    </>
  )
}
