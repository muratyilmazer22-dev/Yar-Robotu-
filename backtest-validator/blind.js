// KÖR MASKE. Modele giden her paket buradan geçer; sonuç taşıyan ya da kimlik ele veren paket gönderilmez.
const { build, clean } = require('../ai-strategist/packet');
const { horseKey, personKey, fold } = require('../detective-v2/history');

function blindPacket(card, memory) {
  const packet = build({ race: card.race, record: card.record, startsOf: (horse) => card.starts[horse.number] || [], memory });
  const leaks = leaksOf(packet, card);
  if (leaks.length) throw new Error(`Kör maske delindi: ${leaks.join(', ')}`);
  return packet;
}

// Paketteki bilinmeyen alanlar ve kartın adları/tarihi.
function leaksOf(packet, card) {
  const leaks = [];
  if (JSON.stringify(clean(packet)) !== JSON.stringify(packet)) leaks.push('beyaz liste dışı alan');
  const body = JSON.stringify(packet);
  if (body.includes(card.date)) leaks.push('tarih');
  const text = ` ${fold(body)} `;
  for (const horse of card.race.horses) {
    for (const [field, key] of [['at adı', horseKey(horse.name)], ['jokey', personKey(horse.jockey)], ['antrenör', personKey(horse.trainer)], ['sahip', personKey(horse.owner)]]) {
      // Tek kısa sözcükler (ör. "KUM") paketin kendi diliyle çakışır; iki sözcüklü ya da uzun adlar aranır.
      if ((key.includes(' ') || key.length >= 8) && text.includes(` ${key} `)) leaks.push(`${field}: ${key}`);
    }
  }
  return leaks;
}

module.exports = { blindPacket, leaksOf };
