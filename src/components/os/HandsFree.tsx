// One-button team voice: wait for a wake phrase, then send speech on "that's it".
import { useEffect, useRef, useState } from "react";
import { Mic, MicOff } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { beforeEndPhrase, wakePrompt } from "@/lib/os/checkin";
import { loadSTT } from "@/lib/os/voice";
import { getState } from "@/lib/os/store";

const CLIP_MS = 3500;
const LOUDNESS = 0.02;

export function HandsFree({ onSend }: { onSend: (text: string) => Promise<void> }) {
  const [on, setOn] = useState(false);
  const [status, setStatus] = useState("");
  const busy = useRef(false);

  useEffect(() => {
    if (!on) return;
    let alive = true;
    let stream: MediaStream | null = null;
    let sysRec: { stop(): void } | null = null;
    let prompt = "";
    let active = false;
    let standbyTail = "";

    const send = async (text: string) => {
      if (!text.trim()) {
        setStatus("I didn't catch a request. Say a wake phrase to try again.");
        return;
      }
      busy.current = true;
      setStatus("Sending to the team…");
      try {
        await onSend(text.trim());
      } catch (error) {
        console.error("Could not send voice request to the team.", error);
        toast.error("I couldn't send that to the team. Try again.");
      } finally {
        busy.current = false;
        if (alive) setStatus("Waiting for a wake phrase…");
      }
    };

    const handle = async (transcript: string) => {
      if (!alive || busy.current || !transcript.trim()) return;

      if (!active) {
        const detected = wakePrompt(standbyTail, transcript);
        if (detected === null) {
          standbyTail = `${standbyTail} ${transcript}`.trim().split(/\s+/).slice(-12).join(" ");
          return;
        }
        active = true;
        prompt = detected;
        standbyTail = "";
        setStatus("Listening to your request. Say “that's it” when you're done.");
      } else {
        prompt = `${prompt} ${transcript}`.trim();
      }

      const result = beforeEndPhrase(prompt);
      if (!result.ended) return;
      prompt = "";
      active = false;
      await send(result.text);
    };

    const start = async () => {
      if (getState().settings.voiceEngine === "system") {
        const w = window as unknown as Record<
          string,
          new () => {
            continuous: boolean;
            interimResults: boolean;
            start(): void;
            stop(): void;
            onresult:
              ((e: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
            onend: (() => void) | null;
          }
        >;
        const C = w["SpeechRecognition"] ?? w["webkitSpeechRecognition"];
        if (!C) {
          setStatus("Voice isn't supported in this browser.");
          return;
        }
        const recognition = new C();
        recognition.continuous = true;
        recognition.interimResults = false;
        recognition.onresult = (event) =>
          void handle(event.results[event.results.length - 1]![0]!.transcript);
        recognition.onend = () => {
          if (alive) recognition.start();
        };
        recognition.start();
        sysRec = recognition;
        setStatus("Waiting for a wake phrase…");
        return;
      }

      const input = await navigator.mediaDevices.getUserMedia({ audio: true });
      if (!alive) {
        input.getTracks().forEach((track) => track.stop());
        return;
      }
      stream = input;
      setStatus("Loading on-device speech model…");
      const asr = await loadSTT();
      if (!alive) return;
      setStatus("Waiting for a wake phrase…");
      while (alive) {
        const pcm = await recordClip(input);
        if (!alive || busy.current || rms(pcm) < LOUDNESS) continue;
        try {
          const { text } = await asr(pcm);
          await handle(text);
        } catch {
          // Ignore an unreadable clip and continue listening.
        }
      }
    };

    void start().catch((error: unknown) => {
      if (!alive) return;
      console.error("Hands-free team voice could not start.", error);
      setStatus("Microphone unavailable. Check your browser permissions.");
    });
    return () => {
      alive = false;
      sysRec?.stop();
      stream?.getTracks().forEach((track) => track.stop());
    };
  }, [on, onSend]);

  return (
    <div className="flex flex-col items-center gap-1">
      <Button
        type="button"
        variant={on ? "default" : "outline"}
        className="rounded-full"
        aria-pressed={on}
        onClick={() => setOn((value) => !value)}
      >
        {on ? <MicOff className="h-4 w-4" /> : <Mic className="h-4 w-4" />}
        {on ? "Team voice on" : "Team voice"}
      </Button>
      <p className="text-center text-xs text-muted-foreground" role="status">
        {on
          ? status
          : "Tap once, say “all right y'all,” “OK team,” “I need help,” or “what y'all doing?” Then say “that's it” to send."}
      </p>
    </div>
  );
}

function recordClip(stream: MediaStream) {
  return new Promise<Float32Array>((resolve) => {
    const AudioContextCtor =
      window.AudioContext ??
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioContextCtor) {
      resolve(new Float32Array());
      return;
    }
    const context = new AudioContextCtor({ sampleRate: 16000 });
    const source = context.createMediaStreamSource(stream);
    const processor = context.createScriptProcessor(4096, 1, 1);
    const chunks: Float32Array[] = [];
    processor.onaudioprocess = (event) => {
      chunks.push(new Float32Array(event.inputBuffer.getChannelData(0)));
    };
    const silentGain = context.createGain();
    silentGain.gain.value = 0;
    source.connect(processor);
    processor.connect(silentGain);
    silentGain.connect(context.destination);
    setTimeout(() => {
      processor.disconnect();
      source.disconnect();
      silentGain.disconnect();
      const length = chunks.reduce((total, chunk) => total + chunk.length, 0);
      const pcm = new Float32Array(length);
      let offset = 0;
      for (const chunk of chunks) {
        pcm.set(chunk, offset);
        offset += chunk.length;
      }
      void context.close();
      resolve(pcm);
    }, CLIP_MS);
  });
}

const rms = (audio: Float32Array) => {
  let sum = 0;
  for (let index = 0; index < audio.length; index += 4) sum += audio[index]! * audio[index]!;
  return Math.sqrt(sum / Math.max(audio.length / 4, 1));
};
