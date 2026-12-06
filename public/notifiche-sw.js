// Caricato dal service worker dell'app: toccando una notifica si apre il programma
// (o si torna alla finestra già aperta) sulla pagina della notifica, se ne ha una (#/ordini/ordini…).
self.addEventListener('notificationclick', (evento) => {
  evento.notification.close()
  const dove = evento.notification.data && evento.notification.data.dove
  const valido = typeof dove === 'string' && /^#\/[a-z/]+$/.test(dove)
  evento.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((finestre) => {
      const aperta = finestre.find((f) => new URL(f.url).origin === self.location.origin)
      if (aperta) {
        if (valido) aperta.postMessage({ tipo: 'ta-vai', dove })
        return aperta.focus()
      }
      return self.clients.openWindow(valido ? '/' + dove : '/')
    }),
  )
})
