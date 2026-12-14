import { expect, it } from "vitest";
import { beforeEndPhrase, isCheckInPhrase, isSilentReply, wakePrompt } from "./checkin";
it("wakes the team on the user's check-in phrase", () => {
  expect(isCheckInPhrase("All right, y'all. What's going on?")).toBe(true);
  expect(isCheckInPhrase("alright yall whats going on")).toBe(true);
  expect(isCheckInPhrase("Okay, team")).toBe(true);
  expect(isCheckInPhrase("What y'all doing?")).toBe(true);
  expect(isCheckInPhrase("OK, I need help")).toBe(true);
  expect(isCheckInPhrase("I'm going to the store")).toBe(false);
});
it("starts after an activation phrase and keeps a check-in question as the request", () => {
  expect(wakePrompt("all right,", "y'all, help me with my deadline")).toBe(
    "help me with my deadline",
  );
  expect(wakePrompt("", "OK, I need help planning a project")).toBe(
    "I need help planning a project",
  );
  expect(wakePrompt("", "What y'all doing?")).toBe("What y'all doing?");
  expect(wakePrompt("", "Just talking to a friend")).toBeNull();
});
it("ends a voice request at the spoken stop phrase", () => {
  expect(beforeEndPhrase("help me plan the project, that's it and thanks")).toEqual({
    ended: true,
    text: "help me plan the project,",
  });
  expect(beforeEndPhrase("still talking")).toEqual({ ended: false, text: "still talking" });
});
it("agents with nothing to say stay silent", () => {
  expect(isSilentReply("NOTHING")).toBe(true);
  expect(isSilentReply("Nothing to report.")).toBe(true);
  expect(isSilentReply("Your essay is due tomorrow.")).toBe(false);
});
