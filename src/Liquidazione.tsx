// «Piano di liquidazione» (Patrimonio): quanto incasseresti vendendo subito la merce rimasta e come
// liberare gli ISK fermi. Usa lo storico delle compravendite salvato, aggiornato da CCP quando apri la pagina.
import { useCallback, useEffect, useMemo, useState } from 'react'
import { HUB } from './config'
import { nomiOggetti } from './lib/esporta'
import { useImpostazioni } from './lib/impostazioni'
import { t } from './lib/lingua'
import { costruisciLotti } from './lib/lotti'
import { leggiOrigini } from './lib/origini'
import { aggiornaStorico, type Transazione, type VoceRegistro } from './lib/profitti'
import { ValoreDiLiquidazione } from './Lotti'

export default function Liquidazione({ characterId }: { characterId: number }) {
  const imp = useImpostazioni()
  const hub = HUB[imp.hubIndice] ?? HUB[0]
  const [storico, setStorico] = useState<{ transazioni: Transazione[]; registro: VoceRegistro[] } | null>(null)
  const [nomi, setNomi] = useState<Map<number, string>>(new Map())
  const [errore, setErrore] = useState<string | null>(null)
  const [caricamento, setCaricamento] = useState(false)

  const carica = useCallback(async () => {
    setCaricamento(true)
    try {
      const s = await aggiornaStorico(characterId)
      setStorico(s)
      setErrore(null)
      const ids = [...new Set(s.transazioni.map((x) => x.type_id))]
      if (ids.length) setNomi(await nomiOggetti(ids))
    } catch (e) {
      setErrore((e as Error).message)
    } finally {
      setCaricamento(false)
    }
  }, [characterId])

  useEffect(() => {
    carica()
  }, [carica])

  const lotti = useMemo(() => (storico ? costruisciLotti(storico.transazioni, storico.registro, leggiOrigini()).lotti : null), [storico])
  const conRimasti = lotti?.some((l) => l.quantitaResidua > 0) ?? false
  const nome = (id: number) => nomi.get(id) ?? t('Oggetto {id}', { id })

  return (
    <section className="liquidazione-pagina">
      <div className="ordini-testata">
        <h2>{t('Piano di liquidazione')}</h2>
        <button onClick={carica} disabled={caricamento}>
          {caricamento ? t('Calcolo…') : t('Aggiorna')}
        </button>
      </div>
      {errore && (
        <div className="errore" role="alert">
          {errore}
        </div>
      )}
      {!lotti && !errore && <p className="tenue">{t('Leggo le compravendite da CCP…')}</p>}
      {lotti && !conRimasti && (
        <p className="tenue">{t('Nessuna merce comprata per trading ancora da vendere: non c’è niente da liquidare.')}</p>
      )}
      {lotti && conRimasti && <ValoreDiLiquidazione characterId={characterId} lotti={lotti} stazione={hub.stazione} nome={nome} />}
    </section>
  )
}
