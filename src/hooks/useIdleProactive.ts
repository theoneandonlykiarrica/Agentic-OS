import { useEffect, useRef } from "react";
import { PROACTIVE_IDLE_MS } from "@/lib/os/proactive";

export function useIdleProactive(enabled: boolean, initiate: () => void | Promise<void>) {
  const initiateRef = useRef(initiate);
  useEffect(() => {
    initiateRef.current = initiate;
  }, [initiate]);

  useEffect(() => {
    if (!enabled) return;
    let timer: number | undefined;
    const schedule = () => {
      if (document.visibilityState === "hidden") return;
      if (timer !== undefined) window.clearTimeout(timer);
      timer = window.setTimeout(() => {
        void initiateRef.current();
      }, PROACTIVE_IDLE_MS);
    };
    const onVisibilityChange = () => {
      if (document.visibilityState === "hidden") {
        if (timer !== undefined) window.clearTimeout(timer);
      } else {
        schedule();
      }
    };

    if (document.visibilityState !== "hidden") schedule();
    window.addEventListener("pointerdown", schedule, { passive: true });
    window.addEventListener("keydown", schedule);
    window.addEventListener("touchstart", schedule, { passive: true });
    document.addEventListener("visibilitychange", onVisibilityChange);
    return () => {
      if (timer !== undefined) window.clearTimeout(timer);
      window.removeEventListener("pointerdown", schedule);
      window.removeEventListener("keydown", schedule);
      window.removeEventListener("touchstart", schedule);
      document.removeEventListener("visibilitychange", onVisibilityChange);
    };
  }, [enabled]);
}
