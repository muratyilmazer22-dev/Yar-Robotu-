// v364 — internet kesintisi ve bulut uykusu: kayıt cihazda kalır, bağlantı gelince kendiliğinden eşitlenir.
const test = require('node:test');
const assert = require('node:assert/strict');
const { session } = require('./app-harness');

// Hesap hafızasının bulut taklidi: `down` iken her istek 503 verir; iyimser kilit gerçek uçtaki gibidir.
function cloud() {
  const server = { down: true, memory: null, updatedAt: null, writes: 0 };
  const guard = () => { if (server.down) throw Object.assign(new Error('Supabase kişisel hafızası şu anda kullanılamıyor.'), { status: 503 }); };
  const user = { uid: 'u1', email: '', getIdToken: async () => 'token' };
  server.api = {
    ok: true, isEmailSignInLink: () => false, queueUnknownAncestors: async () => 0,
    onAuthStateChanged: (callback) => { server.signIn = () => callback(user); },
    loadMemory: async () => { guard(); return { memory: server.memory && JSON.parse(server.memory), updatedAt: server.updatedAt }; },
    saveMemory: async (_user, memory, expected) => {
      guard();
      if (expected !== server.updatedAt) throw Object.assign(new Error('çakışma'), { status: 409, payload: { memory: JSON.parse(server.memory), updatedAt: server.updatedAt } });
      server.memory = JSON.stringify(memory);
      server.updatedAt = new Date(1_800_000_000_000 + (server.writes += 1) * 1000).toISOString();
      return server.updatedAt;
    }
  };
  return server;
}

async function open(server, storage = new Map()) {
  const app = session(storage);
  await app.boot();
  app.sandbox.RaceRobotFirebaseReady = Promise.resolve(server.api);
  await app.evaluate('initializeFirebaseMemory()');
  await server.signIn();
  return app;
}
const settle = async (app) => { for (let turn = 0; turn < 200 && app.evaluate('cloudRetryRunning || accountConnecting'); turn += 1) await new Promise((resolve) => setTimeout(resolve, 5)); };
const note = (text) => `state.memoryNotes.push({ id: '${text}', title: '${text}', category: 'general', content: '${text}', createdAt: '2026-12-30T10:00:00.000Z', updatedAt: '2026-12-30T10:00:00.000Z' })`;
const stored = (server) => (server.memory ? JSON.parse(server.memory).memoryNotes.map((item) => item.id) : []);

test('bulut uykudayken açılan oturum, bulut uyanınca kendiliğinden eşitlenir', async () => {
  const server = cloud();
  const app = await open(server);
  app.evaluate(note('uykuda'));
  assert.equal(await app.evaluate('saveState()'), true, 'cihaz kaydı buluttan bağımsızdır');
  assert.deepEqual(stored(server), []);
  assert.equal(app.evaluate('cloudSyncPending()'), true);
  assert.match(app.byId('firebaseMemoryStatus').textContent, /kendiliğinden/);
  server.down = false;
  app.sandbox.navigator.onLine = true;
  await app.evaluate('resumeCloudSync()');
  await settle(app);
  assert.deepEqual(stored(server), ['uykuda']);
  assert.equal(app.evaluate('databaseSyncReady'), true);
  app.close();
});

test('kesintide yapılan kayıt sayfa yenilense de kaybolmaz ve sonra buluta yazılır', async () => {
  const server = cloud();
  server.down = false;
  const storage = new Map();
  const app = await open(server, storage);
  server.down = true;
  app.evaluate(note('kesinti'));
  await app.evaluate('saveState()');
  await app.evaluate('queueDatabaseMemorySync(true)');
  assert.equal(app.evaluate('lastDatabaseSyncSucceeded'), false);
  assert.equal(stored(server).includes('kesinti'), false);
  app.close();
  server.down = false;
  const reopened = await open(server, storage);
  assert.equal(stored(server).includes('kesinti'), true);
  reopened.close();
});

test('iki cihaz: kesinti sırasında öteki cihazın yazdığı kayıt ezilmez', async () => {
  const server = cloud();
  server.down = false;
  const phone = await open(server);
  const laptop = await open(server);
  phone.evaluate(note('telefon'));
  await phone.evaluate('saveState()');
  await phone.evaluate('queueDatabaseMemorySync(true)');
  laptop.evaluate(note('bilgisayar'));
  await laptop.evaluate('saveState()');
  await laptop.evaluate('queueDatabaseMemorySync(true)');
  assert.deepEqual(stored(server).sort(), ['bilgisayar', 'telefon']);
  phone.close();
  laptop.close();
});
