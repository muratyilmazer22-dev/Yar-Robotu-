(() => {
  const sdkVersion = "13.4.0";
  const sdkBase = `https://www.gstatic.com/firebasejs/${sdkVersion}`;

  window.RaceRobotFirebaseReady = (async () => {
    try {
      const configResponse = await fetch("/api/firebase-config", { cache: "no-store" });
      const config = await configResponse.json();
      if (!configResponse.ok) throw new Error(config.error || "Firebase yapılandırması alınamadı.");

      const [appSdk, authSdk, firestoreSdk] = await Promise.all([
        import(`${sdkBase}/firebase-app.js`),
        import(`${sdkBase}/firebase-auth.js`),
        import(`${sdkBase}/firebase-firestore.js`)
      ]);

      const app = appSdk.getApps().length ? appSdk.getApp() : appSdk.initializeApp(config);
      const auth = authSdk.getAuth(app);
      const db = firestoreSdk.getFirestore(app);
      const accountPath = (uid) => ["users", uid];

      async function loadMemory(user) {
        const [settingsSnapshot, chunksSnapshot] = await Promise.all([
          firestoreSdk.getDoc(firestoreSdk.doc(db, ...accountPath(user.uid), "memory", "state")),
          firestoreSdk.getDocs(firestoreSdk.collection(db, ...accountPath(user.uid), "memoryData"))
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

        if (!memory.legacyImported) {
          const legacyPath = accountPath(user.uid);
          const [userDocument, legacyDocuments, legacyCollections] = await Promise.all([
            firestoreSdk.getDoc(firestoreSdk.doc(db, ...legacyPath)),
            Promise.all([
              ["memory", "current"],
              ["memories", "current"],
              ["appMemory", "current"]
            ].map(([collectionName, documentId]) => firestoreSdk.getDoc(
              firestoreSdk.doc(db, ...legacyPath, collectionName, documentId)
            ))),
            Promise.all(["memory", "memories", "appMemory", "predictions", "outcomes", "coupons"].map((collectionName) =>
              firestoreSdk.getDocs(firestoreSdk.collection(db, ...legacyPath, collectionName))
            ))
          ]);
          const applyLegacyState = (source) => {
            const legacyState = source?.state && typeof source.state === "object" ? source.state : source;
            if (!legacyState || typeof legacyState !== "object") return;
            for (const key of ["predictions", "outcomes", "coupons", "bulletins", "memoryNotes"]) {
              if (Array.isArray(legacyState[key])) memory[key].push(...legacyState[key]);
            }
            for (const key of ["profiles", "modelWeights", "contextWeights", "contextReports", "trainingReport", "archiveRaceCount", "archiveLatestDate", "archiveSyncedAt", "localUpdatedAt"]) {
              if (legacyState[key] !== undefined && memory[key] === undefined) memory[key] = legacyState[key];
            }
          };

          if (userDocument.exists()) {
            applyLegacyState(userDocument.data());
            found = true;
          }
          for (const legacyDocument of legacyDocuments) {
            if (!legacyDocument.exists()) continue;
            applyLegacyState(legacyDocument.data());
            found = true;
          }
          for (let index = 0; index < legacyCollections.length; index += 1) {
            const collectionName = ["memory", "memories", "appMemory", "predictions", "outcomes", "coupons"][index];
            for (const legacyDocument of legacyCollections[index].docs) {
              const value = legacyDocument.data();
              if (["predictions", "outcomes", "coupons"].includes(collectionName)) {
                const records = Array.isArray(value.items) ? value.items : [value.item || { id: value.id || legacyDocument.id, ...value }];
                memory[collectionName].push(...records);
              } else {
                applyLegacyState(value);
              }
              found = true;
            }
          }
        }

        return found ? memory : null;
      }

      async function saveMemory(user, state) {
        const collectionReference = firestoreSdk.collection(db, ...accountPath(user.uid), "memoryData");
        const previousSnapshot = await firestoreSdk.getDocs(collectionReference);
        const previousDocuments = new Map(previousSnapshot.docs.map((document) => [document.id, document]));
        const personalOutcomes = (state.outcomes || []).filter((item) => !String(item.sourceKey || "").startsWith("tjk:"));
        const lists = {
          predictions: state.predictions || [],
          outcomes: personalOutcomes,
          coupons: state.coupons || [],
          bulletins: state.bulletins || [],
          memoryNotes: state.memoryNotes || []
        };
        const pending = new Map();

        for (const [kind, items] of Object.entries(lists)) {
          if (kind === "bulletins") {
            for (const [index, item] of items.entries()) {
              const id = String(item.id || index).replace(/[^A-Za-z0-9_-]/g, "-").slice(0, 120);
              pending.set(`bulletin-${id}`, { kind: "bulletin", item, schemaVersion: 1, updatedAt: firestoreSdk.serverTimestamp() });
            }
            continue;
          }
          const chunkSize = kind === "memoryNotes" ? 3 : 50;
          for (let offset = 0; offset < items.length; offset += chunkSize) {
            const index = String(Math.floor(offset / chunkSize)).padStart(4, "0");
            const documentId = `${kind}-${index}`;
            pending.set(documentId, {
              kind,
              items: items.slice(offset, offset + chunkSize),
              schemaVersion: 1,
              updatedAt: firestoreSdk.serverTimestamp()
            });
          }
        }

        const operations = [];
        for (const [documentId, data] of pending) {
          operations.push({ ref: firestoreSdk.doc(collectionReference, documentId), data });
        }
        for (const [documentId, document] of previousDocuments) {
          const data = document.data();
          if (["predictions", "outcomes", "coupons", "bulletin", "memoryNotes"].includes(data.kind) && !pending.has(documentId)) {
            operations.push({ ref: document.ref, delete: true });
          }
        }
        for (let offset = 0; offset < operations.length; offset += 400) {
          const batch = firestoreSdk.writeBatch(db);
          for (const operation of operations.slice(offset, offset + 400)) {
            if (operation.delete) batch.delete(operation.ref);
            else batch.set(operation.ref, operation.data);
          }
          await batch.commit();
        }

        const settings = {
          schemaVersion: 1,
          profiles: state.profiles || {},
          modelWeights: state.modelWeights || {},
          contextWeights: state.contextWeights || {},
          contextReports: state.contextReports || {},
          trainingReport: state.trainingReport || null,
          archiveRaceCount: Number(state.archiveRaceCount || 0),
          archiveLatestDate: String(state.archiveLatestDate || ""),
          archiveSyncedAt: String(state.archiveSyncedAt || ""),
          localUpdatedAt: String(state.localUpdatedAt || ""),
          updatedAt: firestoreSdk.serverTimestamp()
        };
        const settingsBatch = firestoreSdk.writeBatch(db);
        settingsBatch.set(firestoreSdk.doc(db, ...accountPath(user.uid), "memory", "state"), settings, { merge: true });
        await settingsBatch.commit();
      }

      async function loadUnknownAncestors(user) {
        if (!user?.uid) return [];
        const collectionReference = firestoreSdk.collection(db, ...accountPath(user.uid), "unknownAncestors");
        const snapshot = await firestoreSdk.getDocs(collectionReference);
        return snapshot.docs
          .map((document) => ({ id: document.id, ...document.data() }))
          .sort((left, right) => String(left.normalizedName || "").localeCompare(String(right.normalizedName || ""), "tr"));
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

        let added = 0;
        const entriesToWrite = [...uniqueEntries.values()];
        for (let offset = 0; offset < entriesToWrite.length; offset += 25) {
          const chunk = entriesToWrite.slice(offset, offset + 25);
          const references = chunk.map((entry) => firestoreSdk.doc(
            db,
            ...accountPath(user.uid),
            "unknownAncestors",
            encodeURIComponent(entry.normalizedName).replace(/%/g, "_")
          ));
          const snapshots = await Promise.all(references.map((reference) => firestoreSdk.getDoc(reference)));
          const batch = firestoreSdk.writeBatch(db);
          let batchSize = 0;
          for (let index = 0; index < chunk.length; index += 1) {
            if (snapshots[index].exists()) continue;
            batch.set(references[index], {
              schemaVersion: 1,
              normalizedName: chunk[index].normalizedName,
              displayName: chunk[index].displayName,
              roles: chunk[index].roles,
              createdAt: firestoreSdk.serverTimestamp()
            });
            batchSize += 1;
          }
          if (batchSize) {
            await batch.commit();
            added += batchSize;
          }
        }
        return added;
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
        signOut: () => authSdk.signOut(auth),
        loadMemory,
        saveMemory,
        loadUnknownAncestors,
        queueUnknownAncestors
      };
    } catch (error) {
      return { ok: false, error: error?.message || "Firebase bağlantısı kurulamadı." };
    }
  })();
})();
