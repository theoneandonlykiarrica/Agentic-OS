import { useStore } from "@/lib/os/store";

export function UserAvatar({ size = 28, className = "" }: { size?: number; className?: string }) {
  const avatar = useStore((state) => state.settings.avatar);
  const name = useStore((state) => state.settings.userName);

  return (
    <span
      className={`inline-flex shrink-0 items-center justify-center overflow-hidden rounded-full border border-border bg-muted ${className}`}
      style={{ width: size, height: size }}
      title={name || "You"}
    >
      {avatar ? (
        <img src={avatar} alt={name || "You"} className="h-full w-full object-cover" />
      ) : (
        <span className="text-xs font-semibold text-muted-foreground">
          {(name || "You").trim().charAt(0).toUpperCase()}
        </span>
      )}
    </span>
  );
}
