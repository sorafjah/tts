// 音声を作る処理は、画面が固まらないように Web Worker の中で行う
import { load } from "chibi-runtime/tts";

// 声と読みのデータは、このサイトの models/ に同梱したものを使う（chibi-runtime が SHA-256 で確かめる）
const BASE = new URL(/* @vite-ignore */ "../models/", self.location.href).href;

let speaker = null;

function toHex(buffer) {
  return [...new Uint8Array(buffer)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

// 同梱モデルを読み込む。壊れていたり、すりかわっていたりしないか SHA-256 で確かめてから使う
async function fetchVerified(url, sha256) {
  const response = await fetch(url);
  if (!response.ok || !response.body) throw new Error(`${url}: ${response.status}`);
  const total = Number(response.headers.get("Content-Length")) || 0;
  const reader = response.body.getReader();
  const chunks = [];
  let received = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
    received += value.length;
    if (total) self.postMessage({ type: "progress", fraction: received / total });
  }
  const bytes = new Uint8Array(received);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.length;
  }
  const actual = toHex(await crypto.subtle.digest("SHA-256", bytes));
  if (actual !== sha256) throw new Error(`${url}: SHA-256 が一致しません`);
  return bytes;
}

async function init(model) {
  try {
    const progress = (fraction) => self.postMessage({ type: "progress", fraction });
    if (model) {
      const bytes = await fetchVerified(model.url, model.sha256);
      speaker = await load(bytes, { base: BASE });
    } else {
      speaker = await load("chibi-tts", { base: BASE, progress });
    }
    self.postMessage({ type: "ready", voices: speaker.voices });
  } catch (error) {
    self.postMessage({ type: "init-error", message: String(error?.message ?? error) });
  }
}

self.onmessage = (event) => {
  const msg = event.data;
  if (msg.type === "init") {
    init(msg.model);
  } else if (msg.type === "speak") {
    try {
      const { audio, sampleRate } = speaker.speak(msg.text, { voice: msg.voice, speed: msg.speed });
      self.postMessage({ type: "audio", id: msg.id, audio, sampleRate }, [audio.buffer]);
    } catch (error) {
      self.postMessage({ type: "speak-error", id: msg.id, message: String(error?.message ?? error) });
    }
  }
};
