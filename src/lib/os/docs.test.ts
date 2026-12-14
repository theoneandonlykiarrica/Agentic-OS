import { docMessage, docPart, kindOf, PART_CHARS, partCount } from "./docs-core";

test("PDF, Word and text/code files are accepted; others are not", () => {
  expect(kindOf("notes.PDF", "")).toBe("pdf");
  expect(kindOf("essay.docx", "")).toBe("word");
  expect(kindOf("app.tsx", "")).toBe("text");
  expect(kindOf("photo.png", "image/png")).toBeNull();
});
test("long documents are split into parts agents read one at a time", () => {
  const t = "a".repeat(PART_CHARS * 2 + 10);
  expect(partCount(t.length)).toBe(3);
  expect(docPart(t, 3).text.length).toBe(10);
  expect(docPart(t, 99).part).toBe(3);
  expect(docPart("", 1).parts).toBe(1);
});
test("multi-part documents tell the agent how to read the rest", () => {
  const m = docMessage({ id: "d1", name: "syllabus.pdf", parts: 4 }, "first", "Summarize");
  expect(m).toContain("part 1 of 4");
  expect(m).toContain('"id":"d1","part":2');
});
