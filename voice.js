"use strict";

const voiceToggle = byId("voice-toggle");
const voiceStatus = byId("voice-status");
const voiceRoll = byId("roll");
const persianNumbers = [
  "", "یک", "دو", "سه", "چهار", "پنج", "شش", "هفت", "هشت", "نه", "ده",
  "یازده", "دوازده", "سیزده", "چهارده", "پانزده", "شانزده", "هفده",
  "هجده", "نوزده", "بیست", "بیست و یک", "بیست و دو", "بیست و سه", "بیست و چهار"
];
let voiceSession = null;
let voiceStarting = false;

function voiceNumber(transcript) {
  const text = transcript.normalize("NFKC")
    .replace(/[\u064b-\u065f]/g, "")
    .replace(/ي/g, "ی")
    .replace(/ك/g, "ک")
    .replace(/[۰-۹]/g, digit => String(digit.charCodeAt(0) - 0x06f0))
    .replace(/[٠-٩]/g, digit => String(digit.charCodeAt(0) - 0x0660))
    .replace(/[\u200c\u200d]/g, " ")
    .replace(/[.,،!؟?؛:]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  const match = /^تاس\s*(?:شماره\s+)?(\d+|[آ-ی ]+)$/.exec(text);
  if (!match) return null;
  const value = /^\d+$/.test(match[1]) ? Number(match[1])
    : persianNumbers.indexOf(match[1] === "یه" ? "یک" : match[1]);
  return value >= 1 && value <= 24 ? value : null;
}

function voiceMessage(message) {
  voiceStatus.hidden = false;
  if (voiceStatus.textContent !== message) voiceStatus.textContent = message;
}

function canSpeakRoll() {
  return byId("victory").hidden && !game.busy && !voiceRoll.disabled;
}

function syncVoice(session = voiceSession) {
  if (!session || voiceSession !== session) return;
  if (!canSpeakRoll()) {
    voiceMessage(byId("victory").hidden
      ? "فرمان صوتی بعد از پایان حرکت آماده می‌شود."
      : "برای فرمان صوتی بعدی، دور تازه را شروع کن.");
    return;
  }
  voiceMessage(session.receivingAudio
    ? `نوبت ${name(game.turn)} است. بگو «تاس ${persianNumbers[game.turn + 1]}».`
    : "در حال آماده‌کردن شنود میکروفون…");
  if (session.listening || session.retry) return;
  if (session.track.readyState !== "live") {
    stopVoice("اتصال میکروفون قطع شد. دوباره «فعال کردن صوت» را بزن.");
    return;
  }
  session.listening = true;
  session.used = false;
  session.speechAllowed = true;
  try { session.recognition.start(session.track); }
  catch { stopVoice("فرمان صوتی متوقف شد. می‌توانی دوباره فعالش کنی."); }
}

function stopVoice(message) {
  const session = voiceSession;
  voiceSession = null;
  if (session) {
    clearTimeout(session.retry);
    try { if (session.listening) session.recognition.abort(); }
    finally { session.stream.getTracks().forEach(track => track.stop()); }
  }
  voiceToggle.textContent = "فعال کردن صوت";
  voiceToggle.setAttribute("aria-pressed", "false");
  voiceMessage(message);
}

async function localPersian(Speech) {
  if (!Speech.available) return false;
  const options = { langs: ["fa-IR"], processLocally: true };
  const status = await Speech.available(options);
  if (status === "available") return true;
  if (status === "downloadable" && Speech.install) return Speech.install(options);
  return false;
}

async function toggleVoice() {
  if (voiceSession) {
    stopVoice("فرمان صوتی خاموش شد.");
    return;
  }
  if (voiceStarting) return;
  const Speech = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (!Speech) {
    voiceMessage("این مرورگر تشخیص گفتار ندارد. دکمهٔ تاس همچنان در دسترس است.");
    return;
  }
  enableAudio();
  voiceStarting = true;
  voiceToggle.disabled = true;
  voiceMessage("در حال آماده‌کردن میکروفون…");
  try {
    let local = false;
    try { local = await localPersian(Speech); } catch { /* Local support varies by browser. */ }
    if (!local && !window.confirm("تشخیص آفلاین فارسی در این مرورگر آماده نیست. تشخیص اینترنتی مرورگر را فعال کنیم؟ صدا ممکن است برای پردازش به سرویس مرورگر فرستاده شود.")) {
      voiceMessage("فرمان صوتی روشن نشد. برای بازی می‌توانی از دکمهٔ تاس استفاده کنی.");
      return;
    }

    const recognition = new Speech();
    recognition.lang = "fa-IR";
    if (local) recognition.processLocally = true;
    recognition.continuous = false;
    recognition.interimResults = false;
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    const [track] = stream.getAudioTracks();
    if (!track) {
      stream.getTracks().forEach(item => item.stop());
      throw new Error("Missing microphone track");
    }
    const session = {
      recognition, stream, track, listening: false, receivingAudio: false,
      used: false, speechAllowed: true, retry: 0
    };
    voiceSession = session;
    track.addEventListener("ended", () => {
      if (voiceSession === session) stopVoice("اتصال میکروفون قطع شد. دوباره «فعال کردن صوت» را بزن.");
    });
    recognition.onaudiostart = () => {
      if (voiceSession !== session) return;
      session.receivingAudio = true;
      syncVoice(session);
    };
    recognition.onspeechstart = () => {
      if (voiceSession === session) session.speechAllowed = canSpeakRoll();
    };
    recognition.onresult = event => {
      if (voiceSession !== session || session.used || !session.speechAllowed || !canSpeakRoll()) return;
      for (let i = event.resultIndex; i < event.results.length; i++) {
        if (!event.results[i].isFinal) continue;
        session.used = true;
        const player = voiceNumber(event.results[i][0].transcript);
        if (player === game.turn + 1) {
          voiceRoll.click();
          syncVoice(session);
        } else {
          const expected = `«تاس ${persianNumbers[game.turn + 1]}»`;
          voiceMessage(player === null
            ? `فرمان تشخیص داده نشد. بگو ${expected}.`
            : `این شماره نوبتش نیست. بگو ${expected}.`);
        }
        break;
      }
    };
    recognition.onerror = event => {
      if (voiceSession !== session || event.error === "no-speech") return;
      const message = event.error === "not-allowed"
        ? "اجازهٔ میکروفون داده نشد."
        : "تشخیص گفتار قطع شد. می‌توانی دوباره فعالش کنی.";
      stopVoice(message);
    };
    recognition.onend = () => {
      if (voiceSession !== session) return;
      session.listening = false;
      session.receivingAudio = false;
      session.retry = setTimeout(() => {
        session.retry = 0;
        syncVoice(session);
      }, 160);
    };
    voiceToggle.textContent = "خاموش کردن صوت";
    voiceToggle.setAttribute("aria-pressed", "true");
    syncVoice(session);
  } catch (error) {
    stopVoice(error.name === "NotAllowedError"
      ? "کروم اجازهٔ استفاده از میکروفون را نداد."
      : "میکروفون یا سرویس تشخیص گفتار راه‌اندازی نشد.");
  } finally {
    voiceStarting = false;
    voiceToggle.disabled = false;
  }
}

voiceToggle.addEventListener("click", toggleVoice);
const voiceTurns = new MutationObserver(() => syncVoice());
voiceTurns.observe(voiceRoll, { attributes: true, attributeFilter: ["disabled"] });
