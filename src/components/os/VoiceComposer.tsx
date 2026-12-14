import { useEffect, useRef, useState } from "react";
import { AudioLines, Loader2, MicOff, Paperclip, Send } from "lucide-react";
import { Button } from "@/components/ui/button";
import { listen, voiceSupported } from "@/lib/os/voice";

export function VoiceComposer({
  onSend,
  busy,
  placeholder,
  onAttach,
  showVoiceButton = true,
}: {
  onSend: (t: string) => void;
  busy?: boolean;
  placeholder?: string;
  showVoiceButton?: boolean;
  /** Called with picked files plus whatever you typed as the question about them. */
  onAttach?: (files: File[], ask: string) => Promise<void>;
}) {
  const [attaching, setAttaching] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const [text, setText] = useState("");
  const [listening, setListening] = useState(false);
  const [canVoice, setCanVoice] = useState(false);
  const [voiceStatus, setVoiceStatus] = useState("");
  const stopRef = useRef<() => void>(() => {});
  const ta = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    setCanVoice(voiceSupported());
    ta.current?.focus();
  }, []);
  useEffect(() => {
    if (!busy) ta.current?.focus();
  }, [busy]);

  const submit = (t = text) => {
    if (!t.trim() || busy) return;
    onSend(t.trim());
    setText("");
  };
  const toggleVoice = () => {
    if (listening) {
      stopRef.current();
      return;
    }
    setListening(true);
    stopRef.current = listen(
      (t, final) => {
        setText(t);
        if (final) {
          submit(t);
        }
      },
      () => {
        setListening(false);
        setVoiceStatus("");
      },
      setVoiceStatus,
    );
  };

  return (
    <div className="glass rounded-3xl p-3 shadow-lg">
      <textarea
        ref={ta}
        value={text}
        onChange={(e) => setText(e.target.value)}
        rows={2}
        onKeyDown={(e) => {
          if (e.key === "Enter" && !e.shiftKey) {
            e.preventDefault();
            submit();
          }
        }}
        placeholder={listening ? "Listening…" : (placeholder ?? "Ask me anything…")}
        className="w-full resize-none bg-transparent px-2 py-1 text-sm outline-none placeholder:text-muted-foreground"
      />
      {voiceStatus && (
        <p className="px-2 pb-1 text-xs text-muted-foreground" role="status">
          {voiceStatus}
        </p>
      )}
      <div className="flex items-center justify-end gap-2">
        {onAttach && (
          <>
            <input
              ref={fileRef}
              type="file"
              multiple
              className="hidden"
              accept=".pdf,.docx,.txt,.md,.csv,.json,.yaml,.yml,.html,.xml,.js,.ts,.tsx,.jsx,.py,.sql,.log"
              onChange={async (e) => {
                const files = [...(e.target.files ?? [])];
                e.target.value = "";
                if (!files.length) return;
                setAttaching(true);
                try {
                  await onAttach(files, text.trim());
                  setText("");
                } finally {
                  setAttaching(false);
                }
              }}
            />
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="mr-auto rounded-full"
              disabled={busy || attaching}
              onClick={() => fileRef.current?.click()}
              aria-label="Attach files"
            >
              {attaching ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Paperclip className="h-4 w-4" />
              )}
              {attaching ? "Reading…" : "Attach"}
            </Button>
          </>
        )}
        {canVoice && showVoiceButton && (
          <Button
            type="button"
            variant={listening ? "destructive" : "outline"}
            size="sm"
            className="rounded-full"
            onClick={toggleVoice}
          >
            {listening ? <MicOff className="h-4 w-4" /> : <AudioLines className="h-4 w-4" />}
            {listening ? "Stop" : "Voice"}
          </Button>
        )}
        <Button
          type="button"
          size="sm"
          className="rounded-full"
          disabled={busy || !text.trim()}
          onClick={() => submit()}
        >
          <Send className="h-4 w-4" />
          Send
        </Button>
      </div>
    </div>
  );
}
