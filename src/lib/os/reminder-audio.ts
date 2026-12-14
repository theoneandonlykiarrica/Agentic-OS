let context: AudioContext | null = null;
let pendingChime = false;

export function unlockReminderAudio() {
  if (typeof window === "undefined" || !window.AudioContext) return;
  try {
    context ??= new window.AudioContext();
    if (context.state === "suspended") {
      void context
        .resume()
        .then(() => {
          if (pendingChime && context?.state === "running") {
            pendingChime = false;
            void playReminderChime();
          }
        })
        .catch((error: unknown) => console.warn("Reminder audio could not be enabled.", error));
    } else if (pendingChime) {
      pendingChime = false;
      void playReminderChime();
    }
  } catch (error) {
    console.warn("Reminder audio is unavailable.", error);
  }
}

export async function playReminderChime() {
  if (!context) {
    pendingChime = true;
    return false;
  }
  if (context.state === "closed") return false;
  try {
    if (context.state === "suspended") await context.resume();
    if (context.state !== "running") {
      pendingChime = true;
      return false;
    }

    const start = context.currentTime;
    for (const [index, frequency] of [784, 1047].entries()) {
      const oscillator = context.createOscillator();
      const gain = context.createGain();
      const at = start + index * 0.2;
      oscillator.type = "sine";
      oscillator.frequency.value = frequency;
      gain.gain.setValueAtTime(0.0001, at);
      gain.gain.exponentialRampToValueAtTime(0.08, at + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, at + 0.18);
      oscillator.connect(gain);
      gain.connect(context.destination);
      oscillator.start(at);
      oscillator.stop(at + 0.19);
    }
    return true;
  } catch (error) {
    console.warn("Reminder chime could not play.", error);
    return false;
  }
}
