import { bubbleStyle } from "@/lib/os/agents";
import { cn } from "@/lib/utils";
import { useState, type CSSProperties, type MouseEvent } from "react";

export function Orb({
  hue,
  size = 96,
  active,
  float,
  className,
  agentDetail,
  expression = "smile",
  accessoryColor = "#ffffff",
  state = "idle",
}: {
  hue: number;
  size?: number;
  active?: boolean;
  float?: boolean;
  className?: string;
  agentDetail?: "glasses" | "leaf" | "star" | "spark" | "pen";
  expression?: "smile" | "smirk" | "wink" | "grin" | "dimples";
  accessoryColor?: string;
  state?: "idle" | "listening" | "thinking" | "working" | "done";
}) {
  const [look, setLook] = useState({ x: 0, y: 0 });
  const track = (event: MouseEvent<HTMLDivElement>) => {
    const rect = event.currentTarget.getBoundingClientRect();
    const x = Math.max(-1, Math.min(1, ((event.clientX - rect.left) / rect.width - 0.5) * 2));
    const y = Math.max(-1, Math.min(1, ((event.clientY - rect.top) / rect.height - 0.5) * 2));
    setLook({ x, y });
  };
  const eyeSize = Math.max(3, size * 0.055);
  const eyeTop = size * 0.43;
  const eyeGap = size * 0.13;
  const orbStyle: CSSProperties & { "--accessory-color": string } = {
    width: size,
    height: size,
    ...bubbleStyle(hue),
    "--accessory-color": accessoryColor,
  };
  return (
    <div
      className={cn(
        "orb relative shrink-0 rounded-full cursor-default",
        float && "orb-float",
        active && "orb-active",
        `orb-${state}`,
        className,
      )}
      onMouseMove={track}
      onMouseLeave={() => setLook({ x: 0, y: 0 })}
      style={orbStyle}
    >
      <div
        className="absolute rounded-full bg-background/70 blur-[2px]"
        style={{
          width: size * 0.22,
          height: size * 0.14,
          top: size * 0.16,
          left: size * 0.24,
          transform: "rotate(-30deg)",
        }}
      />
      {size >= 24 && (
        <>
          <span
            className={`orb-eye absolute rounded-full bg-[#211b2c] ${expression === "wink" ? "orb-wink" : ""}`}
            style={{
              width: expression === "wink" ? eyeSize * 1.4 : eyeSize,
              height: expression === "wink" ? eyeSize * 0.28 : eyeSize,
              left: `calc(50% - ${eyeGap}px)`,
              top: expression === "wink" ? eyeTop + eyeSize * 0.35 : eyeTop,
              transform: `translate(${look.x * eyeSize * 0.45}px, ${look.y * eyeSize * 0.45}px)`,
            }}
          >
            {expression !== "wink" && <i className="orb-eye-glint" />}
          </span>
          <span
            className="orb-eye absolute rounded-full bg-[#211b2c]"
            style={{
              width: eyeSize,
              height: eyeSize,
              left: `calc(50% + ${eyeGap - eyeSize}px)`,
              top: eyeTop,
              transform: `translate(${look.x * eyeSize * 0.45}px, ${look.y * eyeSize * 0.45}px)`,
            }}
          >
            <i className="orb-eye-glint" />
          </span>
          <svg
            aria-hidden="true"
            className="orb-mouth absolute"
            viewBox="0 0 40 22"
            style={{ width: size * 0.38, height: size * 0.22, left: "31%", top: "52%" }}
          >
            {expression === "grin" ? (
              <>
                <path d="M4 3 Q20 20 36 3 Q34 19 20 20 Q6 18 4 3Z" fill="#211b2c" />
                <path d="M9 7 Q20 11 31 7 L29 11 Q20 14 11 11Z" fill="white" />
              </>
            ) : (
              <path
                d={
                  expression === "smirk"
                    ? "M4 7 Q18 18 35 3"
                    : expression === "wink"
                      ? "M5 5 Q20 19 35 4"
                      : "M5 4 Q20 21 35 4"
                }
                fill="none"
                stroke="#211b2c"
                strokeWidth="3"
                strokeLinecap="round"
              />
            )}
            {expression === "dimples" && (
              <>
                <circle cx="2.5" cy="8" r="1.8" fill="#211b2c" />
                <circle cx="37.5" cy="8" r="1.8" fill="#211b2c" />
              </>
            )}
          </svg>
        </>
      )}
      {agentDetail === "glasses" && size >= 48 && (
        <span className="orb-glasses absolute left-1/2 top-[39%] h-[15%] w-[42%] -translate-x-1/2 rounded-full border-2" />
      )}
      {agentDetail === "leaf" && size >= 48 && (
        <span className="orb-leaf absolute right-[11%] top-[5%] h-[24%] w-[15%] rotate-12 rounded-[100%_10%_100%_10%]" />
      )}
      {agentDetail === "spark" && size >= 48 && (
        <span className="orb-spark absolute right-[12%] top-[12%]">✦</span>
      )}
      {agentDetail === "star" && size >= 48 && (
        <span className="orb-star absolute right-[9%] top-[8%]">★</span>
      )}
      {agentDetail === "pen" && size >= 48 && (
        <span className="orb-pen absolute bottom-[8%] right-[8%] h-[28%] w-[7%] rotate-45 rounded-full" />
      )}
      {state === "done" && <span className="orb-sparkle absolute -right-1 -top-1 text-sm">✦</span>}
    </div>
  );
}
