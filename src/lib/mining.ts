import { useEffect, useState } from 'react'
// Il mio mining: quanto ho estratto negli ultimi 30 giorni e quanto vale oggi, grezzo o raffinato.
// Solo lettura, permesso esi-industry (registro minerario del personaggio).
import type { Hub } from '../config'
import { esiGetTutte } from './esi'
import { nomiOggetti } from './esporta'
import { haPermesso } from './eveAuth'
import { caricaMinerale, confronta, prezziMinerale, type Confronto, type Lato } from './minerale'
import type { Skill } from './skill'

export const PERMESSO_MINING = 'esi-industry.read_character_mining.v1'

interface VoceEsi {
  date: string // AAAA-MM-GG
  quantity: number
  solar_system_id: number
  type_id: number
}

export interface RigaMining {
  typeId: number
  nome: string
  pezzi: number
  m3: number
  grezzo: number | null // ISK vendendo la roccia
  raffinato: number | null // ISK vendendo i materiali
  confronto: Confronto | null
}

export interface Mining {
  righe: RigaMining[]
  giorni: { data: string; m3: number }[] // gli ultimi 30 giorni, anche quelli a zero
  sistemi: { nome: string; m3: number }[]
  m3: number
  grezzo: number // tutto venduto grezzo
  migliore: number // per ogni roccia la strada migliore, grezzo o raffinato
}

export async function caricaMining(
  characterId: number,
  hub: Hub,
  skill: Skill | null,
  lato: Lato,
  base: number,
  tassa: number,
): Promise<Mining | null> {
  if (!haPermesso(PERMESSO_MINING)) return null
  const da = new Date(Date.now() - 30 * 86_400_000).toISOString().slice(0, 10)
  const [voci, dati] = await Promise.all([
    esiGetTutte<VoceEsi>(`/characters/${characterId}/mining`, true).then((v) => v.filter((x) => x.date >= da)),
    caricaMinerale(),
  ])
  const rocce = new Map(dati.rocce.map((r) => [r.id, r]))
  const tipi = [...new Set(voci.map((v) => v.type_id))]
  const sistemiId = [...new Set(voci.map((v) => v.solar_system_id))]
  const materiali = tipi.flatMap((id) => rocce.get(id)?.materiali.map((m) => m.id) ?? [])
  const [prezzi, nomi] = await Promise.all([
    tipi.length ? prezziMinerale(hub, [...new Set([...tipi, ...materiali])], lato) : Promise.resolve(new Map<number, number>()),
    voci.length ? nomiOggetti([...tipi, ...sistemiId]) : Promise.resolve(new Map<number, string>()),
  ])

  const perTipo = new Map<number, number>()
  const perSistema = new Map<number, number>()
  const perGiorno = new Map<string, number>()
  const volume = (id: number) => rocce.get(id)?.volume ?? 0
  for (const v of voci) {
    perTipo.set(v.type_id, (perTipo.get(v.type_id) ?? 0) + v.quantity)
    const m3 = v.quantity * volume(v.type_id)
    perSistema.set(v.solar_system_id, (perSistema.get(v.solar_system_id) ?? 0) + m3)
    perGiorno.set(v.date, (perGiorno.get(v.date) ?? 0) + m3)
  }

  const righe: RigaMining[] = [...perTipo.entries()].map(([id, pezzi]) => {
    const r = rocce.get(id)
    const c = r ? confronta([r], skill, prezzi, tassa, base)[0] : null
    const m3 = pezzi * volume(id)
    return {
      typeId: id,
      nome: nomi.get(id) ?? r?.nome ?? String(id),
      pezzi,
      m3,
      grezzo: c?.grezzoM3 != null ? c.grezzoM3 * m3 : null,
      raffinato: c?.raffinatoM3 != null ? c.raffinatoM3 * m3 : null,
      confronto: c,
    }
  })
  righe.sort((a, b) => Math.max(b.grezzo ?? 0, b.raffinato ?? 0) - Math.max(a.grezzo ?? 0, a.raffinato ?? 0))

  const giorni = Array.from({ length: 30 }, (_, i) => {
    const data = new Date(Date.now() - (29 - i) * 86_400_000).toISOString().slice(0, 10)
    return { data, m3: perGiorno.get(data) ?? 0 }
  })
  return {
    righe,
    giorni,
    sistemi: [...perSistema.entries()].map(([id, m3]) => ({ nome: nomi.get(id) ?? String(id), m3 })).sort((a, b) => b.m3 - a.m3),
    m3: righe.reduce((s, r) => s + r.m3, 0),
    grezzo: righe.reduce((s, r) => s + (r.grezzo ?? 0), 0),
    migliore: righe.reduce((s, r) => s + Math.max(r.grezzo ?? 0, r.raffinato ?? 0), 0),
  }
}

// L'ultimo riepilogo del mining letto in questa visita, condiviso con lo spazio di lavoro.
let ultimoMining: { dati: Mining | null; ora: Date } | null = null
const ascoltatoriMining = new Set<() => void>()

export function pubblicaMining(dati: Mining | null): void {
  ultimoMining = { dati, ora: new Date() }
  ascoltatoriMining.forEach((f) => f())
}

export function useUltimoMining() {
  const [v, setV] = useState(ultimoMining)
  useEffect(() => {
    const f = () => setV(ultimoMining)
    ascoltatoriMining.add(f)
    f()
    return () => {
      ascoltatoriMining.delete(f)
    }
  }, [])
  return v
}
