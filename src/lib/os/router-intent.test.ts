import { expect, it } from "vitest";
import { routeIntent, routeIntents } from "./router-intent";
it("routes requests to the right agent", () => {
  expect(routeIntent("call the doctor and book an appointment")).toBe("Keisha");
  expect(routeIntent("review my react code")).toBe("Kelly");
  expect(routeIntent("quiz me on biology")).toBe("Stanley");
  expect(routeIntent("help me write a substack essay")).toBe("Tyrone");
  expect(routeIntent("find cheap flights")).toBe("Cookie");
});

it("routes team messages to everyone", () => {
  expect(routeIntents("Hey team, what's going on?")).toEqual([
    "Kelly",
    "Stanley",
    "Keisha",
    "Cookie",
    "Tyrone",
  ]);
});

it("routes project questions to relevant technical and general agents", () => {
  expect(routeIntents("Who can help me with this project?")).toContain("Kelly");
  expect(routeIntents("Who can help me with this project?")).toContain("Cookie");
});
