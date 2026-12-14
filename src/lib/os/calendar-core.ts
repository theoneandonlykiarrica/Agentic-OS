import type { Task } from "./store";

export function tasksOnDate(tasks: Task[], date: Date) {
  return tasks
    .filter((task) => {
      if (typeof task.due !== "number" || !Number.isFinite(task.due)) return false;
      const due = new Date(task.due);
      return (
        due.getFullYear() === date.getFullYear() &&
        due.getMonth() === date.getMonth() &&
        due.getDate() === date.getDate()
      );
    })
    .sort((a, b) => (a.due ?? 0) - (b.due ?? 0));
}

export function taskDates(tasks: Task[]) {
  return tasks.flatMap((task) =>
    typeof task.due === "number" && Number.isFinite(task.due) ? [new Date(task.due)] : [],
  );
}

export function toDateTimeInput(date: Date) {
  return new Date(date.getTime() - date.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
}
