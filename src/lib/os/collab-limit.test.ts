import { MAX_TURNS, stripDone } from "./collab-core";

test("staff conversations have a bounded turn limit for delegated work", () => {
  expect(MAX_TURNS).toBe(16);
});
test("the done marker is hidden from you", () => {
  expect(stripDone("Final plan agreed. [DONE]")).toBe("Final plan agreed.");
});
