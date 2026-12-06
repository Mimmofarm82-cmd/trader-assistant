// Piccolo archivio chiave → valore in IndexedDB, che ha molto più spazio di localStorage.
// Serve per conservare la copia «di prima» di un ripristino, così lo si può annullare.
const DB = 'trader-assistant'
const STORE = 'archivio'

function apri(): Promise<IDBDatabase> {
  return new Promise((ok, ko) => {
    const r = indexedDB.open(DB, 1)
    r.onupgradeneeded = () => r.result.createObjectStore(STORE)
    r.onsuccess = () => ok(r.result)
    r.onerror = () => ko(r.error)
  })
}

async function operazione<T>(modo: IDBTransactionMode, fai: (s: IDBObjectStore) => IDBRequest): Promise<T> {
  const db = await apri()
  try {
    return await new Promise<T>((ok, ko) => {
      const tx = db.transaction(STORE, modo)
      const r = fai(tx.objectStore(STORE))
      tx.oncomplete = () => ok(r.result as T)
      tx.onerror = () => ko(tx.error)
      tx.onabort = () => ko(tx.error)
    })
  } finally {
    db.close()
  }
}

export const leggiArchivio = <T>(chiave: string) => operazione<T | undefined>('readonly', (s) => s.get(chiave))
export const scriviArchivio = (chiave: string, valore: unknown) => operazione<IDBValidKey>('readwrite', (s) => s.put(valore, chiave))
export const cancellaArchivio = (chiave: string) => operazione<undefined>('readwrite', (s) => s.delete(chiave))
