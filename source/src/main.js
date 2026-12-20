const $ = (id) => document.getElementById(id);

const textEl = $("text");
const countEl = $("count");
const statusBox = $("status");
const statusText = $("statusText");
const bar = $("bar");
const barFill = $("barFill");
const playBtn = $("play");
const stopBtn = $("stop");
const saveBtn = $("save");
const messageEl = $("message");

// ---------- 声とモデルの対応 ----------
// やまと・みお は Hugging Face の chibi-tts、ささやき・おねえさん は同梱した追加モデル（SHA-256で検証）
const MODELS = {
  base: { label: "ふつうの こえ", model: null },
  sasayaki: {
    label: "ささやき",
    model: {
      url: new URL("./models/chibi-tts-sasayaki-int4.gguf", location.href).href,
      sha256: "73204efc916ed1e2465a3ab0ee5671f975235150c3f0b4c24e7620765e309121",
    },
  },
  oneesan: {
    label: "おねえさん",
    model: {
      url: new URL("./models/chibi-tts-oneesan-int4.gguf", location.href).href,
      sha256: "b7e62f7cca89b875d5cdd4d6bb6bb857cc5bbb11abed5bf267f8f3b594f136f2",
    },
  },
};
const VOICE_MODEL = { yamato: "base", mio: "base", sasayaki: "sasayaki", oneesan: "oneesan" };

let voice = "yamato";
let speed = 1;
let busy = false;
let requestId = 0;
let lastAudio = null; // { audio: Float32Array, sampleRate }
let audioCtx = null;
let source = null;

// モデルごとの状態：{ worker, state: "loading" | "ready" | "error", fraction, pending: Map }
const slots = {};

// ---------- 画面の部品 ----------
function setStatus(text, kind = "") {
  statusText.textContent = text;
  statusBox.className = "status" + (kind ? " " + kind : "");
}

function showMessage(text) {
  messageEl.textContent = text;
  messageEl.hidden = !text;
}

function currentSlot() {
  return slots[VOICE_MODEL[voice]];
}

function refreshStatus() {
  const slot = currentSlot();
  if (!hasSimd()) {
    setStatus("この ブラウザでは うごきません。あたらしい Chrome か Safari を つかってください。", "error");
    bar.hidden = true;
  } else if (!slot || slot.state === "loading") {
    const first = VOICE_MODEL[voice] === "base";
    setStatus(first
      ? "こえの データを よみこみ ちゅう…（さいしょの 1かいだけ 時間が かかります）"
      : "この こえの データを よみこみ ちゅう…");
    bar.hidden = false;
    barFill.style.width = Math.round((slot?.fraction ?? 0) * 100) + "%";
  } else if (slot.state === "error") {
    setStatus("こえの データを よみこめませんでした。ネットワークを かくにんして、ページを よみなおしてください。", "error");
    bar.hidden = true;
  } else {
    setStatus("じゅんび できました。「よみあげ」を おしてください。", "ready");
    bar.hidden = true;
  }
  updateButtons();
}

function updateButtons() {
  playBtn.disabled = currentSlot()?.state !== "ready" || busy;
  stopBtn.disabled = !source;
  saveBtn.disabled = !lastAudio;
}

function updateCount() {
  countEl.textContent = String([...textEl.value].length);
}
textEl.addEventListener("input", updateCount);
updateCount();

document.querySelectorAll(".chip").forEach((chip) => {
  chip.addEventListener("click", () => {
    textEl.value = chip.dataset.text;
    updateCount();
  });
});

function bindSegment(attr, onChange) {
  const buttons = [...document.querySelectorAll(`.seg-btn[data-${attr}]`)];
  buttons.forEach((button) => {
    button.addEventListener("click", () => {
      buttons.forEach((b) => {
        const on = b === button;
        b.classList.toggle("on", on);
        b.setAttribute("aria-checked", String(on));
      });
      onChange(button.dataset[attr]);
    });
  });
}
bindSegment("voice", (value) => {
  voice = value;
  showMessage("");
  ensureModel(VOICE_MODEL[value]);
  refreshStatus();
});
bindSegment("speed", (value) => { speed = Number(value); });

// ---------- WebAssembly SIMD が使えるか ----------
function hasSimd() {
  try {
    return WebAssembly.validate(new Uint8Array([
      0, 97, 115, 109, 1, 0, 0, 0, 1, 5, 1, 96, 0, 1, 123, 3, 2, 1, 0, 10, 10, 1, 8, 0, 65, 0, 253, 15, 253, 98, 11,
    ]));
  } catch {
    return false;
  }
}

// ---------- 音声を作るWorker（モデルごとに1つ、必要になったときに作る） ----------
function ensureModel(key) {
  if (slots[key] || !hasSimd()) return;
  const slot = { worker: null, state: "loading", fraction: 0, pending: new Map() };
  slots[key] = slot;
  const worker = new Worker(new URL("./tts.worker.js", import.meta.url), { type: "module" });
  slot.worker = worker;
  worker.onmessage = (event) => onWorkerMessage(key, event.data);
  worker.onerror = (event) => {
    console.error(event);
    slot.state = "error";
    refreshStatus();
  };
  worker.postMessage({ type: "init", model: MODELS[key].model });
}

function onWorkerMessage(key, msg) {
  const slot = slots[key];
  switch (msg.type) {
    case "progress":
      slot.fraction = msg.fraction;
      if (currentSlot() === slot) barFill.style.width = Math.round(msg.fraction * 100) + "%";
      break;
    case "ready":
      slot.state = "ready";
      refreshStatus();
      break;
    case "init-error":
      console.error(msg.message);
      slot.state = "error";
      refreshStatus();
      break;
    case "audio": {
      const done = slot.pending.get(msg.id);
      slot.pending.delete(msg.id);
      done?.resolve({ audio: msg.audio, sampleRate: msg.sampleRate });
      break;
    }
    case "speak-error": {
      const done = slot.pending.get(msg.id);
      slot.pending.delete(msg.id);
      done?.reject(new Error(msg.message));
      break;
    }
  }
}

function synthesize(text) {
  const slot = currentSlot();
  return new Promise((resolve, reject) => {
    const id = ++requestId;
    slot.pending.set(id, { resolve, reject });
    slot.worker.postMessage({ type: "speak", id, text, voice, speed });
  });
}

// ---------- 再生 ----------
function prepareAudio() {
  // iOSでは、ボタンを押したときに AudioContext を作る・再開する必要がある
  if (!audioCtx) {
    const Ctx = window.AudioContext || window.webkitAudioContext;
    audioCtx = new Ctx();
  }
  if (audioCtx.state === "suspended") audioCtx.resume();
}

function stopPlayback() {
  if (source) {
    const s = source;
    source = null;
    s.onended = null;
    try { s.stop(); } catch { /* すでに止まっている */ }
  }
  updateButtons();
}

function play({ audio, sampleRate }) {
  prepareAudio();
  const buffer = audioCtx.createBuffer(1, audio.length, sampleRate);
  buffer.copyToChannel(audio, 0);
  const node = audioCtx.createBufferSource();
  node.buffer = buffer;
  node.connect(audioCtx.destination);
  node.onended = () => {
    if (source === node) source = null;
    updateButtons();
  };
  source = node;
  node.start();
  updateButtons();
}

playBtn.addEventListener("click", async () => {
  const text = textEl.value.trim();
  showMessage("");
  if (!text) {
    showMessage("ぶんしょうを いれてください。");
    return;
  }
  prepareAudio(); // 先に用意しておく（あとで音が出ないことを防ぐ）

  stopPlayback();
  busy = true;
  playBtn.textContent = "つくっています…";
  updateButtons();
  try {
    const result = await synthesize(text);
    lastAudio = result;
    play(result);
  } catch (error) {
    console.error(error);
    if (String(error.message).includes("Japanese")) {
      showMessage("にほんごの ぶんしょうを いれてください。（ひらがな・カタカナ・かんじ）");
    } else {
      showMessage("うまく よみあげられませんでした。ぶんしょうを かえて、もういちど ためしてください。");
    }
  } finally {
    busy = false;
    playBtn.textContent = "▶ よみあげ";
    updateButtons();
  }
});

stopBtn.addEventListener("click", stopPlayback);

// ---------- WAV保存 ----------
function toWav({ audio, sampleRate }) {
  const bytes = new ArrayBuffer(44 + audio.length * 2);
  const view = new DataView(bytes);
  const write = (offset, text) => [...text].forEach((c, i) => view.setUint8(offset + i, c.charCodeAt(0)));
  write(0, "RIFF");
  view.setUint32(4, 36 + audio.length * 2, true);
  write(8, "WAVE");
  write(12, "fmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  write(36, "data");
  view.setUint32(40, audio.length * 2, true);
  for (let i = 0; i < audio.length; i++) {
    const v = Math.max(-1, Math.min(1, audio[i]));
    view.setInt16(44 + i * 2, v < 0 ? v * 0x8000 : v * 0x7fff, true);
  }
  return new Blob([bytes], { type: "audio/wav" });
}

saveBtn.addEventListener("click", () => {
  if (!lastAudio) return;
  const url = URL.createObjectURL(toWav(lastAudio));
  const a = document.createElement("a");
  a.href = url;
  a.download = "yomiage.wav";
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
});

ensureModel("base");
refreshStatus();
