// Errori di prezzo, il calcolo (puro, senza rete): quali ordini di vendita della stazione sono sbagliati,
// quanti pezzi conviene comprare e quanto si guadagna davvero rivendendoli, dopo le tasse, con i
// compratori veri, con quello che il mercato assorbe e con gli ISK che hai. Comprare lo fai tu, nel gioco.
import { liquida, type OrdineBook } from './capitale.ts'
import { prezzoSotto } from './prezzi.ts'

export interface GiornoStorico {
  date: string // AAAA-MM-GG
  volume: number
  average: number
}

export interface ParametriErrori {
  sconto: number // 0,3 = almeno il 30% sotto il prezzo giusto
  guadagnoMinimo: number // ISK dopo le tasse
  giorniConScambiMinimi: number // la media dei 7 giorni vale solo con scambi in almeno tanti giorni
  giorniRivendita: number // con un ordine conto solo i pezzi che si vendono in tanti giorni
  quotaRivendita: number // parte del volume scambiato nella regione che puoi vendere tu
  variazioneMassima: number // 3 = se nei 7 giorni il prezzo medio di un giorno è più del triplo di un altro, la media non vale
}

export interface LuogoHub {
  stazione: number
  sistema: number
  regione: number
}

export interface DatiErrore {
  typeId: number
  hub: LuogoHub
  ordini: OrdineBook[] // ordini di vendita e d'acquisto dell'oggetto nella regione dell'hub
  storia: GiornoStorico[] // storico regionale di CCP
  tasse: { vendita: number; broker: number }
  cassa: number | null // ISK nel portafoglio; null = non letto (nessun limite, e lo si dice)
  adesso: number // ms
}

export type MotivoScarto =
  | 'pochi-venditori' // meno di due venditori nella stazione: manca il confronto
  | 'storico-scarso' // pochi giorni con scambi: la media non è affidabile
  | 'prezzo-instabile' // i prezzi dei 7 giorni sono troppo diversi fra loro: la media non è affidabile
  | 'prezzo-in-calo' // gli ultimi giorni sono molto sotto la media: il prezzo sta scendendo, non è uno sbaglio
  | 'nessun-riferimento' // tutti i venditori sono molto sotto la media: il mercato è sceso
  | 'nessun-errore'
  | 'non-rivendibile' // nessuno ricompra a un prezzo che copra l'acquisto
  | 'senza-cassa'
  | 'guadagno-basso' // dopo le tasse si guadagna meno del minimo

export interface OrdineSbagliato {
  ordineId: number
  prezzo: number
  pezzi: number // in vendita
  daComprare: number // quelli che conviene comprare
}

export interface AnalisiErrore {
  typeId: number
  ordineId: number // il più economico: riconosce l'errore da un controllo all'altro
  ordini: OrdineSbagliato[] // dal più economico
  prezzo: number // il più economico
  pezzi: number // in vendita sotto il prezzo giusto
  daComprare: number
  costo: number
  prezzoLimite: number // il prezzo più alto da pagare: gli ordini più cari non convengono
  riferimento: number // il primo venditore a un prezzo normale
  media: number // prezzo medio degli ultimi 7 giorni nella regione, pesato sui pezzi
  ultimo: number // prezzo medio dell'ultimo giorno con scambi
  giusto: number // il più basso fra riferimento, media e ultimo giorno
  sconto: number // del più economico rispetto al prezzo giusto
  giorniConScambi: number
  subito: { pezzi: number; netto: number; prezzoMinimo: number | null } // ai compratori: non vendere sotto prezzoMinimo
  conOrdine: { pezzi: number; netto: number; prezzo: number; capacita: number }
  incasso: number // dopo le tasse
  guadagno: number // incasso − costo
  scartati: number // pezzi sotto il prezzo giusto che non conviene comprare
  limite: 'cassa' | 'rivendita' | null // cosa ha fermato gli acquisti
  cassaNota: boolean
}

export type EsitoErrore = { errore: AnalisiErrore } | { motivo: MotivoScarto; guadagno?: number }

const GIORNO = 86_400_000

function mediaPesata(giorni: GiornoStorico[]): number | null {
  const pezzi = giorni.reduce((s, g) => s + g.volume, 0)
  return pezzi > 0 ? giorni.reduce((s, g) => s + g.average * g.volume, 0) / pezzi : null
}

/** Ultimi 7 giorni con scambi, dal più vecchio. */
export function settimana(storia: GiornoStorico[], adesso: number): GiornoStorico[] {
  const da = new Date(adesso - 7 * GIORNO).toISOString().slice(0, 10)
  return storia.filter((g) => g.date >= da && g.volume > 0 && g.average > 0).sort((a, b) => a.date.localeCompare(b.date))
}

/** Quello che serve dello storico, già controllato: si calcola una volta e vale fino al giorno dopo. */
export interface RiassuntoStorico {
  media: number
  ultimo: number
  giorniConScambi: number
  volumeSettimana: number
  tetto: number // il prezzo giusto non può superarlo: il più basso fra media e ultimo giorno
}

export type EsitoStorico = { riassunto: RiassuntoStorico } | { motivo: 'storico-scarso' | 'prezzo-instabile' | 'prezzo-in-calo' }

/**
 * Lo storico basta per fidarsi della media? Servono scambi in abbastanza giorni, prezzi non troppo diversi fra
 * un giorno e l'altro (un mercato che salta di continuo non ha un prezzo giusto) e nessun calo forte negli ultimi
 * due giorni (il prezzo sta scendendo: chi vende basso non sbaglia).
 */
export function leggiStorico(storia: GiornoStorico[], adesso: number, p: ParametriErrori): EsitoStorico {
  const ultimi = settimana(storia, adesso)
  if (ultimi.length < p.giorniConScambiMinimi) return { motivo: 'storico-scarso' }
  const prezzi = ultimi.map((g) => g.average)
  if (Math.max(...prezzi) > p.variazioneMassima * Math.min(...prezzi)) return { motivo: 'prezzo-instabile' }
  const media = mediaPesata(ultimi)!
  if (mediaPesata(ultimi.slice(-2))! < (1 - p.sconto) * media) return { motivo: 'prezzo-in-calo' }
  const ultimo = ultimi[ultimi.length - 1].average
  return {
    riassunto: {
      media,
      ultimo,
      giorniConScambi: ultimi.length,
      volumeSettimana: ultimi.reduce((s, g) => s + g.volume, 0),
      tetto: Math.min(media, ultimo),
    },
  }
}

/**
 * Senza leggere gli ordini: con il venditore più economico a `minimo` (e `pezzi` in vendita in stazione) può
 * esserci un errore che vale la pena? No se il più economico non è abbastanza sotto il tetto del prezzo giusto,
 * o se anche comprando tutto (o tutto quello che la cassa paga) e rivendendo al meglio non si arriva al minimo.
 * `compratoreMigliore` è il compratore più alto della stazione: può pagare più del tetto.
 */
export function puoEssereErrore(
  minimo: number,
  pezzi: number,
  compratoreMigliore: number,
  r: RiassuntoStorico,
  p: ParametriErrori,
  tasse: { vendita: number },
  cassa: number | null,
): boolean {
  if (!(minimo > 0) || minimo > (1 - p.sconto) * r.tetto) return false
  const comprabili = cassa === null ? pezzi : Math.min(pezzi, Math.floor(cassa / minimo + 1e-9))
  return (Math.max(r.tetto, compratoreMigliore) * (1 - tasse.vendita) - minimo) * comprabili >= p.guadagnoMinimo
}

interface Uscita {
  netto: number // per pezzo, dopo le tasse
  lordo: number
  pezzi: number
  minimo: number // quantità minima del compratore
  ordine: number | null // null = rivendita con un tuo ordine
}

/**
 * È un errore di prezzo? Il prezzo giusto è prudente (il più basso fra il primo venditore normale, la media
 * dei 7 giorni e l'ultimo giorno di scambi); gli ordini sbagliati sono tutti quelli molto sotto, non solo il primo. I pezzi si comprano dal
 * più economico e si abbinano alle uscite migliori: prima i compratori della stazione che pagano di più (vendita
 * subito, con la tassa), poi un tuo ordine un tick sotto il prezzo giusto (tassa e commissione), solo per i pezzi
 * che il mercato assorbe nei giorni scelti. Ci si ferma quando una uscita non copre più il prezzo o finiscono gli ISK.
 */
export function analizzaErrore(d: DatiErrore, p: ParametriErrori): EsitoErrore {
  const ordini = d.ordini.map((o) => ({ ...o, regione: o.regione ?? d.hub.regione }))
  const vendite = ordini
    .filter((o) => !o.is_buy_order && o.type_id === d.typeId && o.location_id === d.hub.stazione && o.price > 0 && o.volume_remain > 0)
    .sort((a, b) => a.price - b.price || a.order_id - b.order_id)
  if (vendite.length < 2) return { motivo: 'pochi-venditori' }

  const storico = leggiStorico(d.storia, d.adesso, p)
  if ('motivo' in storico) return storico
  const { media, ultimo, tetto, volumeSettimana, giorniConScambi } = storico.riassunto

  const primoGiusto = vendite.find((o) => o.price > (1 - p.sconto) * tetto)
  if (!primoGiusto) return { motivo: 'nessun-riferimento' }
  const giusto = Math.min(primoGiusto.price, tetto)
  const sbagliati = vendite.filter((o) => o.price <= (1 - p.sconto) * giusto)
  if (!sbagliati.length) return { motivo: 'nessun-errore' }
  const pezzi = sbagliati.reduce((s, o) => s + o.volume_remain, 0)

  // Le uscite: compratori veri (raggio e quantità minima rispettati) e rivendita con un ordine
  const compratori = ordini.filter((o) => o.is_buy_order)
  const minimi = new Map(compratori.map((o) => [o.order_id, o.min_volume ?? 1]))
  const prezzoRivendita = prezzoSotto(giusto)
  const capacita = Math.max(0, Math.floor((volumeSettimana / 7) * p.giorniRivendita * p.quotaRivendita))
  const uscite = (escluse: ReadonlySet<number>): Uscita[] => {
    const [l] = liquida(
      [{ typeId: d.typeId, luogo: d.hub.stazione, sistema: d.hub.sistema, regione: d.hub.regione, pezzi }],
      compratori.filter((o) => !escluse.has(o.order_id)),
      d.tasse.vendita,
    )
    return [
      ...l.tranche.map((t) => ({
        netto: t.prezzo * (1 - d.tasse.vendita),
        lordo: t.prezzo,
        pezzi: t.pezzi,
        minimo: minimi.get(t.ordine) ?? 1,
        ordine: t.ordine,
      })),
      { netto: prezzoRivendita * (1 - d.tasse.vendita - d.tasse.broker), lordo: prezzoRivendita, pezzi: capacita, minimo: 1, ordine: null },
    ]
      .filter((u) => u.pezzi > 0)
      .sort((a, b) => b.netto - a.netto)
  }

  const abbina = (lv: Uscita[]) => {
    const usati = lv.map(() => 0)
    const comprati = sbagliati.map(() => 0)
    let cassa = d.cassa ?? Infinity
    let limite: AnalisiErrore['limite'] = null
    let j = 0
    fuori: for (let i = 0; i < sbagliati.length; i++) {
      const o = sbagliati[i]
      let resto = o.volume_remain
      while (resto > 0) {
        while (j < lv.length && usati[j] >= lv[j].pezzi) j++
        if (j >= lv.length || lv[j].netto <= o.price) {
          limite = 'rivendita'
          break fuori
        }
        const pagabili = Math.floor(cassa / o.price + 1e-9)
        if (pagabili <= 0) {
          limite = 'cassa'
          break fuori
        }
        const q = Math.min(resto, lv[j].pezzi - usati[j], pagabili)
        usati[j] += q
        comprati[i] += q
        resto -= q
        cassa -= q * o.price
      }
    }
    return { usati, comprati, limite }
  }

  // Un compratore con quantità minima che riceverebbe meno del suo minimo non compra: lo tolgo e rifaccio
  const escluse = new Set<number>()
  let lv = uscite(escluse)
  let r = abbina(lv)
  for (let giro = 0; giro < 20; giro++) {
    const violati = lv.filter((u, k) => u.ordine !== null && r.usati[k] > 0 && r.usati[k] < u.minimo)
    if (!violati.length) break
    violati.forEach((u) => escluse.add(u.ordine!))
    lv = uscite(escluse)
    r = abbina(lv)
  }

  const daComprare = r.comprati.reduce((s, q) => s + q, 0)
  if (daComprare === 0) return { motivo: r.limite === 'cassa' ? 'senza-cassa' : 'non-rivendibile' }
  const costo = sbagliati.reduce((s, o, i) => s + r.comprati[i] * o.price, 0)
  const usate = lv.map((u, k) => ({ u, q: r.usati[k] })).filter((x) => x.q > 0)
  const subito = usate.filter((x) => x.u.ordine !== null)
  const conOrdine = usate.find((x) => x.u.ordine === null)
  const incasso = usate.reduce((s, x) => s + x.q * x.u.netto, 0)
  const guadagno = incasso - costo
  if (guadagno < p.guadagnoMinimo) return { motivo: 'guadagno-basso', guadagno }

  return {
    errore: {
      typeId: d.typeId,
      ordineId: sbagliati[0].order_id,
      ordini: sbagliati.map((o, i) => ({ ordineId: o.order_id, prezzo: o.price, pezzi: o.volume_remain, daComprare: r.comprati[i] })),
      prezzo: sbagliati[0].price,
      pezzi,
      daComprare,
      costo,
      prezzoLimite: Math.max(...sbagliati.filter((_, i) => r.comprati[i] > 0).map((o) => o.price)),
      riferimento: primoGiusto.price,
      media,
      ultimo,
      giusto,
      sconto: 1 - sbagliati[0].price / giusto,
      giorniConScambi,
      subito: {
        pezzi: subito.reduce((s, x) => s + x.q, 0),
        netto: subito.reduce((s, x) => s + x.q * x.u.netto, 0),
        prezzoMinimo: subito.length ? Math.min(...subito.map((x) => x.u.lordo)) : null,
      },
      conOrdine: { pezzi: conOrdine?.q ?? 0, netto: conOrdine ? conOrdine.q * conOrdine.u.netto : 0, prezzo: prezzoRivendita, capacita },
      incasso,
      guadagno,
      scartati: pezzi - daComprare,
      limite: r.limite,
      cassaNota: d.cassa !== null,
    },
  }
}
