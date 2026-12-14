const SKIP = new Set([
  "node_modules",
  ".git",
  "dist",
  "build",
  ".next",
  ".venv",
  "__pycache__",
  ".env",
  ".env.local",
  ".env.development",
  ".env.production",
  ".dev.vars",
  "secrets",
  "credentials",
]);

export function isSensitiveCodePath(name: string) {
  const lower = name.toLowerCase();
  return (
    SKIP.has(lower) ||
    lower.startsWith(".env.") ||
    lower.endsWith(".pem") ||
    lower.endsWith(".key") ||
    lower.includes("credential") ||
    lower.includes("secret")
  );
}
