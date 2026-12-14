export function isEmailReadRequest(text: string) {
  const mentionsEmail = /\b(?:email|emails|mail|inbox|gmail)\b/i.test(text);
  const asksToRead =
    /\b(?:read|check|open|look at|show|find|search|summari[sz]e|review|scan)\b/i.test(text);
  const asksToWrite = /\b(?:draft|send|compose|reply|respond|forward)\b/i.test(text);
  return mentionsEmail && asksToRead && !asksToWrite;
}

export function recentEmailQuery(text: string) {
  const explicitQuery = text.match(
    /\b(?:in:inbox|from:\S+|subject:\S+|is:unread|newer_than:\S+)/gi,
  );
  if (explicitQuery?.length) return explicitQuery.join(" ");
  const address = text.match(/\b[\w.+-]+@[\w.-]+\.[A-Za-z]{2,}\b/);
  if (address) return `in:inbox from:${address[0]}`;
  if (/\bunread\b/i.test(text)) return "in:inbox is:unread newer_than:7d";
  return "in:inbox newer_than:2d";
}
