// MILCHATS: recibe las notificaciones push y abre el panel al tocarlas.
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));

self.addEventListener('push', (e) => {
  let d = {};
  try { d = e.data ? e.data.json() : {}; } catch (_) { d = { titulo: 'MILCHATS', cuerpo: e.data ? e.data.text() : '' }; }
  const titulo = d.titulo || 'MILCHATS';
  e.waitUntil(self.registration.showNotification(titulo, {
    body: d.cuerpo || '',
    icon: '/icon-192.png',
    badge: '/favicon-48.png',
    tag: d.tag || 'milchats',
    renotify: true,
    vibrate: [200, 100, 200],
    data: { url: d.url || '/panel?tab=avisos' },
  }).then(async () => {
    // Si el panel esta abierto, que suene el tono elegido en ese dispositivo
    const todas = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    todas.forEach((c) => c.postMessage({ t: 'sonido', tipo: d.tipo || '' }));
  }));
});

self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  const url = (e.notification.data && e.notification.data.url) || '/panel?tab=avisos';
  e.waitUntil((async () => {
    const todas = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    for (const c of todas) {
      if (c.url.includes('/panel') && 'focus' in c) { try { await c.navigate(url); } catch (_) {} return c.focus(); }
    }
    return self.clients.openWindow(url);
  })());
});
