// Hipodromu koşu başlığındaki pist rekorundan bulur ("1600 Kum , E.İ.D. : 1.48.55").
//
// TJK program sayfası Ctrl+A ile kopyalandığında açık olan hipodrom hiçbir satırda yazmaz; menüde
// İzmir ve Adana birlikte görünür. Pist rekoru (mesafe + pist + salise) ise her pistte farklıdır.
// Tablo yerleşik resmî arşivden `npm run track:records` ile üretilir; elle yazılmaz. Rekor kırılırsa
// o koşu oy vermez, kartın öteki koşuları yeter. Kanıt yetmezse null döner, hipodrom uydurulmaz.
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.RaceTrackRecords = factory();
})(typeof globalThis === 'undefined' ? this : globalThis, function () {
  const RECORDS = {
    "Adana": "1200|Kum|1.12.20 1200|Kum|1.20.89 1200|Sentetik|1.11.20 1200|Sentetik|1.11.47 1200|Sentetik|1.11.61 1200|Sentetik|1.13.39 1200|Sentetik|1.18.45 1200|Sentetik|1.18.46 1200|Sentetik|1.20.49 1200|Sentetik|1.21.05 1200|Sentetik|1.22.16 1200|Sentetik|1.22.27 1300|Kum|1.18.98 1300|Kum|1.28.54 1300|Sentetik|1.16.85 1300|Sentetik|1.17.37 1300|Sentetik|1.19.05 1300|Sentetik|1.20.60 1300|Sentetik|1.21.80 1300|Sentetik|1.25.56 1300|Sentetik|1.26.42 1300|Sentetik|1.27.06 1400|Kum|1.24.53 1400|Kum|1.34.68 1400|Sentetik|1.23.63 1400|Sentetik|1.23.69 1400|Sentetik|1.23.99 1400|Sentetik|1.24.97 1400|Sentetik|1.24.98 1400|Sentetik|1.28.71 1400|Sentetik|1.30.55 1400|Sentetik|1.31.77 1400|Sentetik|1.33.59 1400|Sentetik|1.34.77 1500|Kum|1.42.01 1500|Sentetik|1.29.24 1500|Sentetik|1.31.06 1500|Sentetik|1.31.40 1500|Sentetik|1.33.84 1500|Sentetik|1.38.84 1500|Sentetik|1.39.20 1500|Sentetik|1.39.67 1500|Sentetik|1.40.45 1500|Sentetik|1.42.35 1500|Sentetik|1.43.40 1800|Kum|1.55.90 1800|Kum|2.11.48 1800|Kum|2.11.92 1900|Kum|2.00.00 1900|Kum|2.11.74 1900|Sentetik|1.57.29 1900|Sentetik|1.58.72 1900|Sentetik|2.03.52 1900|Sentetik|2.09.88 1900|Sentetik|2.11.76 1900|Sentetik|2.12.72 1900|Sentetik|2.15.30 2000|Kum|2.06.32 2000|Kum|2.20.77 2000|Sentetik|2.05.14 2000|Sentetik|2.16.35 2000|Sentetik|2.18.82 2000|Sentetik|2.21.29 2100|Kum|2.13.41 2100|Kum|2.28.74 2100|Sentetik|2.11.11 2100|Sentetik|2.11.79 2100|Sentetik|2.13.13 2100|Sentetik|2.14.18 2100|Sentetik|2.14.56 2100|Sentetik|2.17.72 2100|Sentetik|2.26.25 2200|Sentetik|2.20.16 2200|Sentetik|2.36.52 2400|Sentetik|2.33.94 2400|Sentetik|2.47.36",
    "Ankara": "1000|Çim|0.55.85 1200|Kum|1.12.68 1200|Kum|1.20.56 1200|Çim|1.08.94 1200|Çim|1.16.76 1300|Kum|1.18.63 1300|Kum|1.28.16 1300|Çim|1.15.91 1300|Çim|1.23.75 1400|Kum|1.24.28 1400|Kum|1.34.92 1400|Çim|1.21.74 1400|Çim|1.30.05 1500|Kum|1.31.14 1500|Kum|1.42.39 1600|Kum|1.50.85 1600|Çim|1.33.82 1600|Çim|1.43.95 1900|Çim|1.53.13 1900|Çim|2.06.20 2000|Kum|2.06.89 2000|Kum|2.21.13 2100|Kum|2.12.77 2100|Kum|2.27.20 2200|Kum|2.20.33 2200|Kum|2.35.48 2200|Çim|2.13.74 2200|Çim|2.27.95 2400|Çim|2.28.10 2400|Çim|2.41.84 2600|Çim|2.43.64 2800|Çim|2.53.83",
    "Antalya": "1200|Kum|1.12.98 1200|Sentetik|1.10.19 1200|Sentetik|1.18.18 1300|Kum|1.19.05 1300|Kum|1.27.60 1300|Sentetik|1.16.58 1300|Sentetik|1.24.42 1400|Kum|1.24.74 1400|Kum|1.35.03 1400|Sentetik|1.22.70 1400|Sentetik|1.31.84 1500|Sentetik|1.28.25 1500|Sentetik|1.38.38 1600|Sentetik|1.35.48 1600|Sentetik|1.44.60 1700|Sentetik|1.41.46 1700|Sentetik|1.52.71 2000|Kum|2.07.62 2000|Kum|2.20.69 2100|Kum|2.13.66 2100|Sentetik|2.08.33 2100|Sentetik|2.21.71 2200|Kum|2.21.96 2200|Kum|2.36.80 2200|Sentetik|2.16.35 2200|Sentetik|2.30.25",
    "Bursa": "1200|Kum|1.11.37 1200|Kum|1.19.33 1200|Çim|1.06.62 1200|Çim|1.14.84 1300|Kum|1.18.11 1300|Kum|1.26.81 1300|Çim|1.15.06 1300|Çim|1.23.15 1400|Kum|1.24.07 1400|Kum|1.33.63 1400|Çim|1.20.59 1400|Çim|1.29.33 1500|Çim|1.27.03 1500|Çim|1.36.11 1700|Çim|1.40.80 1700|Çim|1.50.47 1800|Kum|1.53.11 1800|Kum|2.03.83 1800|Çim|1.46.66 1800|Çim|1.57.61 1900|Kum|1.57.91 1900|Kum|2.11.51 2000|Kum|2.06.06 2000|Kum|2.18.40 2000|Çim|2.00.29 2000|Çim|2.12.67 2100|Kum|2.10.76 2100|Kum|2.25.90 2200|Çim|2.14.07 2200|Çim|2.26.71 2400|Çim|2.27.79 2400|Çim|2.41.81",
    "Diyarbakır": "1200|Kum|1.10.63 1200|Kum|1.19.83 1700|Kum|1.45.39 1700|Kum|1.57.62 1800|Kum|1.53.83 1800|Kum|2.04.37 1900|Kum|1.58.90 1900|Kum|2.10.86 2000|Kum|2.03.77 2000|Kum|2.20.07",
    "Elazığ": "1200|Kum|1.12.50 1200|Kum|1.21.14 1500|Kum|1.32.60 1500|Kum|1.44.63 1600|Kum|1.41.32 1600|Kum|1.52.80 1700|Kum|1.47.45 1700|Kum|1.59.47 1800|Kum|1.55.12 1800|Kum|2.07.30 1900|Kum|2.01.31 1900|Kum|2.15.76 2000|Kum|2.07.49 2000|Kum|2.23.20",
    "İstanbul": "1200|Kum|1.11.70 1200|Sentetik|1.09.93 1200|Sentetik|1.17.32 1200|Sentetik|1.17.70 1200|Çim|1.08.52 1200|Çim|1.16.50 1300|Kum|1.27.62 1300|Sentetik|1.15.99 1300|Sentetik|1.23.86 1300|Çim|1.15.51 1300|Çim|1.23.65 1400|Kum|1.24.58 1400|Kum|1.33.65 1400|Sentetik|1.22.22 1400|Sentetik|1.30.96 1400|Sentetik|1.31.22 1400|Çim|1.21.22 1400|Çim|1.29.31 1500|Sentetik|1.27.94 1500|Sentetik|1.28.19 1500|Sentetik|1.37.40 1500|Çim|1.28.77 1600|Çim|1.33.05 1600|Çim|1.43.29 1800|Çim|1.49.05 1900|Çim|1.52.63 1900|Çim|2.04.59 2000|Kum|2.04.93 2000|Kum|2.18.95 2000|Sentetik|2.00.36 2000|Sentetik|2.00.81 2000|Sentetik|2.14.52 2000|Çim|2.14.31 2100|Kum|2.25.46 2100|Sentetik|2.09.08 2100|Sentetik|2.21.54 2100|Çim|2.06.90 2100|Çim|2.19.85 2200|Kum|2.19.40 2200|Sentetik|2.14.84 2200|Sentetik|2.30.12 2200|Çim|2.13.56 2200|Çim|2.27.50 2400|Sentetik|2.29.22 2400|Sentetik|2.44.88 2400|Çim|2.26.22 2400|Çim|2.40.65 2600|Çim|2.43.78 2800|Sentetik|2.59.67 2800|Çim|3.10.08",
    "İzmir": "1200|Kum|1.11.25 1200|Kum|1.19.36 1400|Kum|1.24.15 1400|Kum|1.32.97 1600|Kum|1.37.19 1600|Kum|1.37.63 1600|Kum|1.48.55 1900|Kum|1.58.31 1900|Kum|2.10.52 2000|Kum|2.05.51 2000|Kum|2.17.95 2100|Kum|2.12.31 2100|Kum|2.26.21 2200|Kum|2.20.23 2200|Kum|2.32.28",
    "Kocaeli": "1200|Kum|1.11.66 1200|Kum|1.19.25 1400|Kum|1.23.67 1400|Kum|1.33.64 1500|Kum|1.31.23 1500|Kum|1.41.10 1700|Kum|1.46.58 1800|Kum|1.53.68 1800|Kum|2.06.23 1900|Kum|1.59.23 1900|Kum|2.13.55 2000|Kum|2.07.41 2000|Kum|2.19.59",
    "Şanlıurfa": "1200|Kum|1.12.03 1200|Kum|1.20.38 1300|Kum|1.19.29 1300|Kum|1.28.82 1400|Kum|1.24.64 1400|Kum|1.35.56 1700|Kum|1.45.30 1700|Kum|1.56.86 1800|Kum|1.54.70 1800|Kum|2.04.78 1900|Kum|1.59.89 1900|Kum|2.14.28 2000|Kum|2.07.98 2000|Kum|2.20.96 2100|Kum|2.13.86 2100|Kum|2.30.01"
  };
  const CITY_OF = new Map(Object.entries(RECORDS).flatMap(([city, keys]) => keys.split(' ').map((key) => [key, city])));
  const HEADING = /^\s*\d{1,2}\.\s*(?:Koşu|Kosu)\b/i;

  function recordKey(line) {
    if (!HEADING.test(line)) return '';
    const course = line.match(/(\d{3,4})\s*m?\s*[;,]?\s*(Kum|Çim|Sentetik)(?![a-zçğıöşü])/i);
    const time = line.match(/(?:E\.\s*İ\.\s*D\.?|Rekor Derece)\s*:\s*(\d{1,2})[.:](\d{2})[.:](\d{2})/i);
    if (!course || !time) return '';
    const surface = { k: 'Kum', ç: 'Çim', s: 'Sentetik' }[course[2][0].toLocaleLowerCase('tr-TR')];
    return `${course[1]}|${surface}|${Number(time[1])}.${time[2]}.${time[3]}`;
  }

  // En az iki ayrı rekor aynı pisti göstermeli ve hiçbir rekor başka pisti göstermemelidir.
  function resolve(text) {
    const keys = new Map();
    for (const line of String(text || '').replace(/\u00a0/g, ' ').split(/\r?\n/)) {
      const city = CITY_OF.get(recordKey(line));
      if (city) keys.set(recordKey(line), { city, line: line.trim() });
    }
    const votes = [...keys.values()];
    if (votes.length < 2 || votes.some(({ city }) => city !== votes[0].city)) return null;
    return { city: votes[0].city, matches: votes.length, line: votes[0].line };
  }

  return { RECORDS, recordKey, resolve };
});
