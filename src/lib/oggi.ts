// Pagina «Oggi» della modalità Industria: dal piano seguito e dai lavori letti da CCP, le cose da fare
// nel gioco e la cassa ancora da spendere. Funzioni pure: si provano con node --test.
import type { EsitoInvenzione, FaseLavoro, LottoRiconciliato, PianoSalvato } from './piano'

const GIORNO = 86_400_000

// verifica: invenzione consegnata, ma non so ancora quante copie sono uscite; scarsa: ne sono uscite meno del necessario
export type TipoPasso = 'consegna' | 'avvia' | 'verifica' | 'scarsa' | 'vendi' | 'prossimo' | 'aspetta'

export interface PassoPiano {
  lotto: number // posizione nel piano
  tipo: TipoPasso
  fase: FaseLavoro | null // la fase da avviare, consegnare o aspettare (null per vendere)
  run: number // run (tentativi per l'invenzione) da avviare o pronti; per vendere, i run del lotto
  inizio: number // avvio previsto dal calendario del piano
  fine: number // fine prevista dal calendario del piano
  ritardo: boolean // da avviare quando la fase doveva già essere finita: il calendario è da rifare
  invenzione?: EsitoInvenzione // per «verifica» e «scarsa»
}

const ORDINE: Record<TipoPasso, number> = { consegna: 0, scarsa: 1, verifica: 1, avvia: 1, vendi: 2, prossimo: 3, aspetta: 4 }

/**
 * Per ogni lotto del piano il passo che tocca al giocatore: consegnare i lavori pronti (copie e
 * invenzioni restano nel lavoro finché non le consegni, e la fase dopo non può partire), avviare la
 * fase successiva quando il calendario lo prevede, aspettare i lavori in corso, vendere quello che è
 * consegnato. Per il T2, invenzione consegnata non vuol dire riuscita: la produzione si avvia solo
 * quando le copie uscite (o quelle che hai) bastano; altrimenti si verifica o si riduce. Prima le cose da fare adesso.
 */
export function passiDelPiano(p: PianoSalvato, r: LottoRiconciliato[], ora: number): PassoPiano[] {
  const passi: PassoPiano[] = []
  r.forEach((l, i) => {
    const lotto = p.lotti[i]
    if (!lotto) return
    const tempi = (fase: FaseLavoro | null) => {
      const x = lotto.lavori.filter((j) => fase === null || j.fase === fase)
      return x.length ? { inizio: Math.min(...x.map((j) => j.inizio)), fine: Math.max(...x.map((j) => j.fine)) } : { inizio: ora, fine: ora }
    }
    const passo = (tipo: TipoPasso, fase: FaseLavoro | null, run: number, ritardo = false) =>
      passi.push({ lotto: i, tipo, fase, run, ...tempi(fase), ritardo })
    if (l.stato === 'consegnato') return passo('vendi', null, lotto.run)
    for (const f of l.fasi) {
      const finiti = f.pronti + f.consegnati
      if (f.avviati >= f.pianificati) {
        if (f.consegnati >= f.pianificati) continue // fase chiusa: si guarda la prossima
        if (finiti >= f.pianificati) return passo('consegna', f.fase, f.pronti)
        return passo('aspetta', f.fase, f.avviati - finiti)
      }
      // Fase da avviare (o avviata solo in parte): conta il calendario del piano
      const { inizio, fine } = tempi(f.fase)
      if (f.pronti > 0) return passo('consegna', f.fase, f.pronti)
      const inv = l.invenzione
      if (f.fase === 'produzione' && inv && inv.esito !== 'riuscita' && inv.esito !== 'in-attesa') {
        if (inv.esito === 'scarsa') passo('scarsa', 'produzione', inv.runPossibili ?? 0)
        else passo('verifica', 'invenzione', inv.runServono)
        passi[passi.length - 1].invenzione = inv
        return
      }
      return passo(inizio <= ora ? 'avvia' : 'prossimo', f.fase, f.pianificati - f.avviati, ora > fine)
    }
  })
  return passi.sort((a, b) => ORDINE[a.tipo] - ORDINE[b.tipo] || Number(b.ritardo) - Number(a.ritardo) || a.inizio - b.inizio)
}

/**
 * La cassa dei lotti ancora da avviare (prenotata dal piano, non ancora spesa) e quella dei lotti
 * avviati (spesa almeno in parte: quanto, il programma non lo sa).
 */
export function cassaDelPiano(p: PianoSalvato, r: LottoRiconciliato[]): { daAvviare: number; avviati: number } {
  let daAvviare = 0
  let avviati = 0
  r.forEach((l, i) => {
    const c = p.lotti[i]?.cassa ?? 0
    if (l.stato === 'da-avviare') daAvviare += c
    else if (l.stato === 'in-corso') avviati += c
  })
  return { daAvviare, avviati }
}

/** Quando finisce l'orizzonte del piano: dopo, il calendario non vale più e conviene prepararne uno nuovo. */
export const fineDelPiano = (p: PianoSalvato) => p.creato + p.orizzonteGiorni * GIORNO
