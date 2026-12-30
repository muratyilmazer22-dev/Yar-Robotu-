const parser = require('../parser');
const resultIdentity = require('../lib/result-identity-guard');
const resultFormats = require('../lib/result-format-adapter');

const MAX_IMAGE_BYTES = 3 * 1024 * 1024;
const RATE_LIMIT_WINDOW_MS = 5 * 60 * 1000;
const RATE_LIMIT_MAX = 5;
const requestsByIp = new Map();

function hasValidImageSignature(buffer, mimeType) {
  if (mimeType === "image/jpeg") return buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff;
  if (mimeType === "image/png") return buffer.length >= 8 && buffer.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]));
  if (mimeType === "image/webp") return buffer.length >= 12 && buffer.toString("ascii", 0, 4) === "RIFF" && buffer.toString("ascii", 8, 12) === "WEBP";
  return false;
}

function clientIp(headers = {}, socket) {
  const forwarded = String(headers["x-real-ip"] || headers["x-forwarded-for"] || "").split(",")[0].trim();
  return forwarded || socket?.remoteAddress || "unknown";
}

function validateRecognizedText(text, mode) {
  if (!text) return "empty";
  if (mode === "result" && text !== "[NO_RACE_RESULTS]") {
    let parsed = [];
    try {
      parsed = parser.parseRaces(text, { resultContext: true });
    } catch {
      parsed = [];
    }
    // Sayfanın karşılaştırma yolu da okuyucu bulamazsa bu adaptöre döner; sunucu daha dar davranıp okunabilen metni reddetmesin.
    if (!parsed.some((race) => race.horses.some((horse) => Number(horse.rank) > 0))) parsed = resultFormats.recover(text).races;
    const hasResultOrder = parsed.some((race) => race.horses.some((horse) => Number(horse.rank) > 0));
    if (!hasResultOrder) return "no-result-order";
    // v322.0 — OCR kimlik denetimi: mükerrer at numarası / boş koşu sunucuda da reddedilir.
    const identity = resultIdentity.verify({ parsedRaces: parsed });
    if (!identity.ok) return "identity-conflict";
  }
  if (mode === "notes" && text === "[NO_EXPERT_NOTES]") return "no-notes";
  return null;
}

function isRateLimited(ip, now = Date.now()) {
  for (const [key, entry] of requestsByIp) {
    if (entry.resetAt <= now) requestsByIp.delete(key);
  }
  const current = requestsByIp.get(ip);
  if (!current || current.resetAt <= now) {
    requestsByIp.set(ip, { count: 1, resetAt: now + RATE_LIMIT_WINDOW_MS });
    return false;
  }
  if (current.count >= RATE_LIMIT_MAX) return true;
  current.count += 1;
  return false;
}

const DIRECT_GEMINI_MODEL = "gemini-3-flash-preview";
// Vercel bu işlevi 30. saniyede keser (vercel.json); süre ondan önce biter ki istemci boş yanıt
// yerine anlamlı hata alsın.
const MODEL_TIMEOUT_MS = 25_000;

// Google AI Studio (direct Gemini API) is the preferred bridge when a key is configured. The
// Vercel AI Gateway path stays as the fallback so the adapter works in either deployment.
async function generateWithGeminiKey(apiKey, prompt, mimeType, buffer) {
  const response = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${DIRECT_GEMINI_MODEL}:generateContent`, {
    method: "POST",
    // Anahtar adreste taşınmaz: adresler hata mesajına ve ara sunucu günlüklerine düşer.
    headers: { "Content-Type": "application/json", "x-goog-api-key": apiKey },
    signal: AbortSignal.timeout(MODEL_TIMEOUT_MS),
    body: JSON.stringify({
      contents: [{ parts: [
        { text: prompt },
        { inline_data: { mime_type: mimeType, data: buffer.toString("base64") } }
      ] }],
      generationConfig: { maxOutputTokens: 2500, thinkingConfig: { thinkingBudget: 0 } }
    })
  });
  if (!response.ok) {
    const detail = await response.text().catch(() => "");
    throw new Error(`Gemini HTTP ${response.status}${detail ? `: ${detail.slice(0, 200)}` : ""}`);
  }
  const payload = await response.json();
  const parts = payload?.candidates?.[0]?.content?.parts || [];
  return parts.map((part) => (typeof part?.text === "string" ? part.text : "")).join("").trim();
}

async function generateRecognition(prompt, mimeType, buffer) {
  const directKey = String(process.env.GOOGLE_API_KEY || process.env.GEMINI_API_KEY || "").trim();
  if (directKey) return generateWithGeminiKey(directKey, prompt, mimeType, buffer);
  const { generateText } = await import("ai");
  const { text } = await generateText({
    model: "google/gemini-3-flash",
    maxOutputTokens: 2500,
    abortSignal: AbortSignal.timeout(MODEL_TIMEOUT_MS),
    messages: [{
      role: "user",
      content: [
        { type: "text", text: prompt },
        { type: "file", mediaType: mimeType, data: new Uint8Array(buffer) }
      ]
    }]
  });
  return text;
}

module.exports = async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("X-Content-Type-Options", "nosniff");
  if (req.method !== "POST") {
    res.setHeader("Allow", "POST");
    return res.status(405).json({ error: "Yalnızca POST isteği kabul edilir." });
  }
  if (!req.headers?.["content-type"]?.toLowerCase().includes("application/json")) {
    return res.status(415).json({ error: "İstek JSON biçiminde olmalıdır." });
  }
  const mode = req.body?.mode || "result";
  if (!['result', 'notes', 'memory'].includes(mode)) {
    return res.status(400).json({ error: "Görsel okuma türü geçersiz." });
  }

  const match = /^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/]+={0,2})$/.exec(req.body?.image || "");
  if (!match || match[2].length % 4 !== 0 || match[2].length > Math.ceil(MAX_IMAGE_BYTES / 3) * 4) {
    return res.status(400).json({ error: "Yalnızca 3 MB’a kadar JPG, PNG veya WebP görsel gönderilebilir." });
  }

  const imageBuffer = Buffer.from(match[2], "base64");
  if (imageBuffer.length > MAX_IMAGE_BYTES || !hasValidImageSignature(imageBuffer, match[1])) {
    return res.status(400).json({ error: "Görsel biçimi doğrulanamadı veya dosya sınırı aşıldı." });
  }

  const ip = clientIp(req.headers, req.socket);
  if (isRateLimited(ip)) {
    return res.status(429).json({ error: "Görsel okuma sınırına ulaşıldı. Birkaç dakika sonra tekrar deneyin." });
  }

  try {
    const prompt = mode === "notes"
              ? "Bu görsel bir at yarışı gazetesi veya uzman tahmin notu olabilir. Yalnızca görüntüde açıkça basılı olan tahmin/not metnini aynen aktar; koşu numarası, at numarası/adı ve Banko, Favori, Plase, Rakip, Sürpriz gibi etiketleri koru. Sıra, derece veya resmi yarış sonucu bilgilerini tahmin diye yorumlama; tahmin veya eksik bilgi üretme. Okunamayan bölümü 'OKUNAMADI' yaz. Görselde uzman tahmini/notu yoksa tek başına [NO_EXPERT_NOTES] döndür. Markdown, tablo kod çiti veya açıklama ekleme."
              : mode === "memory"
                ? "Görselde bulunan tüm okunabilir metni, başlıkları, tablo satırlarını ve sayısal değerleri mümkün olduğunca aynen aktar. At yarışı notu, NotebookLM özeti, galop/sprint derecesi, soy kütüğü veya at analizi olabilir. İçeriği özetleme, yorumlama, sınıflandırma ya da eksik bilgi üretme; özgün sıralamayı ve birimleri koru. Okunamayan bölümü [OKUNAMADI] olarak belirt. Görselde metin yoksa kısa bir uyarı döndür. Markdown kod çiti veya ek açıklama ekleme."
                : "Bu görselde yalnızca gerçek at yarışı sonuç tablosunu çıkar. Tarayıcı çerçevesini, adres çubuğunu, site başlığını, TJK gezinme menülerini, butonları, sekmeleri, sayfa altlığını, reklamları ve tablo dışındaki arayüz metinlerini tamamen yok say. Her yarış için görünen koşu numarası, at numarası/adı, bitiriş sırası ve dereceyi özgün sırada aktar; tahmin veya eksik veri üretme. OCR çıktısı yalnızca sonuç tablosu satırlarını içermeli; tablo görünmüyorsa ya da okunamıyorsa tek başına [NO_RACE_RESULTS] döndür. Sonuç sırasını açıkça göstermeyen sayıları bitiriş sırası diye yorumlama. Markdown kod çiti veya ek açıklama ekleme.";
    const text = await generateRecognition(prompt, match[1], imageBuffer);
    const recognizedText = String(text || "").trim();
    if (!recognizedText) return res.status(422).json({ error: "Görselden metin okunamadı. Daha net bir görüntü seçin." });
    const validation = validateRecognizedText(recognizedText, mode);
    if (validation === "no-result-order") {
      return res.status(422).json({ error: "OCR çıktısında doğrulanabilir at sırası bulunamadı; metin kutusu değiştirilmedi. Sonuç tablosunu kırpıp tekrar deneyin." });
    }
    if (validation === "identity-conflict") {
      return res.status(422).json({ error: "OCR çıktısında mükerrer veya eksik at satırı var; kimlik doğrulanamadı ve metin kutusu değiştirilmedi. Görseli kırpıp tekrar deneyin." });
    }
    if (validation === "no-notes") {
      return res.status(422).json({ error: "Görselde okunabilir uzman tahmini bulunamadı. Sonuç tablosuysa Sonuçları doğrula bölümünü kullanın." });
    }
    return res.status(200).json({ text: recognizedText.slice(0, 50000) });
  } catch (error) {
    console.error("[result-image-ocr] Model request failed", {
      name: error instanceof Error ? error.name : "UnknownError",
      message: error instanceof Error ? error.message : "Unknown model error",
      status: Number.isInteger(error?.status) ? error.status : undefined,
      statusCode: Number.isInteger(error?.statusCode) ? error.statusCode : undefined
    });
    return res.status(502).json({ error: "Görsel şu an okunamadı. Biraz sonra yeniden deneyin." });
  }
};
module.exports.clientIp = clientIp;
module.exports.validateRecognizedText = validateRecognizedText;
