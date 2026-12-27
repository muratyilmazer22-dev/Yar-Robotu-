/* v309 izole motoru — OTOMATİK ÜRETİLDİ (scripts/build-v309-browser.js). Elle düzenlemeyin. */
(function (root) {
  'use strict';
  const __modules = {};
  // ---- prng.ts ----
  __modules['prng'] = (function () {
// Sabit tohumlu FNV-1a + xorshift32 akışı.
// Math.random YASAK: aynı tohum her zaman aynı diziyi üretir, böylece MC simülasyonu deterministiktir.

const FNV_OFFSET = 0x811c9dc5;
const FNV_PRIME = 0x01000193;

/** FNV-1a 32-bit: metin → tohum. */
function fnv1a(text        )         {
  let hash = FNV_OFFSET;
  for (let index = 0; index < text.length; index += 1) {
    hash ^= text.charCodeAt(index) & 0xff;
    hash = Math.imul(hash, FNV_PRIME) >>> 0;
  }
  return hash >>> 0;
}

                      
               
                 
                  
 

function createRng(seedText        )      {
  const seed = fnv1a(String(seedText));
  // Sıfır durumu xorshift'i kilitler; sabit bir diziye düş.
  let state = seed || 0x9e3779b9;
  let spare                = null;
  const next = ()         => {
    state ^= (state << 13) >>> 0;
    state >>>= 0;
    state ^= state >>> 17;
    state ^= (state << 5) >>> 0;
    state >>>= 0;
    return state / 0x100000000;
  };
  const gauss = ()         => {
    if (spare !== null) {
      const value = spare;
      spare = null;
      return value;
    }
    const u1 = 1 - next();
    const u2 = next();
    const radius = Math.sqrt(-2 * Math.log(u1));
    const angle = 2 * Math.PI * u2;
    spare = radius * Math.sin(angle);
    return radius * Math.cos(angle);
  };
  return { seed, next, gauss };
}

/** Deterministik tohum: yarış kimliği + at listesi. Tarih/ad sabiti içermez. */
function raceSeed(race                                                            , names          )         {
  return [race?.date || '', race?.city || '', race?.raceNo ?? '', names.join('|')].join('#');
}
    return { fnv1a, createRng, raceSeed };
  })();
  // ---- config.ts ----
  __modules['config'] = (function () {
// v309.1 sendika yapılandırması: tek yerde, denetlenebilir sabitler.
// Buradaki hiçbir sayı at/hipodrom/tarih sabiti değildir; hepsi ölçek, eşik veya orandır.

                                                  
                                                  

const FULL_FLAGS             = {
  benterSoftmax: true,
  trackVariant: true,
  paceMeltdown: true,
  pedigreeJockey: true,
  ambush: true,
  budgetFill: true,
  archiveFixes: true
};

const BASELINE_FLAGS             = {
  benterSoftmax: true,
  trackVariant: false,
  paceMeltdown: false,
  pedigreeJockey: false,
  ambush: false,
  budgetFill: false,
  archiveFixes: false
};

const BASE             = {
  version: 'v309.1',
  flags: FULL_FLAGS,
  // Softmax sıcaklığı v308 olasılık ölçeğiyle aynı: sigma = 7 + (100-kapsam)*0.08.
  softmaxTau: 7,
  simulationDraws: 10000,
  // P_model = (1-blend)*softmax + blend*simulation. Simülasyon tempo fiziğini taşır.
  simulationBlend: 0.4,
  // Çapraz kupon sigortası
  chainConfidenceFloor: 0.85,
  surpriseAgfMax: 15,
  // Gösterim/teşhis bayrakları
  solidFavoriteShare: 0.28,
  smartMoneyAgfMax: 15,
  overlayThreshold: 1.35,
  overlayBonusCap: 2,
  ambushBonusCap: 1.5,
  speedTiltCap: 1,
  overlaySaturation: 2.5,
  // Yan sinyallerin (overlay + tempo + pusu) toplam tavanı: anayasadaki ±4 kuralı.
  sideSignalCap: 4,
  maidenMaxStarts: 2,
  // Maiden profilinde kan hattı + jokey payı; spec bandı %55-%65.
  maidenLineShare: 0.6,
  goldenDebutMultiplier: 1.35,
  meltdownFrontRunners: 3,
  // Kısa/uzun mesafe hız farkı eşiği (saniye/km). Fiziksel büyüklük; nicelik dilimi değil.
  speedTypeFrontDelta: 0.75,
  meltdownFrontPenalty: 6,
  meltdownCloserBonus: 5,
  eliteJockeyMinStarts: 20,
  eliteJockeyWinRate: 0.15,
  rookieJockeyMinStarts: 10,
  rookieJockeyMaxWinRate: 0.06,
  rookiePenalty: 3,
  provenDamLineWinRate: 0.2,
  ambushTop: 5,
  ambushMinAgfRank: 4,
  budgetFillTarget: 0.92,
  budgetFillCeiling: 1,
  ratePriorWin: 0.09,
  ratePriorWeight: 15,
  ratePriorPlace: 0.3
};

function configFor(mode                            )             {
  const flags = mode === 'v309.1' ? FULL_FLAGS : BASELINE_FLAGS;
  return {
    ...BASE,
    version: mode,
    flags: { ...flags }
  };
}
    return { BASE, FULL_FLAGS, BASELINE_FLAGS, configFor };
  })();
  // ---- context.ts ----
  __modules['context'] = (function () {
// Arşiv bağlam indeksi: yalnızca yarıştan ÖNCE biten startları okur (date < cutoff).
// v308'in `raceContext.createIndex` çıktısı güvenilir kaynak süzgecini zaten uygular; burada
// onun start nesneleri kan hattı / jokey / pist varyantı için yeniden indekslenir. Kopya ayrıştırma yok.

                                              
                                                    
                                                  

const raceContext = root.RaceContextPerformance;
const normalize = raceContext.normalize                              ;

                  
                  
                   
 

                      
                  
                 
                   
                    
                      
 

                            
                                          
          
                                    
                                     
                                  
                                 
                                     
    
         
                               
                              
                   
    
                                                           
                                                                                           
         
                                                            
                
                   
                       
                        
                     
                                                     
            
                                     
                
                   
                        
                                                             
                                                         
                     
 

const SURFACE_ALIASES                          = [
  [/tapeta/, 'tapeta'],
  [/sentetik|synthetic|polytrack|kum\s*sentetik/, 'sentetik'],
  [/cim|turf|grass/, 'cim'],
  [/kum|dirt|sand/, 'kum']
];

const CONDITION_ALIASES                          = [
  [/agir|heavy/, 'agir'],
  [/islak|wet|sulu|slop|yagmur|yagisli|saganak/, 'islak'],
  [/nemli|damp/, 'nemli'],
  [/kuru|dry|hizli|fast/, 'kuru'],
  [/normal|good/, 'normal']
];

function canonical(list                         , value         , fallback        )         {
  const folded = normalize(value);
  if (!folded) return fallback;
  for (const [pattern, key] of list) {
    if (pattern.test(folded)) return key;
  }
  return fallback;
}

function surfaceKey(value         )         {
  return canonical(SURFACE_ALIASES, value, 'bilinmiyor');
}

function conditionKey(value         )         {
  return canonical(CONDITION_ALIASES, value, 'bilinmiyor');
}

function distanceBand(distance               )         {
  if (!Number.isFinite(distance          ) || (distance          ) <= 0) return 'yok';
  return String(Math.round((distance          ) / 200) * 200);
}

function median(values          )                {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
}

/** İlk `cutoff`'tan küçük tarihlerin indeksini döndürür (dates artan sıralı). */
function prefixLength(dates          , cutoff        )         {
  if (!cutoff) return dates.length;
  let low = 0;
  let high = dates.length;
  while (low < high) {
    const middle = (low + high) >> 1;
    if (dates[middle] < cutoff) low = middle + 1;
    else high = middle;
  }
  return low;
}

function pushSeries(map                     , key        , date        , value        )       {
  if (!key) return;
  const entry = map.get(key);
  if (entry) {
    entry.dates.push(date);
    entry.values.push(value);
  } else {
    map.set(key, { dates: [date], values: [value] });
  }
}

function pushStat(map                         , key        , date        , place        )       {
  if (!key) return;
  const entry = map.get(key);
  if (entry) {
    entry.dates.push(date);
    entry.wins.push(place === 1 ? 1 : 0);
    entry.places.push(place <= 3 ? 1 : 0);
  } else {
    map.set(key, { dates: [date], wins: [place === 1 ? 1 : 0], places: [place <= 3 ? 1 : 0] });
  }
}

function finalizeStats(map                         )       {
  for (const series of map.values()) {
    const order = series.dates.map((date, index) => index).sort((a, b) => series.dates[a].localeCompare(series.dates[b]));
    const dates = order.map((index) => series.dates[index]);
    const wins = order.map((index) => series.wins[index]);
    const places = order.map((index) => series.places[index]);
    const cumWins           = [];
    const cumPlaces           = [];
    let winTotal = 0;
    let placeTotal = 0;
    for (let index = 0; index < dates.length; index += 1) {
      winTotal += wins[index];
      placeTotal += places[index];
      cumWins.push(winTotal);
      cumPlaces.push(placeTotal);
    }
    series.dates = dates;
    series.wins = wins;
    series.places = places;
    series.cumWins = cumWins;
    series.cumPlaces = cumPlaces;
  }
}

function finalizeSeries(map                     )       {
  for (const series of map.values()) {
    const order = series.dates.map((date, index) => index).sort((a, b) => series.dates[a].localeCompare(series.dates[b]));
    series.dates = order.map((index) => series.dates[index]);
    series.values = order.map((index) => series.values[index]);
  }
}

function startFromContext(start     , fallbackDate        )                     {
  const date = String(start?.date || fallbackDate || '').slice(0, 10);
  const place = Number(start?.place);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !Number.isFinite(place) || place < 1) return null;
  const distance = Number(start?.distance);
  return {
    date,
    place,
    pace: Number.isFinite(Number(start?.timePace)) && Number(start.timePace) > 0 ? Number(start.timePace) : null,
    surface: surfaceKey(start?.surface),
    trackCondition: conditionKey(start?.trackCondition),
    distance: Number.isFinite(distance) && distance > 0 ? distance : null,
    jockey: normalize(start?.jockey),
    trainer: normalize(start?.trainer),
    sire: normalize(start?.sire),
    dam: normalize(start?.dam),
    damSire: normalize(start?.damSire),
    fieldSize: Array.isArray(start?.field) ? start.field.length : 0
  };
}

/** Arşiv satırlarından tek geçişte indeks kurar. Ağ yok, rastgelelik yok. */
function buildIndex(rows           )            {
  const contextIndex = raceContext.createIndex(rows         );
  const horseStarts = new Map                       ();
  const stats = {
    jockey: new Map                    (),
    trainer: new Map                    (),
    sire: new Map                    (),
    dam: new Map                    (),
    damSire: new Map                    ()
  };
  const combo = new Map                ();
  const band = new Map                ();
  const global         = { dates: [], values: [] };
  const rateCache = new Map                         ();
  const medianCache = new Map                       ();

  for (const [name, starts] of contextIndex                      ) {
    if (!Array.isArray(starts) || !starts.length) continue;
    const records                = [];
    for (const start of starts) {
      const record = startFromContext(start, '');
      if (!record) continue;
      records.push(record);
      pushStat(stats.jockey, record.jockey, record.date, record.place);
      pushStat(stats.trainer, record.trainer, record.date, record.place);
      pushStat(stats.sire, record.sire, record.date, record.place);
      pushStat(stats.dam, record.dam, record.date, record.place);
      pushStat(stats.damSire, record.damSire, record.date, record.place);
      if (record.pace !== null) {
        const bandKey = distanceBand(record.distance);
        pushSeries(combo, `${bandKey}|${record.surface}|${record.trackCondition}`, record.date, record.pace);
        pushSeries(band, bandKey, record.date, record.pace);
        global.dates.push(record.date);
        global.values.push(record.pace);
      }
    }
    if (records.length) horseStarts.set(name, records.sort((a, b) => b.date.localeCompare(a.date)));
  }

  for (const map of Object.values(stats)) finalizeStats(map);
  finalizeSeries(combo);
  finalizeSeries(band);
  {
    const order = global.dates.map((_date, index) => index).sort((a, b) => global.dates[a].localeCompare(global.dates[b]));
    global.dates = order.map((index) => global.dates[index]);
    global.values = order.map((index) => global.values[index]);
  }

  const medianFor = (series                    , cutoff        , key        )                => {
    if (!series || !series.values.length) return null;
    const cacheKey = `${key}#${cutoff}`;
    if (medianCache.has(cacheKey)) return medianCache.get(cacheKey) ?? null;
    const limit = prefixLength(series.dates, cutoff);
    const value = limit ? median(series.values.slice(0, limit)) : null;
    medianCache.set(cacheKey, value);
    return value;
  };

  return {
    horseStarts,
    stats,
    pace: { combo, band, global },
    cutoffDate: '',
    priorStarts(name        , cutoff        )                {
      const key = normalize(name);
      const list = horseStarts.get(key);
      if (!list) return [];
      return cutoff ? list.filter((start) => start.date < cutoff) : [...list];
    },
    rateOf(kind, key, cutoff, config, excludeName)                  {
      // Çırak eki ("AP") adın parçası değildir; arşivde yazmaz.
      const lookup = kind === 'jockey' ? raceContext.jockeyKey(key) : normalize(key);
      const series = stats[kind]?.get(lookup);
      if (!series || !series.dates.length) return null;
      const cacheKey = `${kind}|${lookup}#${cutoff}#${excludeName ? normalize(excludeName) : ''}`;
      if (rateCache.has(cacheKey)) return rateCache.get(cacheKey) ?? null;
      const limit = prefixLength(series.dates, cutoff);
      let value                  = null;
      if (limit > 0) {
        let starts = limit;
        let wins = series.cumWins[limit - 1];
        let places = series.cumPlaces[limit - 1];
        if (excludeName) {
          const self = horseStarts.get(normalize(excludeName)) || [];
          const priorSelf = self.filter((start) => start.date < cutoff);
          starts -= priorSelf.length;
          wins -= priorSelf.filter((start) => start.place === 1).length;
          places -= priorSelf.filter((start) => start.place <= 3).length;
        }
        if (starts > 0) {
          const k = config.ratePriorWeight;
          value = {
            starts,
            wins,
            places,
            winRate: (wins + config.ratePriorWin * k) / (starts + k),
            placeRate: (places + config.ratePriorPlace * k) / (starts + k)
          };
        }
      }
      rateCache.set(cacheKey, value);
      return value;
    },
    rawRateOf(kind, key, cutoff, excludeName) {
      const series = stats[kind]?.get(normalize(key));
      if (!series || !series.dates.length) return null;
      const limit = prefixLength(series.dates, cutoff);
      if (!limit) return null;
      let starts = limit;
      let wins = series.cumWins[limit - 1];
      let places = series.cumPlaces[limit - 1];
      if (excludeName) {
        const self = (horseStarts.get(normalize(excludeName)) || []).filter((start) => start.date < cutoff);
        starts -= self.length;
        wins -= self.filter((start) => start.place === 1).length;
        places -= self.filter((start) => start.place <= 3).length;
      }
      return starts > 0 ? { starts, wins, places } : null;
    },
    medianPace(key        , cutoff        )                {
      const [bandPart, surfacePart, conditionPart] = String(key).split('|');
      const direct = medianFor(combo.get(key), cutoff, `c|${key}`);
      if (direct !== null) return direct;
      if (surfacePart === undefined) {
        const bandValue = medianFor(band.get(bandPart), cutoff, `b|${bandPart}`);
        return bandValue ?? medianFor(global, cutoff, 'g|');
      }
      const bandValue = medianFor(band.get(bandPart), cutoff, `b|${bandPart}`);
      return bandValue ?? medianFor(global, cutoff, 'g|');
    }
  };
}
    return { surfaceKey, conditionKey, buildIndex, distanceBand, median };
  })();
  // ---- workoutSpeedRobot.ts ----
  __modules['workoutSpeedRobot'] = (function () {
// 2) PİST VARYANTI HIZ NORMALİZASYONU
// Farklı pist (Kum/Çim/Sentetik/Tapeta) ve pist durumu (Normal/Islak/Ağır…) derecelerini
// "mesafe bandı + pist + durum" par süresine göre arındırıp tek evrensel hız figürüne çevirir.
// Par süreleri yalnızca yarıştan ÖNCEKİ startlardan (date < cutoff) hesaplanır.
// Zaman verisi yoksa uydurma yapılmaz: hasData=false döner.

                                                    
                                                    
                                                  
                                                  

const MAX_TIMED_STARTS = 8;
const RECENCY_WEIGHTS = [0.5, 0.3, 0.2];
const SHORT_TRIP_LIMIT = 1400;

function horseKey(horse                     )         {
  const number = Number(horse?.number ?? horse?.horseNumber ?? horse?.no);
  if (Number.isSafeInteger(number) && number > 0) return `n:${number}`;
  return `s:${String(horse?.name || '')}`;
}

function parFor(index           , start             , cutoff        )                {
  const band = Number.isFinite(start.distance          ) ? String(Math.round((start.distance          ) / 200) * 200) : 'yok';
  const value = index.medianPace(`${band}|${start.surface}|${start.trackCondition}`, cutoff);
  if (value !== null) return value;
  const bandOnly = index.medianPace(band, cutoff);
  return bandOnly;
}

/** At başına evrensel hız figürü. Dönüş: horseKey → SpeedFigure. */
function computeSpeedFigures(
  horses                            ,
  race                  ,
  index           ,
  config            
)                           {
  const cutoff = String(race?.date || '').slice(0, 10);
  const raw = new Map                                                                                     ();

  for (const horse of horses) {
    const key = horseKey(horse);
    const starts = index.priorStarts(horse?.name, cutoff)
      .filter((start) => start.pace !== null && Number.isFinite(start.distance          ))
      .slice(0, MAX_TIMED_STARTS);
    if (!starts.length) {
      raw.set(key, { adjusted: null, short: [], long: []            , timed: 0 });
      continue;
    }
    const adjustedValues           = [];
    const short           = [];
    const long           = [];
    for (const start of starts) {
      const par = parFor(index, start, cutoff);
      const adjusted = (start.pace          ) - (par ?? (start.pace          ));
      adjustedValues.push(adjusted);
      if ((start.distance          ) <= SHORT_TRIP_LIMIT) short.push(adjusted);
      else long.push(adjusted);
    }
    // En iyi 3 derece; yakınlık ağırlıklı (0.5/0.3/0.2).
    const best = [...adjustedValues].sort((a, b) => a - b).slice(0, RECENCY_WEIGHTS.length);
    const weightTotal = best.reduce((sum, _value, index2) => sum + RECENCY_WEIGHTS[index2], 0);
    const weighted = best.reduce((sum, value, index2) => sum + value * RECENCY_WEIGHTS[index2], 0) / weightTotal;
    raw.set(key, {
      adjusted: weighted,
      short,
      long,
      timed: adjustedValues.length
    });
  }

  // Saha içi normalize: düşük saniye/km = hızlı.
  const available = [...raw.values()].map((entry) => entry.adjusted).filter((value)                  => value !== null && Number.isFinite(value));
  const mean = available.length ? available.reduce((sum, value) => sum + value, 0) / available.length : null;
  const variance = mean === null ? 0 : available.reduce((sum, value) => sum + (value - mean) ** 2, 0) / Math.max(1, available.length);
  const spread = Math.max(0.5, Math.sqrt(variance));

  const figures = new Map                     ();
  for (const horse of horses) {
    const key = horseKey(horse);
    const entry = raw.get(key) ?? { adjusted: null, short: [], long: [], timed: 0 };
    const hasData = entry.adjusted !== null && mean !== null;
    const figure = hasData
      ? Math.max(0, Math.min(100, Math.round((50 + ((mean          ) - (entry.adjusted          )) / spread * 15) * 10) / 10))
      : null;
    const shortMean = entry.short.length ? entry.short.reduce((sum, value) => sum + value, 0) / entry.short.length : null;
    const longMean = entry.long.length ? entry.long.reduce((sum, value) => sum + value, 0) / entry.long.length : null;
    figures.set(key, {
      hasData,
      figure,
      bestAdjusted: entry.adjusted === null ? null : Math.round(entry.adjusted * 1000) / 1000,
      timedStarts: entry.timed,
      speedTypeDelta: shortMean !== null && longMean !== null ? Math.round((longMean - shortMean) * 1000) / 1000 : null
    });
  }
  return figures;
}
    return { horseKey, computeSpeedFigures, MAX_TIMED_STARTS, RECENCY_WEIGHTS };
  })();
  // ---- paceTrackPostRobot.ts ----
  __modules['paceTrackPostRobot'] = (function () {
// 3) TEMPO FİZİĞİ VE KAÇAK ÇARPIŞMASI
// TJK bülteni koşu stili yayınlamaz (arşivde runningStyle 0/14.680). Bu yüzden stil, veriden
// TÜRETİLEN bir vekille ölçülür: kısa mesafe hızı ile uzun mesafe hızı arasındaki fark
// (speedTypeDelta). Pozitif = kısa mesafede görece hızlı → kaçak/sürat tipi; negatif = kapanışçı.
// Vekil veri yoksa sınıflandırma yapılmaz (hasStyleData=false) ve meltdown tetiklenmez.

                                                    
                                                    
                                                  

                            
                                     
                           
                      
                             
                          
                                                                               
                     
                          
                            
                       
 

function quantile(values          , q        )                {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const position = (sorted.length - 1) * q;
  const lower = Math.floor(position);
  const upper = Math.ceil(position);
  if (lower === upper) return sorted[lower];
  return sorted[lower] + (sorted[upper] - sorted[lower]) * (position - lower);
}

function buildPaceField(figures                          , config            )            {
  const deltas = [...figures.entries()]
    .filter(([, figure]) => figure.speedTypeDelta !== null && Number.isFinite(figure.speedTypeDelta          ))
    .map(([key, figure]) => ({ key, delta: figure.speedTypeDelta           }));
  const threshold = config.speedTypeFrontDelta;
  const profiles = new Map                     ();
  const frontRunnerKeys           = [];
  const closerKeys           = [];

  for (const [key, figure] of figures.entries()) {
    const delta = figure.speedTypeDelta;
    const hasStyleData = delta !== null && Number.isFinite(delta          );
    // Kaçak vekili: kısa mesafede uzun mesafeye göre belirgin hızlı (mutlak eşik, saniye/km).
    const frontRunner = hasStyleData && (delta          ) >= threshold;
    const closer = hasStyleData && (delta          ) <= -threshold;
    if (frontRunner) frontRunnerKeys.push(key);
    if (closer) closerKeys.push(key);
    profiles.set(key, {
      hasStyleData,
      speedTypeDelta: delta,
      frontRunner,
      closer
    });
  }

  return {
    profiles,
    frontRunnerCount: frontRunnerKeys.length,
    closerCount: closerKeys.length,
    earlyPaceMeltdown: frontRunnerKeys.length >= config.meltdownFrontRunners,
    styleDataHorses: deltas.length,
    // v346 — Stil vekildir: "Tahmini Stil" etiketi ölçüm değil tahmin olduğunu yazar.
    styleLabel: 'Tahmini Stil',
    estimatedStyle: true,
    frontRunnerKeys,
    closerKeys
  };
}
    return { buildPaceField, quantile };
  })();
  // ---- pedigreeClassRobot.ts ----
  __modules['pedigreeClassRobot'] = (function () {
// 4a) 5 KATMANLI KAN HATTI
// Katmanlar: (1) baba hattı, (2) anne hattı, (3) kısrak babası, (4) kardeş DNA kanıtı,
// (5) DI/CD pist-mesafe uyumu. Hepsi yarıştan ÖNCEKİ startlardan; atın kendi geçmişi
// katman toplamından çıkarılır. Veri yoksa katman null kalır, uydurma puan yazılmaz.

                                                        
                                                          
                                                  
                                                  
                                              

const LAYER_WEIGHTS                         = { sire: 0.25, dam: 0.25, damSire: 0.2, dosage: 0.3 };

/** Oran → 0-100 puan. Nötr taban: kazanma %9, ilk-3 %30. */
function rateToScore(rate                 )                {
  if (!rate) return null;
  const raw = 50 + (rate.placeRate - 0.3) * 80 + (rate.winRate - 0.09) * 120;
  return Math.max(0, Math.min(100, Math.round(raw * 10) / 10));
}

function dosageLayer(horse                     )                {
  const candidates = [
    horse?.dosageDistanceFit,
    horse?.pedigreeAnalysis?.dosageDistanceFit,
    horse?.pedigreeAnalysis?.pedigreeScore
  ];
  for (const value of candidates) {
    if (value !== null && value !== undefined && value !== '' && Number.isFinite(Number(value))) {
      return Math.max(0, Math.min(100, Number(value)));
    }
  }
  return null;
}

function computePedigree(
  horse                     ,
  race                  ,
  index           ,
  config            
)                 {
  const cutoff = String(race?.date || '').slice(0, 10);
  const self = horse?.name;
  const layers                  = [];

  const sire = index.rateOf('sire', horse?.sire, cutoff, config, self);
  const dam = index.rateOf('dam', horse?.dam, cutoff, config, self);
  const damSire = index.rateOf('damSire', horse?.damSire, cutoff, config, self);
  const dosage = dosageLayer(horse);

  layers.push({ key: 'sire', score: rateToScore(sire), starts: sire?.starts ?? 0 });
  layers.push({ key: 'dam', score: rateToScore(dam), starts: dam?.starts ?? 0 });
  layers.push({ key: 'damSire', score: rateToScore(damSire), starts: damSire?.starts ?? 0 });
  layers.push({ key: 'dosage', score: dosage, starts: dosage === null ? 0 : 1 });

  // Kardeş DNA kanıtı: aynı kısrağın diğer yavruları (atın kendisi hariç).
  const siblingRaw = index.rawRateOf('dam', horse?.dam, cutoff, self);
  const siblingStarts = siblingRaw?.starts ?? 0;
  const siblingWins = siblingRaw?.wins ?? 0;
  const siblingPlaces = siblingRaw?.places ?? 0;
  const siblingWinRate = siblingStarts ? siblingWins / siblingStarts : 0;
  const provenBySiblings = siblingStarts >= 1
    && ((siblingWins >= 1 && siblingWinRate >= config.provenDamLineWinRate) || siblingPlaces >= 2);
  const provenDamLine = provenBySiblings || horse?.damLineProven === true;

  const parts = layers.filter((layer) => layer.score !== null);
  if (!parts.length) {
    return { hasData: false, score: null, layers, provenDamLine, siblingStarts, siblingWins };
  }
  const weightTotal = parts.reduce((sum, layer) => sum + LAYER_WEIGHTS[layer.key], 0);
  const score = parts.reduce((sum, layer) => sum + (layer.score          ) * LAYER_WEIGHTS[layer.key], 0) / weightTotal;
  return {
    hasData: true,
    score: Math.round(score * 10) / 10,
    layers,
    provenDamLine,
    siblingStarts,
    siblingWins
  };
}
    return { rateToScore, computePedigree, LAYER_WEIGHTS };
  })();
  // ---- jockeyTrainerRobot.ts ----
  __modules['jockeyTrainerRobot'] = (function () {
// 4b) JOKEY / ANTRENÖR NİYETİ
// "Elit jokey" bir isim listesi DEĞİLDİR: arşivdeki küçük örneklem düzeltmeli kazanma oranı
// eşiğiyle veriden türetilir (anti-hardcoding). İlk koşu (0 start) + elit jokey = ahır hazırlık
// niyeti; iyi orjinli taya acemi jokey = eğitim koşusu (puan kırpılır).

                                                      
                                                  
                                                  

function composite(jockeyScore               , trainerScore               )                {
  if (jockeyScore === null && trainerScore === null) return null;
  if (jockeyScore === null) return trainerScore;
  if (trainerScore === null) return jockeyScore;
  return Math.round((jockeyScore * 0.7 + trainerScore * 0.3) * 10) / 10;
}

function rateToScore(rate                                               )                {
  if (!rate) return null;
  const raw = 50 + (rate.placeRate - 0.3) * 80 + (rate.winRate - 0.09) * 120;
  return Math.max(0, Math.min(100, Math.round(raw * 10) / 10));
}

function computeJockeyTrainer(
  horse                     ,
  race                  ,
  index           ,
  config            ,
  starts        ,
  lineScore               
)               {
  const cutoff = String(race?.date || '').slice(0, 10);
  const jockeyRate = index.rateOf('jockey', horse?.jockey, cutoff, config);
  const trainerRate = index.rateOf('trainer', horse?.trainer, cutoff, config);
  const score = composite(rateToScore(jockeyRate), rateToScore(trainerRate));

  const jockeyStarts = jockeyRate?.starts ?? 0;
  const jockeyWinRate = jockeyRate ? Math.round(jockeyRate.winRate * 10000) / 10000 : null;
  const elite = Boolean(jockeyRate && jockeyStarts >= config.eliteJockeyMinStarts && (jockeyRate.winRate >= config.eliteJockeyWinRate));
  const rookie = Boolean(jockeyRate && jockeyStarts >= config.rookieJockeyMinStarts && jockeyRate.winRate <= config.rookieJockeyMaxWinRate);
  const debutJockeyIntent = starts === 0 && elite;
  const trainingRun = Boolean(
    starts <= config.maidenMaxStarts
    && rookie
    && lineScore !== null
    && lineScore >= 55
  );

  return {
    hasData: score !== null,
    score,
    jockeyWinRate,
    jockeyStarts,
    trainerWinRate: trainerRate ? Math.round(trainerRate.winRate * 10000) / 10000 : null,
    trainerStarts: trainerRate?.starts ?? 0,
    elite,
    rookie,
    debutJockeyIntent,
    trainingRun
  };
}
    return { computeJockeyTrainer, rateToScore };
  })();
  // ---- ambushValueRobot.ts ----
  __modules['ambushValueRobot'] = (function () {
// 5a) ARŞİV PUSU ROBOTU
// Arşivde bülten "Son 6" sütunu boş ya da farklı biçimde gelir (ör. "9-99062", "0", "000000",
// "Ç6K6K1"). Robot form bilgisini üç kaynaktan sırayla okur: (1) bülten form dizesi,
// (2) arşivden TÜRETİLMİŞ form puanı (formScore), (3) geçmiş startların bitiriş sıraları.
// Hiçbiri yoksa uydurma yapılmaz: hasData=false.

                                                      
                                                    
                                                  

                              
                 
                  
                      
                         
 

/** Bülten form dizesi → bitiriş sıraları. 0 "koşmadı" demektir, 10. sıra sayılmaz. */
function parseFormPlaces(value         )           {
  if (value === null || value === undefined || value === '') return [];
  return String(value)
    .replace(/[^0-9]/g, '')
    .slice(0, 6)
    .split('')
    .map(Number)
    .filter((place) => place >= 1 && place <= 9);
}

function placesToQuality(places          )                {
  if (!places.length) return null;
  const average = places.reduce((sum, place) => sum + (10 - place), 0) / places.length;
  return Math.max(0, Math.min(100, Math.round(average * 10 * 10) / 10));
}

function weightedMean(parts                                )                {
  const available = parts.filter((entry)                            => entry[0] !== null && Number.isFinite(entry[0]));
  if (!available.length) return null;
  const total = available.reduce((sum, [, weight]) => sum + weight, 0);
  return Math.round((available.reduce((sum, [value, weight]) => sum + value * weight, 0) / total) * 10) / 10;
}

function computeAmbush(
  input             ,
  speed                    ,
  pedigreeScore               ,
  config            
)               {
  const bulletinPlaces = parseFormPlaces(input.form ?? input.last6);
  let formQuality                = null;
  let source                         = 'none';

  if (bulletinPlaces.length) {
    formQuality = placesToQuality(bulletinPlaces);
    source = 'bulletin-form';
  } else if (!config.flags.archiveFixes) {
    // Arşiv uyum onarımı KAPALI: yalnızca bülten form dizesi okunur (v308 davranışı).
    formQuality = null;
    source = 'none';
  } else if (input.formScore !== null && input.formScore !== undefined && input.formScore !== '' && Number.isFinite(Number(input.formScore))) {
    // v308 arşiv yolu form puanını geçmiş startlardan türetir; bu veri bültende görünmez.
    formQuality = Math.max(0, Math.min(100, Number(input.formScore)));
    source = 'derived-form';
  } else if (Array.isArray(input.priorPlaces) && input.priorPlaces.length) {
    formQuality = placesToQuality(input.priorPlaces.filter((place) => place >= 1 && place <= 9));
    source = formQuality === null ? 'none' : 'history';
  }

  const speedFigure = speed && speed.hasData ? speed.figure : null;
  const score = weightedMean([
    [formQuality, 0.45],
    [speedFigure, 0.3],
    [pedigreeScore, 0.25]
  ]);
  if (score === null) {
    return { hasData: false, score: null, source: 'none', formQuality, valueRank: null };
  }
  return { hasData: true, score, source, formQuality, valueRank: null };
}

/** Pusu adaylarını sıralar ve `valueRank` yazar (yalnızca verisi olan atlar). */
function rankAmbush(entries                                              , config            )           {
  const ranked = entries
    .filter((entry) => entry.result.hasData && entry.result.score !== null)
    .sort((a, b) => (b.result.score          ) - (a.result.score          ) || a.key.localeCompare(b.key));
  ranked.forEach((entry, index) => { entry.result.valueRank = index + 1; });
  for (const entry of entries) {
    if (!ranked.includes(entry)) entry.result.valueRank = null;
  }
  return ranked.slice(0, config.ambushTop).map((entry) => entry.key);
}

/** Pusu değer bonusu: yalnızca piyasada geri planda (AGF sırası kötü) ama verisi güçlü atlara. */
function ambushBonus(result              , agfRank               , config            )         {
  if (!result.hasData || result.score === null) return 0;
  if (agfRank !== null && agfRank < config.ambushMinAgfRank) return 0;
  if (result.score < 55) return 0;
  return Math.min(config.ambushBonusCap, ((result.score - 55) / 45) * config.ambushBonusCap);
}
    return { parseFormPlaces, placesToQuality, computeAmbush, rankAmbush, ambushBonus };
  })();
  // ---- budgetMathRobot.ts ----
  __modules['budgetMathRobot'] = (function () {
// 5b) BÜTÇE KAPASİTE DÜZELTMESİ
// v308 dağıtıcısı bütçenin altında kalabiliyor (300 TL'de ortalama ~208 / 240 kolon = %86,6).
// Bu robot v308 planını TABAN alır ve YALNIZCA genişletir:
//   • hiçbir ayaktan at düşmez → monoton çekirdek (KURAL A) bozulmaz,
//   • kilitli banko ayağı (tek at) büyütülmez → LOCKED_NO_BANKO korunur,
//   • toplam kolon bütçeyi aşmaz.
// Seçim tam DP ile yapılır: kolon çarpımı ≤ bütçe kısıtı altında seçilen atların toplam
// model olasılığı (EV vekili) en büyüklenir; %90 doluluk hedefi karşılanabiliyorsa zorunludur.
// Tek adımlı açgözlü genişletme 216 → 288 sıçraması yüzünden 240'a oturamıyordu; DP oturur.

                                                  

                             
                   
                  
                
                      
                       
                                                                                
                      
                         
 

function product(counts          )         {
  return counts.reduce((value, count) => value * count, 1);
}

/**
 * @param counts v308 planının sayaçları (taban; asla küçültülmez)
 * @param valueOf (legIndex, nextCount) → eklenecek atın model olasılığı (EV vekili)
 */
function fillBudget(
  picks                            ,
  counts          ,
  budget        ,
  unit        ,
  valueOf                                                 ,
  config            
)             {
  const baseCounts = counts.map((count) => Math.max(1, Math.floor(Number(count) || 1)));
  const baseColumns = product(baseCounts);
  const maxColumns = Math.floor(Number(budget) / Number(unit) + 1e-9);
  const expansions                           = [];
  const result = (finalCounts          )             => {
    const columns = product(finalCounts);
    const total = Math.round(columns * unit * 100) / 100;
    return {
      counts: finalCounts,
      columns,
      total,
      filledRatio: Number(budget) > 0 ? Math.round((total / Number(budget)) * 10000) / 10000 : 0,
      unusedBudget: Math.max(0, Math.round((Number(budget) - total) * 100) / 100),
      expansions,
      overBudget: total > Number(budget) + 1e-9,
      reachedTarget: Number(budget) > 0 && total >= Number(budget) * config.budgetFillTarget - 1e-9
    };
  };

  if (!Number.isFinite(maxColumns) || maxColumns < baseColumns) return result(baseCounts);

  const upper           = [];
  const cumulative             = [];
  for (let leg = 0; leg < baseCounts.length; leg += 1) {
    const pick = picks[leg] || {};
    const ranked = Array.isArray(pick.ranked) ? pick.ranked : [];
    const locked = baseCounts[leg] === 1 && (pick.bankoCandidate === true || pick.bankoLocked === true);
    const limit = locked ? baseCounts[leg] : Math.max(baseCounts[leg], Math.min(ranked.length, maxColumns));
    upper.push(limit);
    const cum           = [0];
    for (let count = 1; count <= limit; count += 1) {
      cum.push(cum[count - 1] + Math.max(0, Number(valueOf(leg, count)) || 0));
    }
    cumulative.push(cum);
  }

  let states = new Map                                          ();
  states.set(1, { ev: 0, counts: [] });
  for (let leg = 0; leg < baseCounts.length; leg += 1) {
    const next = new Map                                          ();
    for (const [prod, state] of states) {
      for (let count = baseCounts[leg]; count <= upper[leg]; count += 1) {
        const nextProd = prod * count;
        if (nextProd > maxColumns) break;
        const ev = state.ev + cumulative[leg][count];
        const existing = next.get(nextProd);
        if (!existing || ev > existing.ev + 1e-12) {
          next.set(nextProd, { ev, counts: [...state.counts, count] });
        }
      }
    }
    states = next;
    if (!states.size) return result(baseCounts);
  }

  const targetColumns = Math.max(baseColumns, Math.ceil(maxColumns * config.budgetFillTarget));
  let best                                                        = null;
  let bestAny                                                        = null;
  for (const [prod, state] of states) {
    if (prod < baseColumns) continue;
    const candidate = { prod, ev: state.ev, counts: state.counts };
    if (!bestAny || candidate.prod > bestAny.prod || (candidate.prod === bestAny.prod && candidate.ev > bestAny.ev)) {
      bestAny = candidate;
    }
    if (prod >= targetColumns) {
      if (!best || candidate.ev > best.ev + 1e-12 || (Math.abs(candidate.ev - best.ev) <= 1e-12 && candidate.prod > best.prod)) {
        best = candidate;
      }
    }
  }
  const chosen = best || bestAny;
  if (!chosen) return result(baseCounts);

  for (let leg = 0; leg < chosen.counts.length; leg += 1) {
    if (chosen.counts[leg] !== baseCounts[leg]) {
      expansions.push({ leg: leg + 1, from: baseCounts[leg], to: chosen.counts[leg], columns: chosen.prod });
    }
  }
  return result(chosen.counts);
}
    return { fillBudget, product };
  })();
  // ---- crossCouponInsurance.ts ----
  __modules['crossCouponInsurance'] = (function () {
// ORTAK AYAK ÇAPRAZ KUPON SİGORTASI (1. Altılı ↔ 2. Altılı)
// İki oyunun kesiştiği ortak ayaklarda:
//   1) ZİNCİR VE SÜRPRİZ KORUMASI: güven skoru %85'in altındaki bir at iki kuponda birden
//      TEK bırakılmaz (2. Altılı ayağı en az 2 seçime çıkarılır → `minPicks`).
//   2) GÖREV PAYLAŞIMI (SPLIT-TICKET HEDGING): 1. Altılı favori bloğunu (model ilk 3) korur;
//      2. Altılı yalnız 1 numaralı çekirdeği koruyup 2./3. sıraya en yüksek EV'li
//      pusu/sürpriz adaylarını (AGF < %15 · AMBUSH_CANDIDATE · SMART_MONEY) yerleştirir.
// Tüm kararlar deterministik; sayaçlar (kolon/bütçe) DEĞİŞMEZ — yalnız sıra ve taban değişir.

                                                  

                               
             
                
                 
                    
                     
 

                              
              
                                                                            
                   
                  
                            
                 
 

                              
                        
                         
                       
                         
                  
 

function horseNumberOf(unit     )                {
  const value = Number(unit?.number ?? unit?.horseNumber ?? unit?.no);
  return Number.isSafeInteger(value) && value > 0 ? value : null;
}

function memberNumbers(unit     )           {
  const own = horseNumberOf(unit);
  const members = Array.isArray(unit?.members) ? unit.members.map(horseNumberOf).filter((value) => value !== null) : [];
  return [...new Set([...(own !== null ? [own] : []), ...members])];
}

/** Ayaktaki olasılık kütlesi (eküri birimleri üye paylarını toplar). */
function unitShare(unit     )         {
  const direct = Number(unit?.modelShare);
  if (Number.isFinite(direct) && direct > 0) return direct;
  const members = Array.isArray(unit?.members) ? unit.members : [];
  const summed = members.reduce((sum        , member     ) => sum + (Number(member?.modelShare) || 0), 0);
  return summed > 0 ? summed : 0;
}

/** Güven skoru: en güçlü birimin ayaktaki payı (0-1). Veri yoksa null. */
function legConfidence(leg                                 )                {
  const ranked = Array.isArray(leg?.ranked) ? leg.ranked : [];
  if (!ranked.length) return null;
  const shares = ranked.map(unitShare);
  const total = shares.reduce((sum, value) => sum + value, 0);
  if (!(total > 0)) return null;
  return shares[0] / total;
}

/** Sürpriz/pusu adayı: piyasanın gerisinde kalan değerli at. */
function isSurpriseCandidate(unit     , config            )          {
  const flags = Array.isArray(unit?.v309?.flags) ? unit.v309.flags : [];
  if (flags.includes('AMBUSH_CANDIDATE') || flags.includes('SMART_MONEY')) return true;
  const agf = Number(unit?.agf);
  return Number.isFinite(agf) && agf > 0 && agf < config.surpriseAgfMax;
}

function expectedValue(unit     )         {
  const share = Number(unit?.modelShare);
  if (Number.isFinite(share) && share > 0) return share;
  const score = Number(unit?.score);
  return Number.isFinite(score) ? score / 100 : 0;
}

/**
 * Ortak ayaklarda zincir koruması + görev paylaşımı uygular.
 * `first` = 1. Altılı, `second` = 2. Altılı. Girdi dizileri MUTASYONA UĞRATILMAZ (kopya döner).
 */
function hedgeCrossCoupon(
  first                ,
  second                ,
  options                                             
)              {
  const config = options.config;
  const splitDepth = Math.max(2, Math.min(3, Number(options.splitDepth) || 3));
  const firstPicks = (Array.isArray(first) ? first : []).map((leg) => ({ ...leg, ranked: Array.isArray(leg.ranked) ? [...leg.ranked] : [] }));
  const secondPicks = (Array.isArray(second) ? second : []).map((leg) => ({ ...leg, ranked: Array.isArray(leg.ranked) ? [...leg.ranked] : [] }));
  const firstByNo = new Map(firstPicks.map((leg) => [Number(leg.no), leg]));
  const sharedLegs = secondPicks.map((leg) => Number(leg.no)).filter((no) => firstByNo.has(no)).sort((a, b) => a - b);
  const actions                = [];
  const notes           = [];

  for (const no of sharedLegs) {
    const favorite = firstByNo.get(no)                ;
    const hedge = secondPicks.find((leg) => Number(leg.no) === no)                ;
    const confidence = legConfidence(favorite);
    const before = hedge.ranked.slice(0, splitDepth).flatMap(memberNumbers);

    // 1) ZİNCİR KORUMASI: iki kuponda da tek at + düşük güven → 2. Altılı ayağını genişlet.
    const firstSingle = Number(favorite.count) === 1 || Number(favorite.minPicks) === 1;
    const secondSingle = Number(hedge.count) === 1 || Number(hedge.minPicks) === 1;
    const lowConfidence = confidence !== null && confidence < config.chainConfidenceFloor;
    const canExtend = hedge.ranked.length >= 2;
    let protectedByChain = false;
    if (lowConfidence && canExtend && secondSingle && firstSingle) {
      hedge.minPicks = Math.max(2, Number(hedge.minPicks) || 0);
      protectedByChain = true;
      actions.push({
        leg: no,
        type: 'chain-protect',
        before,
        after: hedge.ranked.slice(0, 2).flatMap(memberNumbers),
        confidence,
        reason: `Güven %${((confidence          ) * 100).toFixed(1)} < %${(config.chainConfidenceFloor * 100).toFixed(0)}; iki kuponda birden tek bırakılmadı, 2. Altılı ayağı en az 2 seçime çıkarıldı.`
      });
    }

    // 2) GÖREV PAYLAŞIMI: 2. Altılı'da çekirdek #1 kalır, 2./3. sıraya sürpriz adayları girer.
    const core = hedge.ranked[0];
    if (!core) continue;
    const rest = hedge.ranked.slice(1);
    const surprises = rest.filter((unit) => isSurpriseCandidate(unit, config))
      .sort((a, b) => expectedValue(b) - expectedValue(a));
    const favorites = rest.filter((unit) => !isSurpriseCandidate(unit, config));
    const keepFavorites = Math.max(0, splitDepth - 1 - surprises.length);
    const chosenSurprises = surprises.slice(0, splitDepth - 1);
    const reordered = [core, ...favorites.slice(0, keepFavorites), ...chosenSurprises, ...rest.filter((unit) => unit !== core && !chosenSurprises.includes(unit) && !favorites.slice(0, keepFavorites).includes(unit))];
    const after = reordered.slice(0, splitDepth).flatMap(memberNumbers);
    const changed = after.join(',') !== before.join(',');
    if (changed) {
      hedge.ranked = reordered;
      actions.push({
        leg: no,
        type: chosenSurprises.length ? 'split-surprise' : 'split-favorite',
        before,
        after,
        confidence,
        reason: chosenSurprises.length
          ? `1. Altılı favori bloğunu tutuyor; 2. Altılı çekirdek #${memberNumbers(core).join('/')} + sürpriz adayı ${chosenSurprises.map((unit) => `#${memberNumbers(unit).join('/')}`).join(', ')} ile ayrıştırıldı.`
          : `Ortak ayakta sürpriz adayı yok; 2. Altılı favori bloğunu korudu.`
      });
    } else if (!protectedByChain) {
      actions.push({
        leg: no,
        type: 'no-action',
        before,
        after,
        confidence,
        reason: confidence !== null && confidence >= config.chainConfidenceFloor
          ? `Güven %${(confidence * 100).toFixed(1)} ≥ %${(config.chainConfidenceFloor * 100).toFixed(0)}; zincir koruması gerekmedi.`
          : 'Ortak ayakta değişiklik gerekmedi.'
      });
    }

    // 1. Altılı favori bloğu: ilk `splitDepth` at model sırasıyla sabitlenir (bilgi amaçlı kayıt).
    if (favorite.ranked.length && actions.every((action) => action.leg !== no || action.type !== 'chain-protect')) {
      const favoriteBlock = favorite.ranked.slice(0, splitDepth).flatMap(memberNumbers);
      notes.push(`${no}. koşu ortak ayak: 1. Altılı favori bloğu ${favoriteBlock.map((value) => `#${value}`).join(' · ')} olarak korunuyor.`);
    }
  }

  const protectedCount = actions.filter((action) => action.type === 'chain-protect').length;
  const splitCount = actions.filter((action) => action.type === 'split-surprise').length;
  if (sharedLegs.length) {
    notes.unshift(`Ortak ayaklar: ${sharedLegs.join(', ')}. ${protectedCount} zincir koruması, ${splitCount} sürpriz paylaşımı uygulandı.`);
  } else {
    notes.unshift('İki altılı arasında ortak ayak yok; çapraz sigorta uygulanmadı.');
  }
  return { first: firstPicks, second: secondPicks, sharedLegs, actions, notes };
}
    return { legConfidence, isSurpriseCandidate, hedgeCrossCoupon };
  })();
  // ---- postRaceAudit.ts ----
  __modules['postRaceAudit'] = (function () {
// YARIŞ SONRASI KENDİ KENDİNİ DENETLEME: DOĞRULUK KARNESİ + HATA OTOPSİSİ
// %100 deterministik: aynı girdi → aynı karne ve aynı hata listesi. Ağ yok, rastgelelik yok.
// Girdi: kayıtlı tahmin sıralamaları (v309 ise `v309` yüküyle), gerçek kazananlar ve kuponlar.

const REFERENCE_BAND = {
  races: 1349,
  top1: 30.99,
  top3: 62.79,
  hit6At96: 2.41,
  hit6At180: 3.45,
  source: 'v309 kör arşiv referansı (1.349 koşu, 290 havuz, kazanan gizli)'
};

const ROBOT_LABELS                         = {
  core: 'Çekirdek puanlama (v308)',
  benter: 'Benter softmax + MC simülasyonu',
  speed: 'Pist varyantı hız robotu',
  pace: 'Tempo fiziği / kaçak çarpışması',
  pedigree: 'Kan hattı (5 katman)',
  jockey: 'Jokey / antrenör niyeti',
  ambush: 'Arşiv pusu robotu',
  budget: 'Bütçe / kolon dağıtımı'
};

function horseNumberOf(horse     )                {
  const value = Number(horse?.number ?? horse?.horseNumber ?? horse?.no);
  return Number.isSafeInteger(value) && value > 0 ? value : null;
}

function membersOf(unit     )           {
  const own = horseNumberOf(unit);
  const members = Array.isArray(unit?.members) ? unit.members.map(horseNumberOf).filter((value) => value !== null) : [];
  return [...new Set([...(own !== null ? [own] : []), ...members])];
}

/** Model sırası: pay → puan → ad (tr-TR) → numara (v308 `rankUnits` ile aynı sözleşme). */
function modelOrder(horses       )        {
  return [...(Array.isArray(horses) ? horses : [])].sort((a, b) => {
    const share = (Number(b?.modelShare) || 0) - (Number(a?.modelShare) || 0);
    if (Math.abs(share) > 1e-12) return share;
    const score = (Number(b?.score) || 0) - (Number(a?.score) || 0);
    if (Math.abs(score) > 1e-12) return score;
    const name = String(a?.name || '').localeCompare(String(b?.name || ''), 'tr-TR');
    if (name) return name;
    return (horseNumberOf(a) ?? Number.MAX_SAFE_INTEGER) - (horseNumberOf(b) ?? Number.MAX_SAFE_INTEGER);
  });
}

function flagsOf(horse     )           {
  return Array.isArray(horse?.v309?.flags) ? horse.v309.flags : [];
}

function featureOf(horse     , key        )                {
  const raw = horse?.features?.[key];
  // Number(null) === 0 tuzağı: eksik veri 0 sayılmaz, null kalır.
  if (raw === null || raw === undefined || raw === '') return null;
  const value = Number(raw);
  return Number.isFinite(value) ? value : null;
}

function numberOrNull(value     )                {
  if (value === null || value === undefined || value === '') return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

function pct(hit        , total        )                {
  return total ? Math.round((hit / total) * 10000) / 100 : null;
}

/** Hangi alt robotun yanıldığını deterministik olarak sıralar (ilk madde ana nedendir). */
function attributeFailure(context   
              
                     
                           
                                                                         
 )                                                         {
  const { winner, winnerRank, coveredByCoupon } = context;
  const flags = flagsOf(winner);
  const findings                                                         = [];
  const add = (key        , verdict        ) => findings.push({ key, label: ROBOT_LABELS[key] || key, verdict });

  const speedFeature = featureOf(winner, 'speed');
  const hasSpeedData = winner?.v309?.speed?.hasData === true;
  if (speedFeature === null && !hasSpeedData) {
    add('speed', 'Kazananda hız/galop verisi yoktu; pist varyantı figürü üretilemedi.');
  }
  if (context.raceFlags?.earlyPaceMeltdown && flags.includes('CLOSER')) {
    add('pace', `Sahada ${context.raceFlags.frontRunnerCount ?? 3}+ kaçak vardı; kapanışçı sürprizi tempo erimesiyle geldi.`);
  }
  if (flags.includes('GOLDEN_DEBUT') || winner?.v309?.pedigree?.provenDamLine) {
    add('pedigree', 'Kanıtlanmış anne hattı / GOLDEN_DEBUT sinyali vardı; kan hattı robotu doğru okudu, sıralama ağırlığı yetmedi.');
  }
  if (flags.includes('AMBUSH_CANDIDATE') || flags.includes('SMART_MONEY')) {
    add('ambush', coveredByCoupon
      ? 'Pusu/değer adayıydı ve kupondaydı; kapsam doğruydu.'
      : 'Pusu/değer adayıydı ama kupona alınmadı; arşiv pusu robotu sinyali verdi, kolon ayrılmadı.');
  }
  const agf = numberOrNull(winner?.agf);
  if (agf !== null && agf >= 15 && winnerRank >= 4) {
    add('benter', `Piyasa AGF %${agf} ile atı öne koyuyordu; model ${winnerRank}. sırada tuttu (piyasa-model ayrışması).`);
  }
  if (agf !== null && agf < 15) {
    add('ambush', `AGF %${agf.toFixed(2)} (piyasa da geride bıraktı); pusu robotu bu atı aday göstermedi ya da kolon ayrılmadı.`);
  }
  if (flags.includes('OVERLAY_VALUE')) {
    add('benter', 'Overlay (model/piyasa) değer bonusu verilmişti; sinyal doğru, ağırlık yetersizdi.');
  }
  if (!findings.length) {
    add('core', 'Ölçülebilir bir robot hatası yok; sonuç sınıflandırılamayan varyans (kapsam/şans).');
  }
  return findings;
}

                             
                                                                                                                         
                                                                      
                                                                                          
                
                
 

                               
                 
               
                                      
                
                 
                        
                     
                           
                    
                           
                                                                 
 

                              
              
               
               
                
              
                        
                        
                        
                      
                      
                      
                                                                                                                             
                                 
    
                           
                                   
                                                      
                  
 

/**
 * Karne + otopsi. `rankings` kayıtlı tahmin sıralamasıdır (model sırasına çevrilir).
 */
function auditPostRace(input            )              {
  const rankings = Array.isArray(input?.rankings) ? input.rankings : [];
  const results = Array.isArray(input?.results) ? input.results : [];
  const coupons = Array.isArray(input?.coupons) ? input.coupons : [];
  const notes           = [];
  const resultByNo = new Map                                                 ();
  for (const row of results) {
    const no = Number(row?.no);
    const winner = Number(row?.winner);
    if (Number.isSafeInteger(no) && Number.isSafeInteger(winner) && winner > 0) resultByNo.set(no, { winner, winnerName: row.winnerName });
  }

  let top1Count = 0;
  let top3Count = 0;
  let top5Count = 0;
  let scoredRaces = 0;
  const failures                 = [];

  for (const ranking of rankings) {
    const no = Number(ranking?.no);
    const result = resultByNo.get(no);
    if (!result) continue;
    const order = modelOrder(ranking.horses);
    if (!order.length) continue;
    scoredRaces += 1;
    const winnerIndex = order.findIndex((horse) => membersOf(horse).includes(Number(result.winner)));
    const winnerRank = winnerIndex + 1;
    if (winnerRank === 1) top1Count += 1;
    if (winnerRank >= 1 && winnerRank <= 3) top3Count += 1;
    if (winnerRank >= 1 && winnerRank <= 5) top5Count += 1;
    const winner = winnerIndex >= 0 ? order[winnerIndex] : null;

    let covered = false;
    for (const coupon of coupons) {
      for (const pick of Array.isArray(coupon?.picks) ? coupon.picks : []) {
        if (Number(pick?.no) !== no) continue;
        const selected = (Array.isArray(pick.ranked) ? pick.ranked : []).slice(0, Math.max(1, Number(pick.count) || 1));
        if (selected.some((unit) => membersOf(unit).includes(Number(result.winner)))) covered = true;
      }
    }

    const winnerName = String(result.winnerName || winner?.name || '');
    const winnerAgf = numberOrNull(winner?.agf);
    const flags = flagsOf(winner);

    // 1) Yüksek güvenle öne çıkarılan at kaybetti.
    if (winnerRank > 1) {
      const favourite = order[0];
      const favouriteNumber = membersOf(favourite)[0] ?? null;
      const favouriteShare = Number(favourite?.modelShare);
      const isSolid = flags.includes('SOLID_FAVORITE') || (Number.isFinite(favouriteShare) && favouriteShare >= 0.28);
      if (isSolid) {
        failures.push({
          raceNo: no,
          code: 'SOLID_FAVORITE_LOST',
          severity: 'high',
          title: `${no}. koşu · ${favouriteNumber !== null ? `#${favouriteNumber} ` : ''}${String(favourite?.name || 'favori')} kaybetti`,
          detail: `Model ${Number.isFinite(favouriteShare) ? `%${(favouriteShare * 100).toFixed(1)} pay` : 'lider'} verdiği atı kazanamadı; kazanan #${result.winner} ${winnerName} model ${winnerRank}. sıradaydı${covered ? '' : ' ve kuponda yoktu'}.`,
          winner: result.winner,
          winnerName,
          winnerAgf,
          modelRank: winnerRank,
          coveredByCoupon: covered,
          robots: attributeFailure({ winner, winnerRank, coveredByCoupon: covered, raceFlags: ranking.raceFlags })
        });
      }
    }

    // 2) Kupon dışından düşük AGF'li sürpriz kazandı.
    if (!covered && winnerAgf !== null && winnerAgf < 15) {
      failures.push({
        raceNo: no,
        code: 'SURPRISE_OUTSIDE_COUPON',
        severity: 'high',
        title: `${no}. koşu · kupon dışı sürpriz #${result.winner} ${winnerName} (AGF %${Number(winnerAgf).toFixed(2)})`,
        detail: `AGF %15 altındaki kazanan kuponda yoktu; model ${winnerRank}. sırada tutuyordu.`,
        winner: result.winner,
        winnerName,
        winnerAgf,
        modelRank: winnerRank,
        coveredByCoupon: false,
        robots: attributeFailure({ winner, winnerRank, coveredByCoupon: false, raceFlags: ranking.raceFlags })
      });
    } else if (!covered && winnerRank >= 1 && winnerRank <= 5) {
      // 3) Model ilk 5'teydi ama kolon ayrılmadı → kapsam hatası (bütçe robotu).
      failures.push({
        raceNo: no,
        code: 'COVERAGE_GAP',
        severity: 'medium',
        title: `${no}. koşu · kazanan model ${winnerRank}. sıradaydı ama kuponda yoktu`,
        detail: `#${result.winner} ${winnerName} ilk 5 içindeydi; kolon dağıtımı bu ayağa yeterli seçim vermedi.`,
        winner: result.winner,
        winnerName,
        winnerAgf,
        modelRank: winnerRank,
        coveredByCoupon: false,
        robots: [{ key: 'budget', label: ROBOT_LABELS.budget, verdict: `Model ${winnerRank}. sıradaki atı kapsamak için ayak ${winnerRank} seçime çıkarılmalıydı.` }]
      });
    }

    if (winnerRank > 5 && covered) {
      notes.push(`${no}. koşu: kazanan model ${winnerRank}. sıradaydı ama kupon kapsadı (geniş ayak).`);
    }
  }

  const couponSummary = coupons.map((coupon, index) => {
    let hits = 0;
    let legs = 0;
    for (const pick of Array.isArray(coupon?.picks) ? coupon.picks : []) {
      const no = Number(pick?.no);
      const result = resultByNo.get(no);
      if (!result) continue;
      legs += 1;
      const selected = (Array.isArray(pick.ranked) ? pick.ranked : []).slice(0, Math.max(1, Number(pick.count) || 1));
      if (selected.some((unit) => membersOf(unit).includes(Number(result.winner)))) hits += 1;
    }
    return {
      pool: String(coupon?.poolType || coupon?.pool || `Kupon ${index + 1}`),
      legs,
      hits,
      hit6: legs >= 6 && hits === 6,
      columns: Number.isFinite(Number(coupon?.columns)) ? Number(coupon.columns) : null,
      total: Number.isFinite(Number(coupon?.total)) ? Number(coupon.total) : null
    };
  });

  const top1 = pct(top1Count, scoredRaces);
  const top3 = pct(top3Count, scoredRaces);
  const couponHitRate = couponSummary.length
    ? pct(couponSummary.reduce((sum, item) => sum + item.hits, 0), couponSummary.reduce((sum, item) => sum + item.legs, 0))
    : null;

  if (!scoredRaces) notes.push('Karşılaştırılabilir koşu yok: kayıtlı tahmin ve doğrulanmış kazanan bulunamadı.');
  if (!coupons.length) notes.push('Bu tarih/hipodrom için kayıtlı kupon yok; kupon tutma oranı hesaplanmadı.');

  return {
    ok: scoredRaces > 0,
    date: String(input?.date || ''),
    city: String(input?.city || ''),
    races: scoredRaces,
    scorecard: {
      top1,
      top3,
      top5: pct(top5Count, scoredRaces),
      top1Count,
      top3Count,
      top5Count,
      coupon: couponSummary,
      couponHitRate
    },
    failures: failures.sort((a, b) => (a.raceNo - b.raceNo) || a.code.localeCompare(b.code)),
    reference: REFERENCE_BAND,
    delta: {
      top1: top1 === null ? null : Math.round((top1 - REFERENCE_BAND.top1) * 100) / 100,
      top3: top3 === null ? null : Math.round((top3 - REFERENCE_BAND.top3) * 100) / 100
    },
    notes
  };
}
    return { REFERENCE_BAND, modelOrder, attributeFailure, auditPostRace };
  })();
  // ---- masterOrchestrator.ts ----
  __modules['masterOrchestrator'] = (function () {
// BAŞ ORKESTRATÖR
// 1) Benter koşul bağımlı softmax + 10.000 adımlı MC simülasyonu + overlay
// 2) pist varyantı hız figürü (workoutSpeedRobot)
// 3) tempo fiziği / kaçak çarpışması (paceTrackPostRobot)
// 4) kan hattı + jokey niyeti, maiden ağırlık kaydırması, GOLDEN_DEBUT ×1.35
// 5) pusu değeri (ambushValueRobot)
// Çekirdek puan (v308 `score`) DEĞİŞTİRİLMEZ; motor yalnızca kendi katmanını ekler ve
// nihai puanı/olasılığı üretir. Ağ yok, Math.random yok, sabit tohumlu PRNG var.

                                                      
                                                  
                                                      
                                                                    
                                                    
                                                          
                                                    
                                                    
                                                  
                                                  
const { createRng, raceSeed } = __modules['prng'];
const scoringNs = root.RaceScoring;
const { weightedFeatureScore } = scoringNs;
const { computeSpeedFigures, horseKey } = __modules['workoutSpeedRobot'];
const { buildPaceField } = __modules['paceTrackPostRobot'];
const { computePedigree } = __modules['pedigreeClassRobot'];
const { computeJockeyTrainer } = __modules['jockeyTrainerRobot'];
const { ambushBonus, computeAmbush, parseFormPlaces, rankAmbush } = __modules['ambushValueRobot'];

// Maiden profili özellik ağırlıkları: kan hattı + jokey = 0.55 (spec bandı %55-%65), idman
// (galop kalitesi) 0.15; form ve derece (timeFit) sıfır, piyasa korunur. Uzun ara (KGS) burada
// yer almaz: tek kaynak lib/rest-policy.js'tir.
const MAIDEN_WEIGHTS                         = {
  market: 0.2,
  pedigree: 0.28,
  jockeyFit: 0.27,
  workoutFit: 0.15,
  speed: 0.05,
  weightFit: 0.03,
  s20Fit: 0.02
};

const EMPTY_SPEED              = { hasData: false, figure: null, bestAdjusted: null, timedStarts: 0, speedTypeDelta: null };
const EMPTY_PACE              = { hasStyleData: false, speedTypeDelta: null, frontRunner: false, closer: false };
const EMPTY_PEDIGREE                 = { hasData: false, score: null, layers: [], provenDamLine: false, siblingStarts: 0, siblingWins: 0 };
const EMPTY_JOCKEY               = {
  hasData: false,
  score: null,
  jockeyWinRate: null,
  jockeyStarts: 0,
  trainerWinRate: null,
  trainerStarts: 0,
  elite: false,
  rookie: false,
  debutJockeyIntent: false,
  trainingRun: false
};

                                   
                        
                                                                                                                                                             
                   
                     
 

function number(horse                     )                {
  const value = Number(horse?.number ?? horse?.horseNumber ?? horse?.no);
  return Number.isSafeInteger(value) && value > 0 ? value : null;
}

/** v308 sıralamasıyla birebir aynı karşılaştırıcı (pay → AGF → ad → numara). */
function compareV309(a                     , b                     )         {
  const share = (Number(b.modelShare) || 0) - (Number(a.modelShare) || 0);
  if (Math.abs(share) > 1e-12) return share;
  const agf = (Number(b.agf) || 0) - (Number(a.agf) || 0);
  if (agf) return agf;
  const name = String(a.name || '').localeCompare(String(b.name || ''), 'tr-TR');
  if (name) return name;
  const left = number(a) ?? Number.MAX_SAFE_INTEGER;
  const right = number(b) ?? Number.MAX_SAFE_INTEGER;
  return left - right;
}

function softmax(scores          , tau        )           {
  if (!scores.length) return [];
  const scaled = scores.map((score) => score / Math.max(1e-6, tau));
  const max = Math.max(...scaled);
  const exps = scaled.map((value) => Math.exp(value - max));
  const total = exps.reduce((sum, value) => sum + value, 0) || 1;
  return exps.map((value) => value / total);
}

function sigmaOf(horse                     )         {
  const coverage = Number(horse?.coverage);
  const base = Number.isFinite(coverage) ? 7 + (100 - Math.max(0, Math.min(100, coverage))) * 0.08 : 12;
  return Math.max(4, base);
}

/** 10.000 adımlı MC simülasyonu: Normal(puan, sigma) + tempo meltdown. */
function simulateWins(
  entries                                                        ,
  draws        ,
  seed        
)           {
  const counts = new Array(entries.length).fill(0);
  if (!entries.length) return counts;
  const rng = createRng(seed);
  for (let draw = 0; draw < draws; draw += 1) {
    let bestValue = -Infinity;
    let bestIndex = 0;
    for (let index = 0; index < entries.length; index += 1) {
      const entry = entries[index];
      const value = entry.score + entry.delta + entry.sigma * rng.gauss();
      if (value > bestValue) {
        bestValue = value;
        bestIndex = index;
      }
    }
    counts[bestIndex] += 1;
  }
  return counts.map((count) => count / draws);
}

function marketProbabilities(horses               )                       {
  const agf = horses.map((horse) => Number(horse?.agf));
  const agfTotal = agf.reduce((sum, value) => sum + (Number.isFinite(value) && value > 0 ? value : 0), 0);
  if (agfTotal > 0) {
    return agf.map((value) => (Number.isFinite(value) && value > 0 ? value / agfTotal : null));
  }
  const implied = horses.map((horse) => {
    const odds = Number(horse?.odds);
    return Number.isFinite(odds) && odds > 1 ? 1 / odds : 0;
  });
  const impliedTotal = implied.reduce((sum, value) => sum + value, 0);
  if (!impliedTotal) return horses.map(() => null);
  return implied.map((value) => (value > 0 ? value / impliedTotal : null));
}

function overlayBonusOf(overlay               , config            )         {
  if (overlay === null || !Number.isFinite(overlay) || overlay < config.overlayThreshold) return 0;
  const span = Math.max(1e-6, config.overlaySaturation - config.overlayThreshold);
  return Math.min(config.overlayBonusCap, ((overlay - config.overlayThreshold) / span) * config.overlayBonusCap);
}

function clamp(value        , limit        )         {
  return Math.max(-limit, Math.min(limit, value));
}

function orchestrateRace(input                  )                      {
  const { config, index } = input;
  const race = input.race || {};
  const cutoff = String(race.date || '').slice(0, 10);
  const horses = (Array.isArray(input.horses) ? input.horses : []).filter((horse) => !horse?.scratched);
  if (!horses.length) {
    return {
      horses: [],
      flags: { earlyPaceMeltdown: false, frontRunnerCount: 0, goldenDebutHorses: [], styleDataHorses: 0 },
      diagnostics: {
        configVersion: config.version,
        draws: config.simulationDraws,
        maidenProfileHorses: 0,
        overlayBonusHorses: 0,
        meltdownApplied: false,
        seed: ''
      }
    };
  }

  const keys = horses.map((horse) => horseKey(horse));
  const speedFigures = config.flags.trackVariant
    ? computeSpeedFigures(horses, { date: cutoff }, index, config)
    : new Map                     ();
  const paceField = config.flags.paceMeltdown
    ? buildPaceField(speedFigures, config)
    : {
      profiles: new Map                     (),
      frontRunnerCount: 0,
      closerCount: 0,
      earlyPaceMeltdown: false,
      styleDataHorses: 0,
      frontRunnerKeys: []            ,
      closerKeys: []            
    };

  const agfOrder = horses
    .map((horse, position) => ({ horse, position, agf: Number(horse?.agf) }))
    .filter((entry) => Number.isFinite(entry.agf) && entry.agf > 0)
    .sort((a, b) => b.agf - a.agf);
  const agfRank = new Map                ();
  agfOrder.forEach((entry, position) => agfRank.set(entry.position, position + 1));

                   
                       
                     
                
                   
                      
                       
                      
                             
                         
                         
                             
                      
                      
                                  
                    
                         
   

  const drafts          = horses.map((horse, position) => {
    const key = keys[position];
    const speed = speedFigures.get(key) ?? EMPTY_SPEED;
    const pace = paceField.profiles.get(key) ?? EMPTY_PACE;
    const priorStarts = index.priorStarts(horse?.name, cutoff);
    const historical = Number(horse?.historicalStarts);
    const fromForm = parseFormPlaces(horse?.last6 ?? horse?.form).length;
    const starts = Math.max(Number.isFinite(historical) ? historical : 0, fromForm, priorStarts.length ? Math.min(priorStarts.length, 6) : 0);

    const pedigree = config.flags.pedigreeJockey
      ? computePedigree(horse, { date: cutoff }, index, config)
      : EMPTY_PEDIGREE;

    const lineParts                                 = [
      [pedigree.score, 0.5],
      [null, 0]
    ];
    // jokey puanı kan hattıyla birlikte hesaplanır (maiden profilinde ikisi birlikte %55-%65 taşır).
    const jockeyDraft = config.flags.pedigreeJockey
      ? computeJockeyTrainer(horse, { date: cutoff }, index, config, starts, pedigree.score)
      : EMPTY_JOCKEY;
    lineParts[1] = [jockeyDraft.score, 0.5];
    const availableLine = lineParts.filter(([value]) => value !== null && Number.isFinite(value          ));
    const lineScore = availableLine.length
      ? availableLine.reduce((sum, [value, weight]) => sum + (value          ) * weight, 0)
        / availableLine.reduce((sum, [, weight]) => sum + weight, 0)
      : null;

    const ambush = config.flags.ambush
      ? computeAmbush(
        {
          form: horse?.form,
          last6: horse?.last6,
          formScore: horse?.formScore,
          priorPlaces: priorStarts.map((start) => start.place)
        },
        speed,
        pedigree.score,
        config
      )
      : { hasData: false, score: null, source: 'none'         , formQuality: null, valueRank: null };

    const flags           = [];
    const goldenDebut = Boolean(pedigree.provenDamLine && jockeyDraft.debutJockeyIntent);
    if (pedigree.provenDamLine) flags.push('PROVEN_DAM_LINE');
    if (jockeyDraft.debutJockeyIntent) flags.push('DEBUT_JOCKEY_INTENT');
    if (goldenDebut) flags.push('GOLDEN_DEBUT');
    if (jockeyDraft.trainingRun) flags.push('TRAINING_RUN');
    if (ambush.hasData) flags.push('AMBUSH_CANDIDATE');

    const adjustedLine = lineScore === null
      ? null
      : goldenDebut
        ? Math.max(0, Math.min(100, 50 + (lineScore - 50) * config.goldenDebutMultiplier))
        : lineScore;

    const coreScore = Number.isFinite(Number(horse?.score)) ? Number(horse.score) : 50;
    // Start sayısı yalnız bültende "Son 6" sütunu varsa bilinir. Sütun yoksa boş form "hiç
    // koşmadı" demek değildir; deneyimli ata maiden profili uygulanmaz.
    const maiden = race.formKnown !== false && starts <= config.maidenMaxStarts;

    // v309 özellik katmanı: v308'de boş olan hız/kan hattı/jokey sinyalleri doldurulur.
    const features                      = { ...(horse?.features || {}) };
    if (config.flags.trackVariant && speed.hasData && !Number.isFinite(features.speed)) features.speed = speed.figure;
    if (config.flags.pedigreeJockey) {
      if (pedigree.hasData && !Number.isFinite(features.pedigree)) features.pedigree = pedigree.score;
      if (jockeyDraft.hasData && !Number.isFinite(features.jockeyFit)) features.jockeyFit = jockeyDraft.score;
    }
    // GOLDEN_DEBUT sinerjisi: kan hattı + jokey bloğu nötr 50 etrafında ×1.35.
    if (goldenDebut) {
      for (const key of ['pedigree', 'jockeyFit']) {
        if (Number.isFinite(features[key])) {
          features[key] = Math.max(0, Math.min(100, 50 + (Number(features[key]) - 50) * config.goldenDebutMultiplier));
        }
      }
    }

    let baseScore = coreScore;
    const maidenProfile = maiden
      && config.flags.pedigreeJockey
      && (Number.isFinite(features.pedigree) || Number.isFinite(features.jockeyFit));
    if (maidenProfile) {
      // Maiden / az koşmuş: form-derece ağırlığı KISILIR, kan hattı + jokey payı %58'e çıkar.
      // Ağırlıklar özellik düzeyinde uygulanır; piyasa (market) tamamen atılmaz.
      baseScore = weightedFeatureScore(features, MAIDEN_WEIGHTS, MAIDEN_WEIGHTS, horse?.marketAgreement).score;
    } else if (adjustedLine !== null) {
      // Deneyimli at: kan hattı ±4 yan sinyal.
      baseScore = coreScore + ((adjustedLine - 50) / 50) * 4;
    }
    if (maidenProfile) flags.push('MAIDEN_PROFILE');
    if (jockeyDraft.trainingRun) baseScore -= config.rookiePenalty;

    // Pist varyantı hız figürü deneyimli atlarda ±2 yan sinyal (toplam yan sinyal ±4 içinde).
    const speedTilt = config.flags.trackVariant && speed.hasData && speed.figure !== null && !maidenProfile
      ? Math.max(-config.speedTiltCap, Math.min(config.speedTiltCap, ((speed.figure - 50) / 50) * config.speedTiltCap))
      : 0;

    return {
      horse,
      position,
      key,
      starts,
      coreScore,
      speed,
      pace,
      pedigree,
      jockey: jockeyDraft,
      ambush,
      lineScore: adjustedLine,
      baseScore,
      speedTilt,
      features,
      flags,
      goldenDebut
    };
  });

  rankAmbush(drafts.map((draft) => ({ key: draft.key, result: draft.ambush })), config);

  const meltdown = paceField.earlyPaceMeltdown;
  const simulationOrder = [...drafts].sort((a, b) => {
    const left = number(a.horse) ?? Number.MAX_SAFE_INTEGER;
    const right = number(b.horse) ?? Number.MAX_SAFE_INTEGER;
    return left - right || String(a.horse?.name || '').localeCompare(String(b.horse?.name || ''), 'tr-TR');
  });
  const seed = raceSeed(race, simulationOrder.map((draft) => String(draft.horse?.name || '')));

  const deltaOf = (draft       )         => {
    if (!meltdown) return 0;
    if (draft.pace.frontRunner) return -config.meltdownFrontPenalty;
    if (draft.pace.closer) return config.meltdownCloserBonus;
    return 0;
  };

  const probabilitiesFor = (scores          )                                                                  => {
    const pSoftmax = softmax(scores, config.softmaxTau);
    const entries = simulationOrder.map((draft) => ({
      score: scores[draft.position],
      sigma: sigmaOf(draft.horse),
      delta: deltaOf(draft)
    }));
    const simulated = simulateWins(entries, config.simulationDraws, seed);
    const pSimulation = new Array(drafts.length).fill(0);
    simulationOrder.forEach((draft, index) => { pSimulation[draft.position] = simulated[index]; });
    const pModel = pSoftmax.map((value, position) => (1 - config.simulationBlend) * value + config.simulationBlend * pSimulation[position]);
    return { pSoftmax, pSimulation, pModel };
  };

  // 1. geçiş: overlay için ön olasılık (ambush bonusu dahil, overlay bonusu hariç).
  const ambushValues = drafts.map((draft) => (config.flags.ambush
    ? ambushBonus(draft.ambush, agfRank.get(draft.position) ?? null, config)
    : 0));
  const pass1Scores = drafts.map((draft, position) => draft.baseScore + ambushValues[position]);
  const pass1 = probabilitiesFor(pass1Scores);
  const pMarket = marketProbabilities(horses);
  const overlays = drafts.map((draft, position) => {
    const market = pMarket[position];
    const model = pass1.pModel[position];
    return market && market > 0 ? model / market : null;
  });
  const overlayBonuses = config.flags.benterSoftmax
    ? overlays.map((overlay) => overlayBonusOf(overlay, config))
    : drafts.map(() => 0);

  const finalScores = drafts.map((draft, position) => {
    const side = clamp(ambushValues[position] + overlayBonuses[position] + draft.speedTilt, config.sideSignalCap);
    return draft.baseScore + side;
  });
  const final = probabilitiesFor(finalScores);

  const unions = new Map                    ();
  const enriched = drafts.map((draft, position) => {
    const sideBonus = Math.round((finalScores[position] - draft.baseScore) * 100) / 100;
    const flags = [...draft.flags];
    if (overlayBonuses[position] > 0) flags.push('OVERLAY_VALUE');
    // SMART_MONEY: piyasa uzun oranlı, model güçlü (Overlay ≥ eşik) → "akıllı para" adayı.
    if (Number.isFinite(Number(overlays[position])) && (overlays[position]          ) >= config.overlayThreshold
      && Number(draft.horse?.agf) > 0 && Number(draft.horse?.agf) < config.smartMoneyAgfMax) {
      flags.push('SMART_MONEY');
    }
    if (draft.pace.closer) flags.push('CLOSER');
    if (draft.pace.frontRunner) flags.push('FRONT_RUNNER');
    // VETO: bu ata tek (banko) güvenilmez — eğitim koşusu (acemi jokey) veya erime
    // senaryosunda önde giden kaçak. Deterministik; yalnız uyarı bayrağıdır, puan kırmaz.
    if (draft.flags.includes('TRAINING_RUN')) flags.push('VETO');
    if (meltdown && draft.pace.frontRunner) flags.push('VETO');
    const union             = {
      number: number(draft.horse),
      name: String(draft.horse?.name || ''),
      coreScore: Math.round(draft.coreScore * 10) / 10,
      finalScore: Math.round(finalScores[position] * 10) / 10,
      pSoftmax: Math.round(final.pSoftmax[position] * 1e6) / 1e6,
      pSimulation: Math.round(final.pSimulation[position] * 1e6) / 1e6,
      pModel: Math.round(final.pModel[position] * 1e6) / 1e6,
      pMarket: pMarket[position] === null ? null : Math.round((pMarket[position]          ) * 1e6) / 1e6,
      overlay: overlays[position] === null ? null : Math.round((overlays[position]          ) * 1000) / 1000,
      overlayBonus: Math.round(overlayBonuses[position] * 100) / 100,
      flags,
      lineScore: draft.lineScore === null ? null : Math.round(draft.lineScore * 10) / 10,
      sideBonus,
      speed: draft.speed,
      pace: draft.pace,
      pedigree: draft.pedigree,
      jockey: draft.jockey,
      ambush: draft.ambush
    };
    unions.set(position, union);
    return {
      ...draft.horse,
      score: union.finalScore,
      modelShare: final.pModel[position],
      theoreticalProbability: final.pModel[position],
      v309: union
    };
  });

  const sorted = enriched.sort(compareV309);
  // SOLID_FAVORITE: modelin en güçlü tek adayı (pay ≥ eşik) — karne/otopsi bu bayrağı okur.
  if (sorted.length && Number(sorted[0].modelShare) >= config.solidFavoriteShare) {
    sorted[0].v309.flags.push('SOLID_FAVORITE');
  }

  return {
    horses: sorted,
    flags: {
      earlyPaceMeltdown: meltdown,
      frontRunnerCount: paceField.frontRunnerCount,
      goldenDebutHorses: drafts.filter((draft) => draft.goldenDebut).map((draft) => number(draft.horse)).filter((value)                  => value !== null),
      styleDataHorses: paceField.styleDataHorses
    },
    diagnostics: {
      configVersion: config.version,
      draws: config.simulationDraws,
      maidenProfileHorses: drafts.filter((draft) => draft.flags.includes('MAIDEN_PROFILE')).length,
      overlayBonusHorses: overlayBonuses.filter((bonus) => bonus > 0).length,
      meltdownApplied: meltdown,
      seed
    }
  };
}
    return { compareV309, softmax, simulateWins, orchestrateRace, overlayBonusOf, sigmaOf, marketProbabilities, MAIDEN_WEIGHTS };
  })();
  const api = {};
  api.BASE = __modules['config']?.BASE ?? undefined;
  api.BASELINE_FLAGS = __modules['config']?.BASELINE_FLAGS ?? undefined;
  api.FULL_FLAGS = __modules['config']?.FULL_FLAGS ?? undefined;
  api.LAYER_WEIGHTS = __modules['pedigreeClassRobot']?.LAYER_WEIGHTS ?? undefined;
  api.MAIDEN_WEIGHTS = __modules['masterOrchestrator']?.MAIDEN_WEIGHTS ?? undefined;
  api.MAX_TIMED_STARTS = __modules['workoutSpeedRobot']?.MAX_TIMED_STARTS ?? undefined;
  api.RECENCY_WEIGHTS = __modules['workoutSpeedRobot']?.RECENCY_WEIGHTS ?? undefined;
  api.REFERENCE_BAND = __modules['postRaceAudit']?.REFERENCE_BAND ?? undefined;
  api.ambushBonus = __modules['ambushValueRobot']?.ambushBonus ?? undefined;
  api.attributeFailure = __modules['postRaceAudit']?.attributeFailure ?? undefined;
  api.auditPostRace = __modules['postRaceAudit']?.auditPostRace ?? undefined;
  api.buildIndex = __modules['context']?.buildIndex ?? undefined;
  api.buildPaceField = __modules['paceTrackPostRobot']?.buildPaceField ?? undefined;
  api.compareV309 = __modules['masterOrchestrator']?.compareV309 ?? undefined;
  api.computeAmbush = __modules['ambushValueRobot']?.computeAmbush ?? undefined;
  api.computeJockeyTrainer = __modules['jockeyTrainerRobot']?.computeJockeyTrainer ?? undefined;
  api.computePedigree = __modules['pedigreeClassRobot']?.computePedigree ?? undefined;
  api.computeSpeedFigures = __modules['workoutSpeedRobot']?.computeSpeedFigures ?? undefined;
  api.conditionKey = __modules['context']?.conditionKey ?? undefined;
  api.configFor = __modules['config']?.configFor ?? undefined;
  api.createRng = __modules['prng']?.createRng ?? undefined;
  api.distanceBand = __modules['context']?.distanceBand ?? undefined;
  api.fillBudget = __modules['budgetMathRobot']?.fillBudget ?? undefined;
  api.fnv1a = __modules['prng']?.fnv1a ?? undefined;
  api.hedgeCrossCoupon = __modules['crossCouponInsurance']?.hedgeCrossCoupon ?? undefined;
  api.horseKey = __modules['workoutSpeedRobot']?.horseKey ?? undefined;
  api.isSurpriseCandidate = __modules['crossCouponInsurance']?.isSurpriseCandidate ?? undefined;
  api.legConfidence = __modules['crossCouponInsurance']?.legConfidence ?? undefined;
  api.marketProbabilities = __modules['masterOrchestrator']?.marketProbabilities ?? undefined;
  api.median = __modules['context']?.median ?? undefined;
  api.modelOrder = __modules['postRaceAudit']?.modelOrder ?? undefined;
  api.orchestrateRace = __modules['masterOrchestrator']?.orchestrateRace ?? undefined;
  api.overlayBonusOf = __modules['masterOrchestrator']?.overlayBonusOf ?? undefined;
  api.parseFormPlaces = __modules['ambushValueRobot']?.parseFormPlaces ?? undefined;
  api.placesToQuality = __modules['ambushValueRobot']?.placesToQuality ?? undefined;
  api.product = __modules['budgetMathRobot']?.product ?? undefined;
  api.quantile = __modules['paceTrackPostRobot']?.quantile ?? undefined;
  api.raceSeed = __modules['prng']?.raceSeed ?? undefined;
  api.rankAmbush = __modules['ambushValueRobot']?.rankAmbush ?? undefined;
  api.rateToScore = __modules['pedigreeClassRobot']?.rateToScore ?? undefined;
  api.sigmaOf = __modules['masterOrchestrator']?.sigmaOf ?? undefined;
  api.simulateWins = __modules['masterOrchestrator']?.simulateWins ?? undefined;
  api.softmax = __modules['masterOrchestrator']?.softmax ?? undefined;
  api.surfaceKey = __modules['context']?.surfaceKey ?? undefined;
  api.VERSION = (api.BASE || {}).version || null;
  root.RaceV309 = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
