import { useEffect, useState } from 'react'
import { AUTOMAZIONE, HUB } from './config'
import { caricaContratti } from './lib/contratti'
import { pubblica, useUltimeOccasioni, type Cosa } from './lib/daFare'
import { dividi } from './lib/divisione'
import { esiGet, formattaBreve, formattaIsk, formattaNumero } from './lib/esi'
import { useImpostazioni } from './lib/impostazioni'
import { t } from './lib/lingua'
import { caricaMagazzino } from './lib/magazzino'
import { prezzoSotto } from './lib/prezzi'
import { leggiDaRivendere } from './lib/rivendere'
import { caricaSkill, ordiniMassimi } from './lib/skill'

const senzaIsk = (n: number) => formattaIsk(n).replace(' ISK', '')

// «L'ho fatto» sugli ISK fermi: non lo ripropongo finché il portafoglio non cambia di molto
const CHIAVE_ISK = 'ta.isk-fermi-visto'
const giaVisto = (saldo: number) => {
  const v = Number(sessionStorage.getItem(CHIAVE_ISK))
  return v > 0 && Math.abs(saldo - v) / v < 0.2
}

/**
 * Sempre montato, non mostra niente: in sottofondo controlla contratti, magazzino e portafoglio
 * e mette in «Cosa fare adesso» quello che aspetta un tuo clic nel gioco.
 */
export default function Automazioni({ characterId, saldo }: { characterId: number; saldo: number | null }) {
  const imp = useImpostazioni()
  const hub = HUB[imp.hubIndice] ?? HUB[0]

  // Contratti scaduti da ritirare
  useEffect(() => {
    const controlla = () =>
      caricaContratti(characterId, hub)
        .then((c) =>
          pubblica(
            'contratti',
            (c?.attivi ?? [])
              .filter((x) => x.mio && x.situazione === 'scaduto')
              .map(
                (x): Cosa => ({
                  id: `contratto-${x.id}`,
                  fonte: 'contratti',
                  priorita: 2,
                  icona: '📜',
                  titolo: t('Contratto scaduto: {titolo}', { titolo: x.titolo }),
                  dettaglio: t('Nessuno l’ha accettato: ritiralo nel gioco, così la merce torna libera.'),
                  valore: x.valoreOrdine ?? x.prezzo,
                  vai: { etichetta: t('Vedi i contratti'), dove: { gruppo: 'ordini', schedaOrdini: 'contratti' } },
                }),
              ),
          ),
        )
        .catch(() => {}) // è un aiuto in più: se CCP non risponde riprovo al giro dopo
    controlla()
    const id = setInterval(controlla, AUTOMAZIONE.contrattiOgniMinuti * 60_000)
    return () => clearInterval(id)
  }, [characterId, hub])

  // Merce ferma nel tuo hub che vale la pena mettere in vendita
  useEffect(() => {
    const controlla = () =>
      caricaMagazzino(characterId, hub)
        .then((m) => {
          const giaInLista = new Set(leggiDaRivendere().map((x) => x.typeId)) // li propone già «Da rivendere»
          pubblica(
            'magazzino',
            (m?.ferma ?? [])
              .filter((x) => x.nelHub && x.ordine >= AUTOMAZIONE.merceFermaMinima && !giaInLista.has(x.typeId))
              .sort((a, b) => b.ordine - a.ordine)
              .slice(0, 3)
              .map((x): Cosa => {
                const prezzo = prezzoSotto(x.ordine / x.quantita)
                return {
                  id: `ferma-${x.typeId}-${x.luogoId}`,
                  fonte: 'magazzino',
                  priorita: 2,
                  icona: '📦',
                  titolo: t('Merce ferma: {n} × {nome}', { n: formattaNumero(x.quantita), nome: x.nome }),
                  dettaglio: t('Vale circa {isk} ISK ed è già a {hub}: mettila in vendita a {prezzo} ISK.', {
                    isk: formattaBreve(x.ordine),
                    hub: hub.nome,
                    prezzo: senzaIsk(prezzo),
                  }),
                  valore: x.ordine,
                  apri: { typeId: x.typeId, prezzo, quantita: x.quantita },
                }
              }),
          )
        })
        .catch(() => {})
    controlla()
    const id = setInterval(controlla, AUTOMAZIONE.magazzinoOgniMinuti * 60_000)
    return () => clearInterval(id)
  }, [characterId, hub])

  // ISK fermi nel portafoglio: come investirli tra le ultime occasioni trovate
  const ultime = useUltimeOccasioni()
  const [ordiniLiberi, setOrdiniLiberi] = useState<number | null>(null)
  useEffect(() => {
    Promise.all([caricaSkill(characterId), esiGet<unknown[]>(`/characters/${characterId}/orders`, true)])
      .then(([s, o]) => setOrdiniLiberi(Math.max(0, ordiniMassimi(s) - o.length)))
      .catch(() => setOrdiniLiberi(null))
  }, [characterId, ultime])

  useEffect(() => {
    if (saldo === null) return
    const liberi = saldo * (1 - AUTOMAZIONE.riserva)
    if (liberi < AUTOMAZIONE.iskFermiMinimi || giaVisto(saldo)) {
      pubblica('isk', [])
      return
    }
    const base = {
      id: 'isk-fermi',
      fonte: 'isk' as const,
      priorita: 3 as const,
      icona: '💰',
      titolo: t('Hai {isk} ISK fermi nel portafoglio', { isk: formattaBreve(saldo) }),
      valore: liberi,
      fatto: () => {
        sessionStorage.setItem(CHIAVE_ISK, String(saldo))
        pubblica('isk', [])
      },
    }
    if (!ultime || ultime.elenco.length === 0) {
      pubblica('isk', [
        {
          ...base,
          dettaglio: t('Cerca le occasioni e ti dico come investirli.'),
          vai: { etichetta: t('Cerca le occasioni'), dove: { gruppo: 'commercio', schedaCommercio: 'stazione' } },
        },
      ])
      return
    }
    const d = dividi(ultime.elenco, liberi, ordiniLiberi)
    if (!d.parti.length) {
      pubblica('isk', [])
      return
    }
    pubblica('isk', [
      {
        ...base,
        dettaglio: (d.parti.length === 1
          ? t('Ti propongo di investirne {isk} in 1 ordine di acquisto: profitto atteso {profitto} al giorno. Il {riserva} resta libero per commissioni e modifiche.', {
              isk: formattaBreve(d.investito),
              profitto: formattaIsk(d.profitto),
              riserva: `${Math.round(AUTOMAZIONE.riserva * 100)}%`,
            })
          : t('Ti propongo di investirne {isk} in {n} ordini di acquisto: profitto atteso {profitto} al giorno. Il {riserva} resta libero per commissioni e modifiche.', {
              isk: formattaBreve(d.investito),
              n: d.parti.length,
              profitto: formattaIsk(d.profitto),
              riserva: `${Math.round(AUTOMAZIONE.riserva * 100)}%`,
            })),
        righe: d.parti.map((x) => ({
          typeId: x.o.typeId,
          nome: x.o.nome,
          testo: t('{n} pezzi a {prezzo} ISK (circa {isk} ISK)', {
            n: formattaNumero(x.pezzi),
            prezzo: senzaIsk(x.o.prezzoAcquisto),
            isk: formattaBreve(x.isk),
          }),
          prezzo: x.o.prezzoAcquisto,
          quantita: x.pezzi,
        })),
        vai: { etichetta: t('Vedi le occasioni'), dove: { gruppo: 'commercio', schedaCommercio: 'stazione' } },
      },
    ])
  }, [saldo, ultime, ordiniLiberi])

  return null
}
