// DEDEKTİF GÖZLEM & AI LABORATUVARI — EKRAN. Yalnız okur: son analizi, arşivi ve hazır raporları gösterir.
// Sekme açılınca çalışır; puanı, sırayı, kuponu ve kayıtlı hafızayı değiştirmez. Hata yalnız bu paneli etkiler.
(function (root) {
  const PANEL = 'panel-laboratuvar';
  const document = root.document;
  if (!document) return;
  const byId = (id) => document.getElementById(id);
  const list = (value) => (Array.isArray(value) ? value : []);
  const escape = (value) => String(value ?? '').replace(/[&<>"']/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char]));
  const amount = (value) => Number(value).toLocaleString('tr-TR', { maximumFractionDigits: 1 });
  const chance = (value) => (value < 0.001 ? '<0,001' : Number(value).toLocaleString('tr-TR', { maximumFractionDigits: 3 }));
  const day = (value) => String(value || '').slice(0, 10).split('-').reverse().join('.');
  const table = (head, rows) => `<div class="analysis-table-wrap"><table class="analysis-table"><thead><tr>${head.map((cell) => `<th>${cell}</th>`).join('')}</tr></thead><tbody>${rows.map((row) => `<tr>${row.map((cell) => `<td>${cell}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`;
  const RISK = { dusuk: 'düşük', orta: 'orta', yuksek: 'yüksek' };
  const CLOUD = {
    no_api_key: 'Sunucuda API anahtarı yok. Yerel Beyin yorumları geçerli.', login_required: 'Bulut modeli için hesabınızla giriş yapın.',
    offline: 'Sunucuya ulaşılamadı.'
  };
  const MEMBER = {
    quota: 'günlük kotasını doldurdu', hourly_limit: 'saatlik sınırına ulaştı', auth_error: 'API anahtarı kabul edilmedi', rate_limited: 'hız sınırına takıldı', model_not_found: 'bu model bu anahtara açık değil', timeout: 'süresinde yanıt vermedi',
    refusal: 'bu koşuyu yorumlamadı', invalid_answer: 'cevabı doğrulamadan geçmedi', max_tokens: 'cevabı yarım kaldı', network_error: 'sunucusuna ulaşılamadı', provider_error: 'sunucusu hata verdi'
  };
  const memberText = (member) => `${member.label} ${MEMBER[member.reason] || 'yanıt veremedi'}`;

  // ------------------------------------------------------------ güncel bülten
  // script.js'in canlı değişkenleri yalnız çağrı anında OKUNUR.
  function live() {
    return {
      analysis: typeof lastAnalysis === 'undefined' ? [] : list(lastAnalysis),
      rows: typeof detectiveRows === 'undefined' ? [] : list(detectiveRows),
      records: typeof state === 'undefined' ? [] : list(state?.detective?.races),
      archive: typeof state === 'undefined' ? [] : list(state?.raceArchive),
      coupons: typeof lastCoupons === 'undefined' ? [] : Object.values(lastCoupons || {}).filter((coupon) => coupon && !coupon.error && coupon.picks?.length === 6),
      account: typeof firebaseAccount === 'undefined' ? null : firebaseAccount
    };
  }
  const breathe = () => new Promise((resolve) => setTimeout(resolve, 0));
  let historyCache = { rows: null, date: '', value: null };
  async function historyFor(rows, date) {
    if (historyCache.rows === rows && historyCache.date === date) return historyCache.value;
    const value = root.RaceDetectiveV2History.create();
    const before = root.RaceDetectiveBot.historyRows(rows, date);
    for (let index = 0; index < before.length; index += 1) { root.RaceDetectiveV2History.addRow(value, before[index]); if (index % 150 === 149) await breathe(); }
    historyCache = { rows, date, value };
    return value;
  }

  // Son okunan kart: Dedektif kaydının tarihi ve okuma saati + ekrandaki puan sırası.
  async function currentCard() {
    const { analysis, rows, records } = live();
    if (!analysis.length) return { reason: 'Henüz analiz yok. Bülten sekmesinde bir program okutun.' };
    const latest = records.reduce((last, record) => (!last || record.at > last.at ? record : last), null);
    const own = latest ? records.filter((record) => record.at === latest.at && record.c === latest.c && record.d === latest.d) : [];
    const races = analysis.filter((race) => own.some((record) => record.n === Number(race.no) && race.horses.some((horse) => Number(horse.number) === record.h[0][0] && horse.name === record.h[0][1])));
    if (!races.length) return { reason: 'Bu kart izlenmiyor: Dedektif Robot kapalı, kayıt henüz yazılmadı ya da koşular başlamış.' };
    const history = await historyFor(rows, latest.d);
    const observed = root.RaceDetectiveV2.observe({ card: { date: latest.d, city: latest.c, foreign: latest.f === 1 || latest.f === true, at: latest.at, races }, history, previous: own, order: Object.fromEntries(races.map((race) => [Number(race.no), race.horses.map((horse) => Number(horse.number))])) });
    const legs = [];
    for (const record of observed) {
      const race = races.find((item) => Number(item.no) === record.n);
      const packet = root.AiStrategistPacket.build({ race, record, startsOf: (horse) => root.RaceDetectiveV2History.startsOf(history, horse.name) });
      if (packet.horses.length > 1) legs.push({ record, packet, ...root.AiLocalBrain.interpret(packet), ...copyVote(packet) });
      await breathe();
    }
    return { date: latest.d, city: latest.c, foreign: Boolean(latest.f), legs };
  }

  // Gemini sorulmadıysa ya da kotası bittiyse oyunu, cevaplarından damıtılan yerel kopya kullanır (gemini-copy.js).
  function copyVote(packet) {
    if (!root.AiGeminiCopy) return {};
    const { answer, detail } = root.AiLocalBrain.interpret(packet, { weights: root.AiGeminiCopy.weights });
    return detail.win ? { votes: [{ triple: answer.triple, hidden: answer.hidden?.number ?? null }], voter: 'Gemini yerel kopyası' } : {};
  }

  const names = (record) => new Map(record.h.map((row) => [row[0], row[1]]));
  const system = (record) => [...record.h].filter((row) => row[4] !== null).sort((a, b) => a[4] - b[4]).slice(0, 3).map((row) => row[0]);
  function adviceMarkup(leg, answer, source) {
    const known = names(leg.record);
    const horse = (number) => `<strong>${number}</strong> ${escape(known.get(number) || '')}`;
    const same = [...answer.triple].sort().join() === system(leg.record).sort().join();
    return `<p><strong>Koşu senaryosu.</strong> ${escape(answer.scenario)}</p>
      <p><strong>İlk 3 risk analizi.</strong></p><ul>${answer.top3.map((row) => `<li>${horse(row.number)} · risk ${RISK[row.risk]}: ${escape(row.reason)}</li>`).join('')}</ul>
      <p><strong>4-6. sıradan gizli aday.</strong> ${answer.hidden ? `${horse(answer.hidden.number)}: ${escape(answer.hidden.reason)}` : 'Bu koşuda 4-6. sırada at yok.'}</p>
      <p><strong>Sistem ${system(leg.record).join(' - ')} → ${source} ${answer.triple.join(' - ')}${same ? ' (aynı atlar)' : ''}.</strong> ${escape(answer.tripleReason)}</p>`;
  }
  const cloudMarkup = (leg) => list(leg.cloud).map((member) => (member.ok ? `<h3>${escape(member.label)} · ${escape(member.model)}</h3>${adviceMarkup(leg, member.answer, escape(member.label))}` : `<p class="hint">${escape(memberText(member))}; bu koşuda ${leg.voter ? 'yerel kopyası oy kullandı' : 'oy kullanmadı'}.</p>`)).join('');
  function legMarkup(leg, index) {
    const known = names(leg.record);
    const signals = leg.packet.horses.filter((horse) => horse.signals.length).map((horse) => `<li><strong>${horse.number}</strong> ${escape(known.get(horse.number))} <small>(puanda ${horse.rank}.)</small>: ${horse.signals.map((signal) => `${signal.tone === 'risk' ? '▼' : '▲'} ${escape(signal.label)}${signal.note ? ` <small>${escape(signal.note)}</small>` : ''}`).join(' · ')}</li>`);
    const changed = leg.answer.triple.some((number) => !system(leg.record).includes(number));
    return `<details class="analysis-details lab-leg" data-lab-leg="${leg.record.n}"${index === 0 ? ' open' : ''}><summary>${leg.record.n}. koşu · ${leg.answer.triple.join(' - ')}${changed ? ' · kurgu değişti' : ''}</summary>
      ${adviceMarkup(leg, leg.answer, 'Yerel Beyin')}<div data-lab-cloud="${leg.record.n}">${cloudMarkup(leg)}</div>
      <details><summary>Dedektif işaretleri (${signals.length} at)</summary>${signals.length ? `<ul>${signals.join('')}</ul>` : '<p class="hint">İşaret yok.</p>'}<p class="hint">${leg.record.p ? 'Koşu stili geçmiş dereceden tahmindir; TJK koşu içi yer bilgisi yayımlamaz.' : 'Tempo için yeterli derece yok (veri yok).'}</p></details></details>`;
  }

  // Aynı analiz için kart bir kez kurulur; Gemini cevabı kartın ayaklarında durur, sekme yeniden açılınca kaybolmaz.
  let card = null;
  let building = { key: null, value: null };
  function readCard() {
    const { analysis, rows, records } = live();
    const key = [analysis, rows, records];
    if (!building.key?.every((item, index) => item === key[index])) building = { key, value: currentCard() };
    return building.value;
  }
  async function drawCard() {
    const target = byId('labCard');
    target.innerHTML = '<p class="hint">Hesaplanıyor…</p>';
    card = await readCard();
    byId('labCloudButton').disabled = !card.legs?.length;
    if (!card.legs?.length) { target.innerHTML = `<p class="hint">${escape(card.reason || 'Yorumlanacak koşu yok.')}</p>`; return; }
    target.innerHTML = `<p class="sub">${escape(card.city)} · ${day(card.date)} · ${card.legs.length} koşu. Canlı kupona karışmaz.${card.foreign ? ' <strong>Yabancı kart: beyin yalnız yerli arşivde ölçüldü.</strong>' : ''}</p>${card.legs.map(legMarkup).join('')}`;
  }

  // GEMİNİ (gölge). Analiz bitince ve bu sekme açılınca kendiliğinden, düğmeyle elle sorulur. Kart tek istektir.
  // Hiçbir hata analizi etkilemez: cevap gelmezse Yerel Beyin ve Dedektif sürer.
  const LOCAL = 'Yerel Beyin ve Dedektif Robot sürüyor.';
  const AUTO_WAIT = 60;
  const answered = new Map(); // kartın paketleri → sunucu cevabı
  const closed = new Map(); // hesap → bulut neden kapalı
  let asking = null;
  let watching = 0;
  const cloudStatus = (text) => { byId('labCloudStatus').textContent = text; };

  function applyCloud(target, result) {
    const members = list(result.members);
    if (!members.length) { cloudStatus(result.cloud === 'not_allowed' ? `Bu hesap Gemini için açılmamış. Hesap kimliğiniz: ${result.uid}` : `${CLOUD[result.cloud] || 'Gemini yanıt veremedi.'} ${LOCAL}`); return; }
    target.legs.forEach((leg, index) => {
      leg.cloud = list(result.legs?.[index]?.members);
      const voters = leg.cloud.filter((member) => member.ok);
      if (voters.length) { leg.votes = voters.map(({ answer }) => ({ triple: answer.triple, hidden: answer.hidden?.number ?? null })); leg.voter = voters.map((member) => member.label).join(' + '); }
      const slot = target === card && document.querySelector(`[data-lab-cloud="${leg.record.n}"]`);
      if (slot) slot.innerHTML = cloudMarkup(leg);
    });
    const own = (member) => target.legs.flatMap((leg) => leg.cloud.filter((row) => row.id === member.id && row.ok));
    cloudStatus(`${members.map((member) => (member.ok ? `${member.label}: ${own(member).length}/${target.legs.length} koşu yorumlandı${own(member).every((row) => row.saved) ? ' (kayıtlı cevap, istek harcanmadı)' : ''}` : `${memberText(member)}. ${LOCAL.slice(0, -1)}`)).join('. ')}.`);
  }

  async function askCloud({ auto = false } = {}) {
    if (asking) { await asking; if (!auto) return; }
    const target = await readCard();
    if (!target.legs?.length) return;
    const { account } = live();
    if (auto && target.foreign) { cloudStatus('Yabancı kart Gemini\'ye kendiliğinden sorulmaz; konsey yalnız yerli kartta çalışır.'); return; }
    if (auto && !account?.getIdToken) { cloudStatus(`Gemini'ye kendiliğinden sorulması için hesabınızla giriş yapın. ${LOCAL}`); return; }
    if (auto && closed.has(account.uid)) { applyCloud(target, closed.get(account.uid)); return; }
    const packets = target.legs.map((leg) => leg.packet);
    const key = JSON.stringify(packets);
    if (auto && answered.has(key)) { applyCloud(target, answered.get(key)); return; }
    const button = byId('labCloudButton');
    button.disabled = true;
    asking = (async () => {
      cloudStatus('Kart Gemini\'ye soruluyor; bir dakikadan uzun sürebilir.');
      let result;
      try {
        const token = await account?.getIdToken?.();
        result = await (await fetch('/api/ai-strategist', { method: 'POST', headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) }, body: JSON.stringify({ packets, auto }) })).json();
      } catch { result = { cloud: 'offline' }; }
      if (account && ['not_allowed', 'no_api_key'].includes(result.cloud)) closed.set(account.uid, result);
      else answered.set(key, result);
      applyCloud(target, result);
    })();
    try { await asking; } finally { asking = null; button.disabled = !card?.legs?.length; if (xray) await safely(['labVoltronCard'], drawCouncil); }
  }

  // Analiz biter bitmez Dedektif kaydı birkaç saniye sonra yazılır; kart o kayıttan kurulduğu için beklenir.
  async function autoAsk() {
    const turn = watching += 1;
    for (let second = 0; second < AUTO_WAIT && turn === watching; second += 1) {
      const { analysis, records, account } = live();
      if (!enabled() || !analysis.length || !account?.getIdToken) return;
      if (records.some((record) => record.at === analysis[0].predictionCreatedAt)) { await askCloud({ auto: true }); return; }
      await new Promise((resolve) => setTimeout(resolve, 1000));
    }
  }
  const quietly = (work) => work().catch((error) => root.RaceErrorBoundary?.report?.('aiLab', error));

  // Sunucu her üyeyi kısa bir istekle yoklar; anahtarın yalnız var olması "aktif" sayılmaz.
  let membersShown = false;
  async function drawMembers() {
    if (membersShown) return;
    const { members, accountsConfigured } = await load('/api/ai-strategist');
    byId('labMembers').innerHTML = `<strong>Konsey üyeleri.</strong> Dedektif Robot v2: aktif · Yerel Beyin: aktif${list(members).map((member) => ` · ${escape(member.label)} (${escape(member.model)}): ${member.active ? 'aktif' : member.active === null ? 'yoklanmadı' : `<strong>kapalı</strong>, ${escape(MEMBER[member.reason] || 'yanıt vermedi')}`}`).join('')}${list(members).length ? '' : ' · Bulut üyesi yok: sunucuda API anahtarı bulunamadı'}.${root.AiGeminiCopy ? ` · Gemini yerel kopyası: hazır (${amount(root.AiGeminiCopy.races)} cevaptan)` : ''}${list(members).length && !accountsConfigured ? ' Bulut üyelerine soru sorabilecek hesap henüz tanımlanmadı.' : ''}`;
    membersShown = true;
  }

  // ------------------------------------------------------------ Voltron Konseyi (gölge)
  const ui = { table, escape, amount, day, chance };
  let xray = null;
  let duel = null;
  async function drawVoltron() {
    if (xray) return;
    const [report, contest] = await Promise.all([load('/data/voltron-xray.json'), load('/data/voltron-duel.json')]);
    byId('labDuel').innerHTML = root.VoltronPanel.duelMarkup(contest, root.AiGeminiCopy, ui);
    duel = contest;
    byId('labVoltron').innerHTML = root.VoltronPanel.xrayMarkup(report, ui);
    xray = report;
  }
  // Kupon yalnız okunur; öneri hiçbir yere yazılmaz.
  async function drawCouncil() {
    const target = byId('labVoltronCard');
    const { coupons } = live();
    if (!xray || !card?.legs?.length || !coupons.length) { target.innerHTML = '<p class="hint">Konsey, analiz edilmiş bir kupon bekliyor.</p>'; return; }
    if (card.foreign) { target.innerHTML = '<p class="hint">Yabancı kart: konsey çalışmaz, mevcut kurgu geçerlidir.</p>'; return; }
    const memory = { map: xray.domestic.map, evidence: xray.evidence };
    const unified = duel?.status === 'measured' ? { zones: duel.map, evidence: duel.evidence } : null;
    target.innerHTML = coupons.map((coupon) => root.VoltronPanel.couponMarkup({ title: `${coupon.ordinal || 1}. altılı`, legs: card.legs, ...root.VoltronPanel.judgeCoupon(coupon, card.legs, memory, root.RaceDetectiveV2History.fold, unified) }, ui)).join('');
  }

  // ------------------------------------------------------------ hazır raporlar
  async function load(file) { const response = await fetch(file); if (!response.ok) throw new Error(`HTTP ${response.status}`); return response.json(); }
  const armRow = (arm) => [escape(arm.label), `${arm.pools.six}/${arm.pools.pools}`, arm.pools.five, arm.pools.four, `%${amount(arm.legRate)}<br><small>${arm.legHits}/${arm.legs}</small>`, arm.midLost ? `%${amount(arm.captureRate)}<br><small>${arm.midCaught}/${arm.midLost}</small>` : '—'];
  const ARM_HEAD = ['Kurgu (ayakta 3 at)', '6/6', '5/6+', '4/6+', 'Ayak isabeti', '4-6 yakalama'];
  const arms = (set) => table(ARM_HEAD, [set.system, set.ai, set.agf, set.swap].filter(Boolean).map(armRow));
  function blindMarkup({ local, cloud }) {
    const gate = (result) => `<div class="alert ${result.status === 'ready_for_approval' ? 'success' : 'warning'}" data-lab-gate="${result.status}"><strong>Canlı kupon kilidi: KAPALI.</strong> ${escape(result.label)}.${result.checks.length ? `<ul>${result.checks.map((check) => `<li>${check.pass ? '✓' : '✗'} ${escape(check.label)}</li>`).join('')}</ul>` : ''}</div>`;
    return `${gate(local.gate)}
      <p class="sub">${day(local.test.from)} – ${day(local.test.to)} · ${local.test.pools} altılı, ${amount(local.test.legs)} ayak. Beyin her haftayı yalnız önceki haftalardan öğrenerek, sonucu görmeden çözdü.</p>
      ${arms(local.all)}
      <p class="hint">Mevcut sisteme karşı ${local.all.ai.gained} ayak kazandı, ${local.all.ai.given} ayak kaybetti (p=${chance(local.all.ai.p)}). Yalnız AGF'ye bakmaya karşı ${local.versusAgf.gained} kazandı, ${local.versusAgf.given} kaybetti (p=${chance(local.versusAgf.p)})${local.versusAgf.p < 0.05 ? '' : '; piyasadan iyi olduğu kanıtlı değil'}. Tek at olarak verdiği gizli aday, 4-6. sıradan çıkan kazananların %${amount(local.hidden.rate)} kadarını bildi.</p>
      <h3>Sistemin 3/6 ve 4/6 kaldığı günler</h3>${arms(local.lostDays)}
      <p class="hint">Bu günler sistemin yattığı günler olarak seçildi; her farklı kurgu burada olduğundan iyi görünür. Karar yukarıdaki bütün sınavdan verilir.</p>
      <h3>Bulut modeli</h3>${cloud.status === 'measured' ? `<p class="sub">${escape(cloud.model)} · ${day(cloud.test.from)} – ${day(cloud.test.to)}</p>${arms(cloud.all)}${gate(cloud.gate)}` : '<p class="hint">Ölçülmedi: kör sınavın çalıştığı ortamda API anahtarı yok. Uydurma sonuç yazılmaz.</p>'}`;
  }

  function autopsyMarkup(report) {
    const own = (() => {
      const { records, rows, archive } = live();
      const days = new Set(records.map((record) => record.d));
      const winners = root.RaceDetectiveBot.winnersIndex(archive.filter((row) => days.has(row.d)).map(root.RaceMemoryFifo.unpackRow), rows.filter((row) => days.has(String(row.race_date || '').slice(0, 10))));
      return root.RaceDetectiveV2Autopsy.winners46(records, winners);
    })();
    const { bands, races, rate, market } = report.winners46;
    const loss = (count) => { const row = report.pools.coupon.losses[count]; const all = row.top3 + row.mid + row.far; return [`${count}/6`, row.pools, `%${amount((100 * row.top3) / all)}`, `%${amount((100 * row.mid) / all)}`, `%${amount((100 * row.far) / all)}`, row.rescue]; };
    const traits = report.winners46.traits.map((trait) => { const top = trait.groups[0]; const low = trait.groups.at(-1); return [escape(trait.label), `${escape(top.name)} <small>%${amount(top.rate)}</small>`, `${escape(low.name)} <small>%${amount(low.rate)}</small>`]; });
    return `<p class="sub">Arşiv: ${day(report.from)} – ${day(report.to)}, ${amount(races)} yerli koşu. Kazanan puan sıramızda: ilk 3'te ${amount(bands.top3)}, <strong>4-6'da ${amount(bands.mid)} (%${amount(rate)})</strong>, 7 ve gerisinde ${amount(bands.far)}.</p>
      <p class="hint">4-6'dan kazananların ${market.first3} tanesi piyasada ilk 3'teydi, ${market.fourth6} tanesini piyasa da 4-6 görüyordu.</p>
      <h3>300 TL kuponda yatan ayakların nedeni</h3>${table(['Kalan', 'Altılı', "Kazanan ilk 3'teydi, kupona sığmadı", "4-6'dan geldi", '7 ve gerisi', "Yalnız 4-6'lar yazılsa kurtulan"], [3, 4, 5].map(loss))}
      <h3>4-6 sürprizi nerede sık?</h3>${table(['Özellik', 'En sık', 'En seyrek'], traits)}
      <h3>Son altılılar</h3>${table(['Tarih', 'Hipodrom', 'A-B-C', '300 TL kupon', "4-6'dan kaçan"], report.pools.lines.slice(0, 12).map((line) => [day(line.date), `${escape(line.city)} ${line.from}. koşudan`, `${line.abc}/6`, `${line.coupon}/6`, line.mid]))}
      <h3>Kendi bültenleriniz</h3><p class="sub">${own.races ? `Sonucu gelen ${own.races} koşuda kazanan: ilk 3'te ${own.bands.top3}, 4-6'da ${own.bands.mid}, 7 ve gerisinde ${own.bands.far}.` : 'Dedektifin izlediği ve sonucu gelen koşu henüz yok.'}</p>`;
  }

  function signalMarkup(report) {
    const families = root.RaceDetectiveV2.FAMILIES;
    const cell = (row) => (row.horses ? `%${amount(row.rate)}<br><small>${row.wins}/${amount(row.horses)} · beklenen ${amount(row.expected)}</small>` : '<small>veri yok</small>');
    const proven = report.signals.filter((row) => row.allProven || row.midProven);
    return `<p class="sub">${report.signals.length} sinyal. "Beklenen", aynı atların AGF'ye göre kazanması gereken sayıdır. ${proven.length ? `Kanıt eşiğini geçen: ${proven.map((row) => `<strong>${escape(row.label)}</strong> (${row.midProven ? '4-6. sırada' : 'bütün atlarda'})`).join(', ')}. ${report.signals.length} sinyal birden denendiği için bu da kesin sayılmaz.` : 'Hiçbiri kanıt eşiğini geçmedi.'}</p>
      ${Object.entries(families).map(([id, label]) => `<details class="analysis-details"><summary>${escape(label)}</summary>${table(['Sinyal', 'Bütün atlar', 'Puanda 4-6. atlar'], report.signals.filter((row) => row.family === id).map((row) => [`${row.tone === 'risk' ? '▼' : '▲'} ${escape(row.label)}<br><small>${row.races ? `${amount(row.races)} koşuda ölçüldü` : `Ölçülemedi. Gereken: ${escape(row.needs || '—')}`}</small>`, cell(row.all), cell(row.mid)]))}</details>`).join('')}`;
  }

  let reports = null;
  async function drawReports() {
    if (reports) return;
    const [blind, detective] = await Promise.all([load('/data/ai-blind-summary.json'), load('/data/detective-v2-report.json')]);
    byId('labBlind').innerHTML = blindMarkup(blind);
    byId('labAutopsy').innerHTML = autopsyMarkup(detective);
    byId('labSignals').innerHTML = signalMarkup(detective);
    reports = true;
  }

  const enabled = () => root.RaceFeatureFlags?.isEnabled?.('aiLab') !== false;
  async function safely(targets, work) {
    try { await work(); } catch (error) {
      root.RaceErrorBoundary?.report?.('aiLab', error);
      for (const id of targets) byId(id).innerHTML = '<p class="hint">Bu bölüm yüklenemedi; analiz ve kupon etkilenmez. Sekmeyi yeniden açınca tekrar denenir.</p>';
    }
  }
  let busy = false;
  async function open() {
    if (busy) return;
    busy = true;
    try {
      if (!enabled()) { byId('labCard').innerHTML = '<p class="hint">Laboratuvar kapalı.</p>'; return; }
      await safely(['labCard'], drawCard);
      void safely(['labMembers'], drawMembers);
      await safely(['labVoltron', 'labDuel'], drawVoltron);
      await safely(['labVoltronCard'], drawCouncil);
      await safely(['labBlind', 'labAutopsy', 'labSignals'], drawReports);
    } finally { busy = false; }
    if (enabled()) void quietly(() => askCloud({ auto: true }));
  }
  const panel = byId(PANEL);
  if (!panel) return;
  // setTab paneli açınca <details> "toggle" olayı gelir; script.js'e bağlantı gerekmez.
  panel.addEventListener('toggle', (event) => { if (event.target === panel && panel.open) void open(); });
  // Analiz bitince script.js Kurgu sekmesini açar.
  const coupons = byId('panel-kurgu');
  if (coupons && root.MutationObserver) new root.MutationObserver(() => { if (coupons.classList.contains('active')) void quietly(autoAsk); }).observe(coupons, { attributes: true, attributeFilter: ['class'] });
  byId('labCloudButton')?.addEventListener('click', () => void quietly(() => askCloud()));
  root.AiLabPanel = { open, blindMarkup, autopsyMarkup, signalMarkup };
})(typeof window === 'undefined' ? globalThis : window);
