// Voice I/O. Default engine "natural" is fully on-device:
//  - Speech-to-text: Whisper (open source) via transformers.js, runs in the browser (WASM/WebGPU).
//  - Text-to-speech: Kokoro-82M (open source, human-sounding) via kokoro-js.
// Models download once from Hugging Face, then are cached by the browser and work offline.
// Engine "system" falls back to the browser/OS speech engines.
import { getState } from "./store";
import type { AgentId } from "./agents";
import { generateElevenLabsSpeech } from "./elevenlabs.functions";

type Engine = "natural" | "system";
const engine = (): Engine => getState().settings.voiceEngine ?? "natural";
const ttsEngine = () => getState().settings.ttsEngine ?? "kokoro";

// ---------- Text to speech ----------
type Kokoro = { generate: (t: string, o: { voice: string }) => Promise<{ toBlob: () => Blob }> };
let ttsPromise: Promise<Kokoro> | null = null;
export function loadTTS() {
  ttsPromise ??= import("kokoro-js").then(
    ({ KokoroTTS }) =>
      KokoroTTS.from_pretrained("onnx-community/Kokoro-82M-v1.0-ONNX", {
        dtype: "q8",
        device: "wasm",
      }) as unknown as Promise<Kokoro>,
  );
  return ttsPromise;
}

let speakToken = 0;
let current: HTMLAudioElement | null = null;

const clean = (t: string) =>
  t
    .replace(/```[\s\S]*?```/g, " (code shown on screen) ")
    .replace(/[`*#_>|[\]]/g, "")
    .replace(/\(https?:[^)]*\)/g, "")
    .slice(0, 1500);

// Split into sentences so the first one plays while the rest are still being generated.
export const sentences = (t: string) =>
  (t.match(/[^.!?\n]+[.!?]*/g) ?? []).map((s) => s.trim()).filter((s) => s.length > 1);

export async function speak(text: string, voice = "af_heart", agentId?: AgentId) {
  if (typeof window === "undefined") return;
  stopSpeaking();
  const my = ++speakToken;
  const body = clean(text);
  if (ttsEngine() === "system") return systemSpeak(body);
  if (ttsEngine() === "elevenlabs") {
    try {
      if (!agentId) throw new Error("No agent was selected for the ElevenLabs voice.");
      const { audioBase64, mimeType } = await generateElevenLabsSpeech({
        data: { passcode: getState().settings.passcode, agentId, text: body },
      });
      if (my !== speakToken) return;
      const bytes = Uint8Array.from(atob(audioBase64), (char) => char.charCodeAt(0));
      await play(new Blob([bytes], { type: mimeType }), my);
    } catch (error) {
      console.error("ElevenLabs voice unavailable; using the system voice.", error);
      if (my === speakToken) systemSpeak(body);
    }
    return;
  }
  try {
    const tts = await loadTTS();
    const parts = sentences(body);
    let next = parts.length ? tts.generate(parts[0]!, { voice }) : null;
    for (let i = 0; i < parts.length && next; i++) {
      const audio = await next;
      if (my !== speakToken) return;
      next = i + 1 < parts.length ? tts.generate(parts[i + 1]!, { voice }) : null;
      await play(audio.toBlob(), my);
    }
  } catch (e) {
    console.warn("Natural voice unavailable, using system voice", e);
    systemSpeak(body);
  }
}

function play(blob: Blob, my: number) {
  return new Promise<void>((resolve) => {
    if (my !== speakToken) return resolve();
    const url = URL.createObjectURL(blob);
    current = new Audio(url);
    current.onended = current.onerror = () => {
      URL.revokeObjectURL(url);
      resolve();
    };
    current.onpause = () => resolve();
    void current.play().catch(() => resolve());
  });
}

function systemSpeak(text: string) {
  if (!window.speechSynthesis) return;
  window.speechSynthesis.speak(new SpeechSynthesisUtterance(text));
}

export function stopSpeaking() {
  speakToken++;
  if (typeof window === "undefined") return;
  current?.pause();
  current = null;
  window.speechSynthesis?.cancel();
}

// ---------- Speech to text ----------
type ASR = (a: Float32Array) => Promise<{ text: string }>;
let asrPromise: Promise<ASR> | null = null;
export function loadSTT() {
  asrPromise ??= import("@huggingface/transformers").then(
    ({ pipeline }) =>
      pipeline("automatic-speech-recognition", "onnx-community/whisper-base.en", {
        dtype: "q8",
      }) as unknown as Promise<ASR>,
  );
  return asrPromise;
}

export function voiceSupported() {
  if (typeof window === "undefined") return false;
  if (engine() === "natural")
    return (
      !!navigator.mediaDevices?.getUserMedia &&
      !!(
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
      )
    );
  const w = window as unknown as Record<string, unknown>;
  return !!(w["SpeechRecognition"] || w["webkitSpeechRecognition"]);
}

/** Starts listening. Returns a stop function; onText(final=true) fires once with the transcript. */
export function listen(
  onText: (t: string, final: boolean) => void,
  onEnd: () => void,
  onStatus?: (s: string) => void,
) {
  if (engine() === "system") return systemListen(onText, onEnd);
  let stream: MediaStream | null = null;
  let stopped = false;
  let ctx: AudioContext | null = null;
  let source: MediaStreamAudioSourceNode | null = null;
  let processor: ScriptProcessorNode | null = null;
  let silentGain: GainNode | null = null;
  const chunks: Float32Array[] = [];
  void loadSTT().catch(() => onStatus?.("Couldn't load speech model"));
  void navigator.mediaDevices
    .getUserMedia({ audio: true })
    .then((s) => {
      if (stopped) {
        s.getTracks().forEach((t) => t.stop());
        onEnd();
        return;
      }
      stream = s;
      const AudioContextCtor =
        window.AudioContext ??
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AudioContextCtor) {
        onStatus?.("Audio recording isn't supported in this browser");
        s.getTracks().forEach((t) => t.stop());
        onEnd();
        return;
      }
      ctx = new AudioContextCtor({ sampleRate: 16000 });
      source = ctx.createMediaStreamSource(s);
      processor = ctx.createScriptProcessor(4096, 1, 1);
      processor.onaudioprocess = (event) => {
        if (!stopped) chunks.push(new Float32Array(event.inputBuffer.getChannelData(0)));
      };
      source.connect(processor);
      silentGain = ctx.createGain();
      silentGain.gain.value = 0;
      processor.connect(silentGain);
      silentGain.connect(ctx.destination);
      onStatus?.("Recording…");
    })
    .catch(() => {
      onStatus?.("Microphone blocked");
      onEnd();
    });

  async function transcribe() {
    stream?.getTracks().forEach((t) => t.stop());
    processor?.disconnect();
    source?.disconnect();
    silentGain?.disconnect();
    const pcm = mergeChunks(chunks);
    if (pcm.length < 1600) {
      onStatus?.("No speech detected");
      void ctx?.close();
      onEnd();
      return;
    }
    onStatus?.("Transcribing on your device…");
    try {
      const asr = await loadSTT();
      const { text } = await asr(pcm);
      void ctx?.close();
      onText(text.trim(), true);
    } catch (e) {
      console.error(e);
      onStatus?.("Couldn't transcribe — try again");
      void ctx?.close();
    }
    onEnd();
  }
  return () => {
    if (stopped) return;
    stopped = true;
    void transcribe();
  };
}

function mergeChunks(chunks: Float32Array[]) {
  const length = chunks.reduce((total, chunk) => total + chunk.length, 0);
  const pcm = new Float32Array(length);
  let offset = 0;
  for (const chunk of chunks) {
    pcm.set(chunk, offset);
    offset += chunk.length;
  }
  return pcm;
}

type SR = {
  lang: string;
  interimResults: boolean;
  start(): void;
  stop(): void;
  onresult:
    | ((e: {
        results: ArrayLike<ArrayLike<{ transcript: string }> & { isFinal: boolean }>;
      }) => void)
    | null;
  onend: (() => void) | null;
  onerror: ((e: unknown) => void) | null;
};
function systemListen(onText: (t: string, final: boolean) => void, onEnd: () => void) {
  const w = window as unknown as Record<string, new () => SR>;
  const Ctor = w["SpeechRecognition"] ?? w["webkitSpeechRecognition"];
  if (!Ctor) {
    onEnd();
    return () => {};
  }
  const r = new Ctor();
  r.lang = "en-US";
  r.interimResults = true;
  r.onresult = (e) => {
    let t = "";
    let final = false;
    for (let i = 0; i < e.results.length; i++) {
      const res = e.results[i]!;
      t += res[0]!.transcript;
      if (res.isFinal) final = true;
    }
    onText(t, final);
  };
  r.onend = onEnd;
  r.onerror = onEnd;
  r.start();
  return () => r.stop();
}
