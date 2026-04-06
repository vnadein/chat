/**
 * Полная очистка всех данных клиента.
 * Запускать из DevTools Console браузера:
 * 
 * 1. Открыть DevTools (F12)
 * 2. Вставить этот код в Console
 * 3. Нажать Enter
 * 4. Обновить страницу (F5)
 */

(async function clearAllJimmixData() {
  console.log('🧹 Очистка данных Jimmix Messenger...');

  // 1. localStorage
  const keysToRemove = [];
  for (let i = 0; i < localStorage.length; i++) {
    const key = localStorage.key(i);
    if (key && (key.startsWith('cipher_') || key.startsWith('jimmix_'))) {
      keysToRemove.push(key);
    }
  }
  keysToRemove.forEach(k => localStorage.removeItem(k));
  console.log(`   ✅ localStorage: удалено ${keysToRemove.length} ключей`);

  // 2. IndexedDB databases
  const databases = await indexedDB.databases?.() || [];
  const dbNames = [
    'cipher-secure-storage',
    'cipher-dedup',
    'cipher-offline-queue',
    'cipher-key-rotation',
    'cipher-messages',
    'cipher-voice-messages',
  ];

  for (const dbName of dbNames) {
    try {
      await new Promise((resolve, reject) => {
        const req = indexedDB.deleteDatabase(dbName);
        req.onsuccess = resolve;
        req.onerror = () => reject(req.error);
        req.onblocked = () => {
          console.warn(`   ⚠️  DB "${dbName}" заблокирована — закройте другие вкладки`);
          resolve();
        };
      });
      console.log(`   ✅ IndexedDB: ${dbName} удалена`);
    } catch (err) {
      console.warn(`   ⚠️  IndexedDB: ${dbName} — ${err.message}`);
    }
  }

  // 3. Service Workers
  if ('serviceWorker' in navigator) {
    const registrations = await navigator.serviceWorker.getRegistrations();
    for (const reg of registrations) {
      await reg.unregister();
    }
    console.log(`   ✅ Service Workers: отключено ${registrations.length}`);
  }

  console.log('\n🎉 Готово! Обновите страницу (F5) для чистой работы.');
  console.log('💡 Если что-то не работает — откройте Application → Clear storage → Clear site data');
})();
