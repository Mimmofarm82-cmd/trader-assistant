// Pagina «Impostazioni» (⚙️ in alto): avvisi e notifiche in un posto solo, copia di sicurezza,
// spazio nel browser e aiuto. Le preferenze di trading restano vicino a dove si usano.
import { useState } from 'react'
import Backup from './Backup'
import { avviaGiro } from './GiroGuidato'
import { AvvisoOccasioni } from './Occasioni'
import SpazioDati from './SpazioDati'
import { attivaNotifiche, percheNoNotifiche, suonaAcquisto, suonaAvviso, suonaVendita } from './lib/avvisi'
import { cambiaImpostazioni, useImpostazioni } from './lib/impostazioni'
import { t } from './lib/lingua'
import { modalitaDa, posizioneDa, versoModalita } from './lib/navigazione'

export default function Impostazioni() {
  const imp = useImpostazioni()
  const [errore, setErrore] = useState<string | null>(null)

  const notifiche = async (accese: boolean) => {
    setErrore(null)
    if (!accese) return cambiaImpostazioni({ notifiche: false })
    const ok = await attivaNotifiche()
    cambiaImpostazioni({ notifiche: ok })
    if (!ok) setErrore(percheNoNotifiche())
  }

  const promemoria = async (acceso: boolean) => {
    if (acceso && !imp.notifiche) {
      // Il promemoria arriva come notifica: se sono spente, le chiedo ora
      const ok = await attivaNotifiche()
      if (ok) cambiaImpostazioni({ notifiche: true })
    }
    cambiaImpostazioni({ promemoriaOrari: acceso })
  }

  const modalita = modalitaDa(imp as unknown as Record<string, unknown>)
  const qui = posizioneDa(imp as unknown as Record<string, unknown>)

  return (
    <section className="impostazioni">
      <h2>⚙️ {t('Impostazioni')}</h2>

      <div className="pannello blocco" id="menu">
        <h3>{t('Menù')}</h3>
        <p className="tenue piccolo">
          {t('Le pagine sono le stesse: cambia solo come sono raggruppate nel menù. Gli indirizzi salvati nei preferiti del browser continuano a funzionare.')}
        </p>
        <div role="radiogroup" aria-label={t('Come ordinare i menù')}>
          <label className="interruttore">
            <input type="radio" name="modalita" checked={modalita === 'trading'} onChange={() => cambiaImpostazioni(versoModalita('trading', qui))} />
            {t('Trading: un menù per attività (Trading, I miei ordini, Patrimonio, Mining, Industria, Risultati)')}
          </label>
          <label className="interruttore">
            <input type="radio" name="modalita" checked={modalita === 'industria'} onChange={() => cambiaImpostazioni(versoModalita('industria', qui))} />
            {t('Industria: i menù nell’ordine del lavoro (Oggi, Pianifica, Scorte e logistica, Produzione, Vendite, Mining, Risultati)')}
          </label>
        </div>
      </div>

      <div className="pannello blocco" id="avvisi">
        <h3>{t('Avvisi e notifiche')}</h3>
        <p className="tenue piccolo">
          {t('Valgono per tutto il programma: ordini superati, acquisti riempiti, lavori finiti, preferiti, occasioni e orari migliori.')}
        </p>
        <label className="interruttore">
          <input type="checkbox" checked={imp.suonoVendite} onChange={(e) => cambiaImpostazioni({ suonoVendite: e.target.checked })} />
          {t('Suono quando vendi (un tuo ordine di vendita ha venduto)')}
        </label>
        <button onClick={suonaVendita}>{t('Prova il suono della vendita')}</button>
        <label className="interruttore">
          <input type="checkbox" checked={imp.suonoAcquisti} onChange={(e) => cambiaImpostazioni({ suonoAcquisti: e.target.checked })} />
          {t('Suono quando compri (un tuo ordine d’acquisto ha comprato)')}
        </label>
        <button onClick={suonaAcquisto}>{t('Prova il suono dell’acquisto')}</button>
        <label className="interruttore">
          <input type="checkbox" checked={imp.avvisoSonoro} onChange={(e) => cambiaImpostazioni({ avvisoSonoro: e.target.checked })} />
          {t('Suono per gli altri avvisi (ordini superati, lavori finiti, occasioni…)')}
        </label>
        <button onClick={suonaAvviso}>{t('Prova il suono')}</button>
        <p className="tenue piccolo">
          {t('Il programma controlla i tuoi ordini ogni 5 minuti e CCP aggiorna i dati con qualche minuto di ritardo: il suono arriva qualche minuto dopo la vendita o l’acquisto nel gioco. Se il computer è senza audio o il volume del browser è a zero non lo senti.')}
        </p>
        <label className="interruttore">
          <input type="checkbox" checked={imp.notifiche} onChange={(e) => notifiche(e.target.checked)} />
          {t('Notifiche sul computer e sul telefono (anche mentre guardi il gioco)')}
        </label>
        {errore && (
          <div className="errore" role="alert">
            {errore}
          </div>
        )}
        <label className="interruttore">
          <input type="checkbox" checked={imp.promemoriaOrari} onChange={(e) => promemoria(e.target.checked)} />
          {t('Avvisami quando inizia una delle mie tre fasce migliori')}
        </label>
        <p className="tenue piccolo">
          {t('Funzionano finché il programma resta aperto, anche in secondo piano o ridotto a icona. Sul telefono il sistema lo mette in pausa poco dopo che cambi app: per riceverle tienilo aperto, meglio come app installata.')}
        </p>
      </div>

      <AvvisoOccasioni />

      <Backup />
      <SpazioDati />

      <div className="pannello blocco">
        <h3>{t('Aiuto')}</h3>
        <div className="azioni">
          <button onClick={avviaGiro}>
            <span aria-hidden="true">🧭</span> {t('Fai il giro dei menù')}
          </button>
          <button onClick={() => cambiaImpostazioni({ gruppo: 'inizio' })}>
            <span aria-hidden="true">📚</span> {t('Guide passo passo e glossario (in Inizio)')}
          </button>
        </div>
        <p className="tenue piccolo">{t('In ogni pagina il pulsante «?» spiega cosa vedi e cosa fare dopo.')}</p>
      </div>
    </section>
  )
}
