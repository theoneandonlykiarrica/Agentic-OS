import { isEmailReadRequest, recentEmailQuery } from "./email-workflow";

test("recognizes read-only inbox requests without treating draft requests as reads", () => {
  expect(isEmailReadRequest("Read my latest emails")).toBe(true);
  expect(isEmailReadRequest("Check unread messages in Gmail")).toBe(true);
  expect(isEmailReadRequest("Draft a reply to the latest email")).toBe(false);
});

test("uses a bounded recent-inbox query unless the user gives a Gmail filter", () => {
  expect(recentEmailQuery("Read my latest emails")).toBe("in:inbox newer_than:2d");
  expect(recentEmailQuery("Check unread emails")).toBe("in:inbox is:unread newer_than:7d");
  expect(recentEmailQuery("Read emails from person@example.com")).toBe(
    "in:inbox from:person@example.com",
  );
  expect(recentEmailQuery("Read emails from:team@example.com")).toBe("from:team@example.com");
});
