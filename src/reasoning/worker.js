// Yarış Muhakeme Ortağı — tarayıcı Worker'ı. Yalnız snapshot'ın kopyasını alır; sayfaya erişemez.
/* global importScripts, self */
importScripts('validate.js', 'rules.js', 'text-tr.js', 'engine.js');
self.onmessage = (event) => { self.postMessage(self.RaceReasoningEngine.run(event.data)); };
