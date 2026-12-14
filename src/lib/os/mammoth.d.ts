declare module "mammoth/mammoth.browser.js" {
  export function extractRawText(o: { arrayBuffer: ArrayBuffer }): Promise<{ value: string }>;
}
