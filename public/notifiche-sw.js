// Caricato dal service worker dell'app: toccando una notifica si apre il programma
// (o si torna alla finestra già aperta).
self.addEventListener('notificationclick', (evento) => {
  evento.notification.close()
  evento.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((finestre) => {
      const aperta = finestre.find((f) => new URL(f.url).origin === self.location.origin)
      if (aperta) return aperta.focus()
      return self.clients.openWindow('/')
    }),
  )
})
