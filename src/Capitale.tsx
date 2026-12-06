// «Capitale disponibile» (Patrimonio): saldo liquido, fondo protetto, ISK negli ordini e merce non venduta.
// Lo stesso riepilogo compare nel piano del budget («Come dividere il budget»).
import { useEffect, useMemo, useState } from 'react'
import { capitaleDisponibile, type OrdineCapitale } from './lib/capitale'
import { esiGet, formattaData, formattaNumero } from './lib/esi'
import { cambiaImpostazioni, useImpostazioni } from './lib/impostazioni'
import { locale, t } from './lib/lingua'
import { costruisciLotti } from './lib/lotti'
import { categoriaDi } from './lib/occasioni'
import { leggiOrigini } from './lib/origini'
import { transazioniSalvate } from './lib/profitti'
import { caricaSkill, ordiniMassimi } from './lib/skill'

const milioni = (n: number) => new Intl.NumberFormat(locale, { maximumFractionDigits: 1 }).format(n / 1_000_000) + ' M'

/** Legge ordini e skill e calcola il capitale disponibile. */
export function useCapitale(characterId: number, saldo: number | null) {
  const imp = useImpostazioni()
  const fondo = imp.fondiPersonali[String(characterId)] ?? 0
  const [ordiniLiberi, setOrdiniLiberi] = useState<number | null>(null)
  const [ordini, setOrdini] = useState<{ lista: OrdineCapitale[]; ora: Date } | null>(null)
  const [gruppi, setGruppi] = useState<Map<number, string>>(new Map())

  useEffect(() => {
    Promise.all([
      caricaSkill(characterId),
      esiGet<{ type_id: number; is_buy_order?: boolean; volume_remain: number; escrow?: number }[]>(`/characters/${characterId}/orders`, true),
    ])
      .then(([s, o]) => {
        setOrdiniLiberi(Math.max(0, ordiniMassimi(s) - o.length))
        setOrdini({
          lista: o.map((x) => ({ typeId: x.type_id, acquisto: !!x.is_buy_order, rimanenti: x.volume_remain, escrow: x.escrow })),
          ora: new Date(),
        })
      })
      .catch(() => {
        setOrdiniLiberi(null)
        setOrdini(null)
      })
  }, [characterId])

  // Merce comprata e non venduta, al prezzo pagato (contabilità per lotto sullo storico salvato)
  const lotti = useMemo(() => costruisciLotti(transazioniSalvate(), [], leggiOrigini()).lotti, [])
  const ultimaTransazione = useMemo(() => transazioniSalvate().reduce<string | null>((m, x) => (m === null || x.date > m ? x.date : m), null), [])
  const cap = useMemo(
    () =>
      saldo === null || ordini === null
        ? null
        : capitaleDisponibile(saldo, fondo, ordini.lista, lotti, (id) => gruppi.get(id) ?? t('Altro')),
    [saldo, fondo, ordini, lotti, gruppi],
  )

  // Categoria di mercato degli oggetti già esposti, per i limiti per categoria
  const tipiEsposti = cap?.esposizioni.map((e) => e.typeId).sort((a, b) => a - b).join(',') ?? ''
  useEffect(() => {
    if (!tipiEsposti) return
    let vivo = true
    const ids = tipiEsposti.split(',').map(Number).slice(0, 60)
    Promise.all(ids.map((id) => categoriaDi(id).then((c) => [id, c ?? 'unknown'] as const).catch(() => [id, 'unknown'] as const))).then(
      (r) => vivo && setGruppi(new Map(r)),
    )
    return () => {
      vivo = false
    }
  }, [tipiEsposti])

  return { cap, ordini, ordiniLiberi, lotti, ultimaTransazione, fondo }
}

export type DatiCapitale = ReturnType<typeof useCapitale>

export function RiepilogoCapitale({ characterId, c }: { characterId: number; c: DatiCapitale }) {
  const imp = useImpostazioni()
  const { cap, ordini, ultimaTransazione, fondo } = c
  const [testoFondo, setTestoFondo] = useState(() => (fondo ? String(fondo / 1_000_000) : '0'))
  const valoreFondo = Number(testoFondo.replace(',', '.')) * 1_000_000
  const fondoValido = testoFondo.trim() !== '' && Number.isFinite(valoreFondo) && valoreFondo >= 0
  const salvaFondo = (testo: string) => {
    setTestoFondo(testo)
    const v = Number(testo.replace(',', '.')) * 1_000_000
    if (testo.trim() !== '' && Number.isFinite(v) && v >= 0)
      cambiaImpostazioni({ fondiPersonali: { ...imp.fondiPersonali, [String(characterId)]: v } })
  }

  return (
      <div className="capitale">
        <h4>{t('Il tuo capitale')}</h4>
        <div className="filtri">
          <label>
            <span className={`etichetta ${fondoValido ? '' : 'da-correggere'}`}>
              {t('Fondo per nave e fitting (milioni ISK)')} {!fondoValido && <em>{t('da correggere')}</em>}
            </span>
            <input inputMode="decimal" value={testoFondo} aria-invalid={!fondoValido || undefined} onChange={(e) => salvaFondo(e.target.value)} />
          </label>
        </div>
        {cap ? (
          <>
            <div className="riepilogo">
              <div className="riquadro">
                <div className="etichetta">{t('Saldo liquido')}</div>
                <div className="valore isk-piccolo">{milioni(cap.liquido)}</div>
              </div>
              <div className="riquadro">
                <div className="etichetta">{t('Fondo protetto')}</div>
                <div className="valore isk-piccolo">{milioni(cap.fondoProtetto)}</div>
              </div>
              <div className="riquadro">
                <div className="etichetta">{t('Capitale spendibile')}</div>
                <div className="valore isk-piccolo">{milioni(cap.spendibile)}</div>
              </div>
            </div>
            <ul className="piccolo voci-conto">
              <li>{t('Saldo liquido: il portafoglio in alto. Il gioco ha già tolto gli ISK fermi negli ordini di acquisto: non li tolgo una seconda volta.')}</li>
              <li>{t('ISK fermi negli ordini di acquisto (escrow): {isk}.', { isk: milioni(cap.escrow) })}</li>
              <li>
                {t('Merce comprata e non ancora venduta, al prezzo pagato: {isk}. Il prezzo a cui speri di venderla non è capitale disponibile.', {
                  isk: milioni(cap.inventarioACosto),
                })}
              </li>
              {cap.senzaCosto.length > 0 && (
                <li>
                  {t('Pezzi in vendita senza un acquisto salvato: {pezzi} su {n} oggetti. Il loro costo non è noto: non lo conto come zero.', {
                    pezzi: formattaNumero(cap.senzaCosto.reduce((s, x) => s + x.pezzi, 0)),
                    n: cap.senzaCosto.length,
                  })}
                </li>
              )}
              {cap.perGruppo.length > 0 && (
                <li>
                  {t('Già esposti per categoria: {elenco}. Il piano ne tiene conto nei limiti per oggetto e per categoria.', {
                    elenco: cap.perGruppo
                      .slice(0, 5)
                      .map((g) => `${g.gruppo === 'unknown' ? t('Altro') : g.gruppo} ${milioni(g.isk)}`)
                      .join(', '),
                  })}
                </li>
              )}
              <li className="tenue">
                {t('Ordini letti alle {ora}; CCP li aggiorna ogni 20 minuti.', {
                  ora: ordini!.ora.toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit' }),
                })}{' '}
                {ultimaTransazione
                  ? t('Compravendite salvate fino al {data}: apri Profitti o Lotti per aggiornarle.', { data: formattaData(ultimaTransazione) })
                  : t('Nessuna compravendita salvata: apri Profitti o Lotti per leggerle da CCP.')}
              </li>
            </ul>
          </>
        ) : (
          <p className="tenue piccolo">{t('Leggo saldo e ordini…')}</p>
        )}
      </div>
  )
}

export default function CapitaleDisponibile({ characterId, saldo }: { characterId: number; saldo: number | null }) {
  const c = useCapitale(characterId, saldo)
  return (
    <section className="pannello capitale-pagina">
      <h2>{t('Capitale disponibile')}</h2>
      <p className="tenue piccolo">
        {t('Quanti ISK puoi usare davvero per nuovi acquisti: il saldo meno il fondo che proteggi per nave e fitting. Per dividerli fra le occasioni usa «Come dividere il budget» in Trading → Occasioni in stazione.')}
      </p>
      <RiepilogoCapitale characterId={characterId} c={c} />
      <div className="azioni">
        <button onClick={() => cambiaImpostazioni({ gruppo: 'trading', schedaTrading: 'stazione' })}>{t('Vai alle occasioni')}</button>
      </div>
    </section>
  )
}
