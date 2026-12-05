import { useState } from 'react'
import { cambiaImpostazioni, type Impostazioni } from './lib/impostazioni'
import { t } from './lib/lingua'

// Passi fatti: valgono per il browser, non per il personaggio
const CHIAVE = 'ta.guida'

function leggiFatti(): string[] {
  try {
    return JSON.parse(localStorage.getItem(CHIAVE) ?? '[]')
  } catch {
    return []
  }
}

interface Passo {
  id: string
  titolo: () => string
  testo: () => string[]
  vai?: { etichetta: () => string; dove: Partial<Impostazioni> }
}

const PASSI: Passo[] = [
  {
    id: 'stazione',
    titolo: () => t('Scegli la stazione dove fare trading'),
    testo: () => [
      t('Lo station trading si fa tutto in una stazione: compri con ordini di acquisto e rivendi con ordini di vendita, senza muovere la merce.'),
      t('Jita 4-4 è la più grande: più compratori e venditori, ma anche più concorrenza. Amarr, Dodixie, Rens e Hek sono più tranquille.'),
      t('Porta il personaggio in quella stazione: ordini e modifiche li fai stando attraccato lì.'),
    ],
    vai: { etichetta: () => t('Apri «Occasioni in stazione»'), dove: { gruppo: 'commercio', schedaCommercio: 'stazione' } },
  },
  {
    id: 'skill',
    titolo: () => t('Allena le skill che abbassano le tasse'),
    testo: () => [
      t('Ogni ordine paga la commissione del broker, e ogni vendita la tassa di vendita. Su margini piccoli le tasse si mangiano il guadagno.'),
      t('Accounting abbassa la tassa di vendita, Broker Relations la commissione. Trade, Retail e Wholesale ti danno più ordini aperti insieme.'),
    ],
    vai: { etichetta: () => t('Apri il piano skill per il trading'), dove: { gruppo: 'personaggio', schedaPersonaggio: 'piano', attivitaSkill: 'trading' } },
  },
  {
    id: 'occasione',
    titolo: () => t('Scegli la prima occasione'),
    testo: () => [
      t('Nella scheda «Occasioni in stazione» trovi gli oggetti con il margine migliore, già tolte le tue tasse.'),
      t('All’inizio scegli oggetti che si vendono tanto ogni giorno e costano poco: sbagliare costa meno e la merce non resta ferma.'),
      t('Non mettere più di un quarto del capitale su un solo oggetto: «Come dividere il budget» ti fa i conti.'),
    ],
    vai: { etichetta: () => t('Apri «Occasioni in stazione»'), dove: { gruppo: 'commercio', schedaCommercio: 'stazione' } },
  },
  {
    id: 'acquisto',
    titolo: () => t('Metti l’ordine di acquisto nel gioco'),
    testo: () => [
      t('Premi «Apri nel gioco» sull’occasione: si apre la finestra del mercato di quell’oggetto.'),
      t('Fai clic destro, «Place Buy Order», e metti un prezzo di poco sopra il miglior ordine di acquisto. Il programma ti copia il prezzo giusto.'),
      t('Controlla due volte quantità e prezzo prima di confermare: un errore di uno zero costa caro.'),
    ],
  },
  {
    id: 'controllo',
    titolo: () => t('Tieni d’occhio gli ordini'),
    testo: () => [
      t('Altri giocatori metteranno un prezzo migliore del tuo. La scheda Ordini controlla ogni 5 minuti e ti avvisa quando sei superato.'),
      t('Ogni modifica di prezzo costa una piccola commissione e dopo una modifica devi aspettare qualche minuto: non inseguire ogni centesimo.'),
    ],
    vai: { etichetta: () => t('Apri Ordini'), dove: { gruppo: 'ordini', schedaOrdini: 'ordini' } },
  },
  {
    id: 'vendita',
    titolo: () => t('Rivendi con un ordine di vendita'),
    testo: () => [
      t('Quando la merce arriva nel tuo hangar, metti un ordine di vendita di poco sotto il venditore più economico.'),
      t('Anche qui la scheda Ordini ti avvisa se qualcuno vende a meno di te.'),
    ],
    vai: { etichetta: () => t('Apri Ordini'), dove: { gruppo: 'ordini', schedaOrdini: 'ordini' } },
  },
  {
    id: 'risultati',
    titolo: () => t('Guarda quanto hai guadagnato'),
    testo: () => [
      t('In Risultati vedi il guadagno vero di ogni vendita, tasse comprese, e come cresce il tuo patrimonio.'),
      t('Le compravendite si salvano in questo browser: aprilo almeno una volta al mese, perché CCP ne conserva solo le ultime.'),
    ],
    vai: { etichetta: () => t('Apri Profitti'), dove: { gruppo: 'risultati', schedaRisultati: 'profitti' } },
  },
]

const ERRORI: (() => string)[] = [
  () => t('Contratti che sembrano un affare troppo bello, o qualcuno che ti chiede ISK promettendo di restituirne il doppio: è una truffa.'),
  () => t('Ordini di acquisto con margini enormi su oggetti che quasi nessuno vende: spesso sono esche per chi compra senza guardare.'),
  () => t('Tutto il capitale su un oggetto: se il prezzo crolla, resti bloccato.'),
  () => t('Comprare oggetti che si vendono pochi pezzi al giorno: la merce resta ferma per settimane.'),
  () => t('La guerra dei centesimi: modificare il prezzo ogni minuto costa commissioni e ti fa perdere il margine.'),
  () => t('Ordini di acquisto con raggio «Region»: per lo station trading usa «Station», così la merce arriva dove la rivendi.'),
]

export default function Guida() {
  const [fatti, setFatti] = useState<string[]>(leggiFatti)
  const salva = (nuovi: string[]) => {
    setFatti(nuovi)
    try {
      localStorage.setItem(CHIAVE, JSON.stringify(nuovi))
    } catch {
      /* memoria non disponibile */
    }
  }
  const segna = (id: string, fatto: boolean) => salva(fatto ? [...new Set([...fatti, id])] : fatti.filter((x) => x !== id))
  const quanti = PASSI.filter((p) => fatti.includes(p.id)).length
  const prossimo = PASSI.find((p) => !fatti.includes(p.id))

  return (
    <section className="guida">
      <h2>{t('Guida per chi inizia')}</h2>
      <p className="tenue piccolo">
        {t(
          'Lo station trading passo passo: dal primo ordine di acquisto alla prima rivendita. Segna ogni passo quando l’hai fatto; i pulsanti ti portano alla scheda giusta. Comprare e vendere lo fai sempre tu nel gioco.',
        )}
      </p>
      <div className="avanzamento-attivita">
        <div
          className="barra sottile"
          role="progressbar"
          aria-label={t('Passi fatti')}
          aria-valuenow={quanti}
          aria-valuemin={0}
          aria-valuemax={PASSI.length}
        >
          <div className="barra-piena" style={{ width: `${(quanti / PASSI.length) * 100}%` }} />
        </div>
        <p className="piccolo">
          {quanti === PASSI.length
            ? '🎉 ' + t('Tutti i passi fatti: ora sei uno station trader. Il resto è pratica.')
            : t('Passi fatti: {fatti} su {tot}', { fatti: quanti, tot: PASSI.length })}
        </p>
      </div>

      <ol className="guida-passi">
        {PASSI.map((p, i) => {
          const fatto = fatti.includes(p.id)
          return (
            <li key={p.id} className={`pannello blocco ${fatto ? 'fatto' : ''} ${p === prossimo ? 'prossimo' : ''}`}>
              <div className="piano-testa">
                <h3>
                  {i + 1}. {p.titolo()}
                </h3>
                {fatto ? (
                  <span className="stato-ok">✔ {t('Fatto')}</span>
                ) : p === prossimo ? (
                  <span>👉 {t('Il prossimo')}</span>
                ) : (
                  <span className="tenue">{t('Da fare')}</span>
                )}
              </div>
              {p.testo().map((r) => (
                <p key={r} className="piccolo">
                  {r}
                </p>
              ))}
              <div className="azioni">
                <label className="interruttore">
                  <input type="checkbox" checked={fatto} onChange={(e) => segna(p.id, e.target.checked)} />
                  {t('L’ho fatto')}
                </label>
                {p.vai && <button onClick={() => cambiaImpostazioni(p.vai!.dove)}>{p.vai.etichetta()}</button>}
              </div>
            </li>
          )
        })}
      </ol>

      <div className="pannello blocco">
        <h3>⚠ {t('Errori da evitare')}</h3>
        <ul className="guida-errori">
          {ERRORI.map((e) => (
            <li key={e()} className="piccolo">
              {e()}
            </li>
          ))}
        </ul>
      </div>
      {quanti > 0 && (
        <button className="nascondi" onClick={() => salva([])}>
          {t('Ricomincia la guida')}
        </button>
      )}
    </section>
  )
}
