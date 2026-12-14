import { tasksOnDate, taskDates, toDateTimeInput } from "./calendar-core";
import type { Task } from "./store";

const task = (id: string, due?: number): Task => ({
  id,
  title: id,
  done: false,
  status: "queued",
  at: 0,
  ...(due === undefined ? {} : { due }),
});

test("calendar dates use local days and sort deadlines by time", () => {
  const date = new Date(2026, 11, 11, 12);
  const earlier = new Date(2026, 11, 11, 9).getTime();
  const later = new Date(2026, 11, 11, 17).getTime();
  const tasks = [task("later", later), task("earlier", earlier), task("undated")];

  expect(tasksOnDate(tasks, date).map((item) => item.id)).toEqual(["earlier", "later"]);
  expect(taskDates(tasks)).toHaveLength(2);
});

test("calendar form values preserve the selected local date and time", () => {
  const date = new Date(2026, 11, 11, 9, 30);
  expect(toDateTimeInput(date)).toBe("2026-12-11T09:30");
});
