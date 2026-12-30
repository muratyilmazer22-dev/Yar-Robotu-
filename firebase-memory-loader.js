(() => {
  const sdkVersion = "13.4.0";
  const sdkBase = `https://www.gstatic.com/firebasejs/${sdkVersion}`;

  // Sayfa internetsiz açıldıysa script.js bağlantı gelince yeniden çağırır.
  const connect = async () => {
    try {
      const configResponse = await fetch("/api/firebase-config", { cache: "no-store" });
      const config = await configResponse.json();
      if (!configResponse.ok) throw new Error(config.error || "Hesap yapılandırması alınamadı.");
      if (config.configured === false) throw new Error(config.message);

      const [appSdk, authSdk] = await Promise.all([
        import(`${sdkBase}/firebase-app.js`),
        import(`${sdkBase}/firebase-auth.js`)
      ]);

      const app = appSdk.getApps().length ? appSdk.getApp() : appSdk.initializeApp(config);
      const auth = authSdk.getAuth(app);

      async function requestForUser(path, user, options = {}) {
        if (!user?.getIdToken) throw new Error("Hesap oturumu doğrulanamadı.");
        const controller = new AbortController();
        let timeoutId;
        const timeout = new Promise((_, reject) => {
          timeoutId = window.setTimeout(() => {
            controller.abort();
            reject(new Error("Hesap eşitlemesi zaman aşımına uğradı; cihazdaki kayıt kullanılmaya devam ediyor."));
          }, 12000);
        });
        const request = (async () => {
          const idToken = await user.getIdToken();
          if (controller.signal.aborted) throw new Error("Hesap eşitlemesi zaman aşımına uğradı.");
          const response = await fetch(path, {
            ...options,
            cache: "no-store",
            signal: controller.signal,
            headers: {
              ...(options.body ? { "Content-Type": "application/json" } : {}),
              Authorization: `Bearer ${idToken}`,
              ...options.headers
            }
          });
          const result = await response.json().catch(() => ({}));
          if (!response.ok) {
            const error = new Error(result.error || "Supabase isteği tamamlanamadı.");
            error.status = response.status;
            error.payload = result;
            throw error;
          }
          return result;
        })();
        try {
          return await Promise.race([request, timeout]);
        } finally {
          window.clearTimeout(timeoutId);
        }
      }

      async function loadLegacyFirebaseMemory(user) {
        if (!user?.uid) return null;
        const firestoreSdk = await import(`${sdkBase}/firebase-firestore.js`);
        const legacyDatabase = firestoreSdk.getFirestore(app);
        const accountPath = ["users", user.uid];
        const [settingsSnapshot, chunksSnapshot] = await Promise.all([
          firestoreSdk.getDoc(firestoreSdk.doc(legacyDatabase, ...accountPath, "memory", "state")),
          firestoreSdk.getDocs(firestoreSdk.collection(legacyDatabase, ...accountPath, "memoryData"))
        ]);
        const memory = { predictions: [], outcomes: [], coupons: [], bulletins: [], memoryNotes: [] };
        let found = settingsSnapshot.exists() || chunksSnapshot.size > 0;
        if (settingsSnapshot.exists()) Object.assign(memory, settingsSnapshot.data());
        for (const chunkDocument of chunksSnapshot.docs) {
          const chunk = chunkDocument.data();
          if (["predictions", "outcomes", "coupons", "memoryNotes"].includes(chunk.kind) && Array.isArray(chunk.items)) {
            memory[chunk.kind].push(...chunk.items);
            found = true;
          } else if (chunk.kind === "bulletin" && chunk.item && typeof chunk.item === "object") {
            memory.bulletins.push(chunk.item);
            found = true;
          }
        }
        return found ? memory : null;
      }

      async function loadMemory(user) {
        const result = await requestForUser("/api/user-memory", user);
        if (result.memory) return { memory: result.memory, updatedAt: result.updatedAt || null };
        try {
          // Existing Firebase memory is imported only when this account has no Supabase record.
          return { memory: await loadLegacyFirebaseMemory(user), updatedAt: result.updatedAt || null };
        } catch {
          return { memory: null, updatedAt: result.updatedAt || null };
        }
      }

      async function saveMemory(user, state, expectedUpdatedAt = null) {
        const result = await requestForUser("/api/user-memory", user, {
          method: "PUT",
          body: JSON.stringify({ memory: state, expectedUpdatedAt })
        });
        if (result.saved !== true || !result.updatedAt) throw new Error("Supabase hafızası kaydedilemedi.");
        return result.updatedAt;
      }

      async function loadUnknownAncestors(user) {
        const result = await requestForUser("/api/user-ancestors", user);
        return Array.isArray(result.entries) ? result.entries : [];
      }

      async function queueUnknownAncestors(user, entries) {
        if (!user?.uid || !Array.isArray(entries)) return 0;
        const uniqueEntries = new Map();
        for (const entry of entries.slice(0, 500)) {
          const normalizedName = window.RaceSireProfiles?.normalizeName(entry?.normalizedName || entry?.displayName);
          if (!normalizedName || normalizedName.length > 100 || uniqueEntries.has(normalizedName)) continue;
          const roles = Array.isArray(entry.roles) ? [...new Set(entry.roles.filter((role) => ["sire", "damSire"].includes(role)))] : [];
          uniqueEntries.set(normalizedName, {
            normalizedName,
            displayName: String(entry.displayName || normalizedName).trim().slice(0, 100),
            roles
          });
        }
        if (!uniqueEntries.size) return 0;
        const result = await requestForUser("/api/user-ancestors", user, {
          method: "POST",
          body: JSON.stringify({ entries: [...uniqueEntries.values()] })
        });
        return Number(result.added || 0);
      }

      return {
        ok: true,
        onAuthStateChanged: (callback) => authSdk.onAuthStateChanged(auth, callback),
        getIdToken: async () => {
          await auth.authStateReady();
          return auth.currentUser ? auth.currentUser.getIdToken() : null;
        },
        isEmailSignInLink: (url) => authSdk.isSignInWithEmailLink(auth, url),
        sendEmailSignInLink: (email, url) => authSdk.sendSignInLinkToEmail(auth, email, {
          url,
          handleCodeInApp: true
        }),
        completeEmailSignIn: (email, url) => authSdk.signInWithEmailLink(auth, email, url),
        signInWithPassword: (email, password) => authSdk.signInWithEmailAndPassword(auth, email, password),
        createUserWithPassword: (email, password) => authSdk.createUserWithEmailAndPassword(auth, email, password),
        signOut: () => authSdk.signOut(auth),
        loadMemory,
        saveMemory,
        loadUnknownAncestors,
        queueUnknownAncestors
      };
    } catch (error) {
      return { ok: false, error: error?.message || "Hesap bağlantısı kurulamadı." };
    }
  };
  window.RaceRobotFirebaseConnect = connect;
  window.RaceRobotFirebaseReady = connect();
})();
