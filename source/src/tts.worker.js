// 音声を作る処理は、画面が固まらないように Web Worker の中で行う
import { load } from "chibi-runtime/tts";

let speaker = null;

async function init() {
  try {
    speaker = await load("chibi-tts", {
      progress: (fraction) => self.postMessage({ type: "progress", fraction }),
    });
    self.postMessage({ type: "ready", voices: speaker.voices });
  } catch (error) {
    self.postMessage({ type: "init-error", message: String(error?.message ?? error) });
  }
}

self.onmessage = (event) => {
  const msg = event.data;
  if (msg.type === "init") {
    init();
  } else if (msg.type === "speak") {
    try {
      const { audio, sampleRate } = speaker.speak(msg.text, { voice: msg.voice, speed: msg.speed });
      self.postMessage({ type: "audio", id: msg.id, audio, sampleRate }, [audio.buffer]);
    } catch (error) {
      self.postMessage({ type: "speak-error", id: msg.id, message: String(error?.message ?? error) });
    }
  }
};
