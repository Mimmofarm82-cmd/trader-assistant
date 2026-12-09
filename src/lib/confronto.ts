// Previsioni contro realtà: per ogni occasione su cui hai copiato il prezzo d'acquisto,
// quanto il programma prevedeva di farti guadagnare e quanto hai guadagnato davvero
// con quell'oggetto nei 7 giorni dopo (tasse e commissioni stimate tolte).
import { leggiPrevisioni, type Previsione } from './previsioni'
import { contabilitaDi, marginiVendite } from './contabilita'
import { aggiornaStorico, type Transazione } from './profitti'
import { tasseDelPersonaggio, type Tasse } from './tasse'

const GIORNO = 86_400_000
const FINESTRA = 7 // giorni dopo la previsione
const ORA = 3_600_000

export type Esito = 'confrontata' | 'in corso' | 'non comprato'

export interface Riga {
  p: Previsione
  esito: Esito
  giorni: number // giorni guardati (al massimo 7)
  previsto: number
  reale: number
}

export interface Confronto {
  righe: Riga[] // dalla più recente
  previsto: number // somma delle confrontate
  reale: number
  quota: number | null // reale / previsto
  confrontate: number
}

export function confronta(previsioni: Previsione[], transazioni: Transazione[], tasse: Tasse, adesso = Date.now()): Confronto {
  // Costo FIFO dei pezzi venduti (comprati prima della vendita); senza acquisto documentato vale il prezzo previsto
  const margini = marginiVendite(contabilitaDi(transazioni))
  const ordinate = [...previsioni].sort((a, b) => a.quando - b.quando)
  const ultimaPerTipo = new Map<number, number>()
  const righe: Riga[] = []
  for (const p of ordinate) {
    // Due previsioni sullo stesso oggetto nella stessa settimana contano una volta sola
    const prima = ultimaPerTipo.get(p.typeId)
    if (prima !== undefined && p.quando - prima < FINESTRA * GIORNO) continue
    ultimaPerTipo.set(p.typeId, p.quando)

    const giorni = Math.min(FINESTRA, (adesso - p.quando) / GIORNO)
    const fine = p.quando + FINESTRA * GIORNO
    const mie = transazioni.filter((x) => {
      const q = Date.parse(x.date)
      return x.type_id === p.typeId && q >= p.quando - ORA && q <= fine
    })
    const comprato = mie.some((x) => x.is_buy && Date.parse(x.date) <= p.quando + 2 * GIORNO)
    let esito: Esito = 'confrontata'
    if (!comprato) esito = giorni < 2 ? 'in corso' : 'non comprato'
    else if (giorni < 1) esito = 'in corso'

    let reale = 0
    for (const x of mie) {
      const valore = x.quantity * x.unit_price
      if (x.is_buy) reale -= valore * tasse.broker
      else {
        const m = margini.get(x.transaction_id)
        const coperti = m?.coperti ?? 0
        const margine = (m ? m.incassoCoperto - m.costo : 0) + (x.quantity - coperti) * (x.unit_price - p.prezzoAcquisto)
        reale += margine - valore * (tasse.vendita + tasse.broker)
      }
    }
    righe.push({ p, esito, giorni, previsto: p.profittoAtteso * giorni, reale })
  }
  const fatte = righe.filter((r) => r.esito === 'confrontata')
  const previsto = fatte.reduce((a, r) => a + r.previsto, 0)
  const reale = fatte.reduce((a, r) => a + r.reale, 0)
  return {
    righe: righe.reverse(),
    previsto,
    reale,
    quota: previsto > 0 ? reale / previsto : null,
    confrontate: fatte.length,
  }
}

export async function caricaConfronto(characterId: number): Promise<Confronto> {
  const [{ transazioni }, tasse] = await Promise.all([aggiornaStorico(characterId), tasseDelPersonaggio(characterId)])
  return confronta(leggiPrevisioni(), transazioni, tasse)
}
