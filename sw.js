/**
 * Service Worker Local-First App Cliente - FidelizaCard (v2.4 PWA Dual)
 * Responsabilidades:
 * - Cacheo de archivos estaticos de la tarjeta Wallet Pass para modo sin conexion
 * - Estrategia Cache-First con actualizacion en segundo plano
 * - Aislamiento de alcance respecto a /admin/ y limpieza selectiva de caches
 * Reglas estrictas: Vanilla JS puro, cero barras verticales, maximo 300 lineas
 */

const CACHE_NAME = 'fideliza-card-v13';

const STATIC_ASSETS = [
  './',
  './index.html',
  './manifest.json',
  './styles/variables.css',
  './styles/main.css',
  './styles/card.css',
  './styles/modals.css',
  './styles/features.css',
  './scripts/config.js',
  './scripts/app.js',
  './scripts/services/storage-service.js',
  './scripts/services/supabase-client.js',
  './scripts/services/push-service.js',
  './scripts/services/install-service.js',
  './scripts/components/customer-form.js',
  './scripts/components/loyalty-card.js',
  './scripts/components/card-customizer-modal.js',
  './scripts/components/redeem-modal.js',
  './scripts/components/redeem-views.js',
  './scripts/components/qr-scanner-modal.js',
  './scripts/components/slide-confirm.js',
  './scripts/components/demo-bar.js',
  './scripts/utils/dom.js',
  './scripts/utils/icons.js',
  './scripts/utils/qr-generator.js',
  './scripts/utils/sound-fx.js',
  './scripts/utils/theme-applier.js',
  './assets/icon-192.png',
  './assets/icon-512.png',
  './assets/badge-96.png'
];

self.addEventListener('install', function (event) {
  event.waitUntil(
    caches.open(CACHE_NAME).then(function (cache) {
      return cache.addAll(STATIC_ASSETS);
    }).then(function () {
      return self.skipWaiting();
    })
  );
});

self.addEventListener('activate', function (event) {
  event.waitUntil(
    caches.keys().then(function (cacheNames) {
      return Promise.all(
        cacheNames.map(function (cacheName) {
          if (cacheName.indexOf('fideliza-card-') === 0) {
            if (cacheName !== CACHE_NAME) {
              return caches.delete(cacheName);
            }
          }
        })
      );
    }).then(function () {
      return self.clients.claim();
    })
  );
});

self.addEventListener('fetch', function (event) {
  if (event.request.method !== 'GET') {
    return;
  }

  const requestUrl = new URL(event.request.url);

  if (requestUrl.origin !== self.location.origin) {
    return;
  }

  if (requestUrl.pathname.indexOf('/admin/') !== -1) {
    return;
  }

  event.respondWith(
    caches.match(event.request).then(function (cachedResponse) {
      if (cachedResponse) {
        fetch(event.request).then(function (networkResponse) {
          if (networkResponse) {
            if (networkResponse.status === 200) {
              caches.open(CACHE_NAME).then(function (cache) {
                cache.put(event.request, networkResponse);
              });
            }
          }
        }).catch(function () {
          // Modo sin conexion activo
        });
        return cachedResponse;
      }

      return fetch(event.request).then(function (networkResponse) {
        if (!networkResponse) {
          return networkResponse;
        }
        if (networkResponse.status !== 200) {
          return networkResponse;
        }
        if (networkResponse.type !== 'basic') {
          return networkResponse;
        }

        const responseToCache = networkResponse.clone();
        caches.open(CACHE_NAME).then(function (cache) {
          cache.put(event.request, responseToCache);
        });

        return networkResponse;
      }).catch(function () {
        const acceptHeader = event.request.headers.get('accept');
        if (acceptHeader) {
          if (acceptHeader.indexOf('text/html') !== -1) {
            return caches.match('./index.html');
          }
        }
      });
    })
  );
});

self.addEventListener('push', function (event) {
  const payload = {
    title: 'FidelizaCard',
    body: 'Tienes una novedad en tu tarjeta.',
    url: './',
    tag: 'fideliza-push',
    image: '',
    actions: [{ action: 'open-card', title: 'Ver mi tarjeta' }],
    requireInteraction: true
  };

  if (event.data) {
    try {
      const parsed = event.data.json();
      if (parsed && parsed.title) {
        payload.title = parsed.title;
      }
      if (parsed && parsed.body) {
        payload.body = parsed.body;
      }
      if (parsed && parsed.url) {
        payload.url = parsed.url;
      }
      if (parsed && parsed.tag) {
        payload.tag = parsed.tag;
      }
      if (parsed && parsed.image) {
        payload.image = parsed.image;
      }
      if (parsed && Array.isArray(parsed.actions) && parsed.actions.length > 0) {
        payload.actions = parsed.actions.slice(0, 2);
      }
      if (parsed && typeof parsed.requireInteraction === 'boolean') {
        payload.requireInteraction = parsed.requireInteraction;
      }
    } catch (e) {
      payload.body = event.data.text() || payload.body;
    }
  }

  const options = {
    body: payload.body,
    icon: './assets/icon-192.png',
    badge: './assets/badge-96.png',
    tag: payload.tag,
    renotify: true,
    vibrate: [200, 100, 200],
    requireInteraction: payload.requireInteraction,
    actions: payload.actions,
    data: { url: payload.url }
  };

  if (payload.image) {
    options.image = payload.image;
  }

  event.waitUntil(
    self.registration.showNotification(payload.title, options).catch(function () {
      return self.registration.showNotification(payload.title, {
        body: payload.body,
        icon: './assets/icon-192.png',
        badge: './assets/badge-96.png',
        tag: payload.tag,
        data: { url: payload.url }
      });
    })
  );
});

self.addEventListener('notificationclick', function (event) {
  event.notification.close();
  const targetUrl =
    event.notification && event.notification.data && event.notification.data.url
      ? event.notification.data.url
      : './';

  event.waitUntil(
    clients.matchAll({ type: 'window', includeUncontrolled: true }).then(function (clientList) {
      for (let i = 0; i < clientList.length; i++) {
        const client = clientList[i];
        if (client.url && 'focus' in client) {
          return client.focus();
        }
      }
      if (clients.openWindow) {
        return clients.openWindow(targetUrl);
      }
    })
  );
});
