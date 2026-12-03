import { useCallback, useRef } from "react";
import { useFocusEffect } from "expo-router";
import { keepPreviousData, useQuery, type QueryKey } from "@tanstack/react-query";
import { api } from "./api";
import { queryClient } from "./queryClient";
import type { Habit, HistoryDay, PlanDay, PlanPreset, Task, TaskList, TodayResponse, UserInfo } from "./types";

/** Every piece of server data the app shows, under one key each. */
export const keys = {
  habits: ["habits"] as const,
  today: ["today"] as const,
  history: (days: number) => ["history", days] as const,
  /** null = the user's logical today, whatever date that is. */
  plan: (date: string | null) => ["plan", date ?? "today"] as const,
  me: ["me"] as const,
  presets: ["plan-presets"] as const,
  tasks: ["tasks"] as const,
};

export const fetchHabits = () => api<Habit[]>("/api/habits");
export const fetchToday = () => api<TodayResponse>("/api/checkins/today");
export const fetchMe = () => api<UserInfo>("/api/users/me");
/** null = the user's logical today. */
export const fetchPlanDay = (date: string | null) => api<PlanDay>(`/api/plan${date ? `?date=${date}` : ""}`);

export const useHabits = () => useQuery({ queryKey: keys.habits, queryFn: fetchHabits });
export const useToday = () => useQuery({ queryKey: keys.today, queryFn: fetchToday });
export const useHistory = (days = 30) =>
  useQuery({ queryKey: keys.history(days), queryFn: () => api<HistoryDay[]>(`/api/checkins/history?days=${days}`) });
export const usePlanDay = (date: string | null) =>
  useQuery({
    queryKey: keys.plan(date),
    queryFn: () => fetchPlanDay(date),
    // Stepping to another day keeps this one on screen until it arrives.
    placeholderData: keepPreviousData,
  });

export const usePlanPresets = () =>
  useQuery({ queryKey: keys.presets, queryFn: () => api<PlanPreset[]>("/api/plan/presets") });

export const fetchTasks = () => api<TaskList>("/api/tasks");

/**
 * A list saved on the phone before tags or groups existed has none: read it
 * as untagged and ungrouped.
 */
function withTags(list: TaskList): TaskList {
  const whole = (t: Task) => t.tags !== undefined && t.groupId !== undefined;
  if (list.tags && list.groups && list.open.every(whole) && list.done.every(whole)) return list;
  const fill = (t: Task): Task => ({ ...t, tags: t.tags ?? [], groupId: t.groupId ?? null });
  return { ...list, tags: list.tags ?? [], groups: list.groups ?? [], open: list.open.map(fill), done: list.done.map(fill) };
}

/** Only asked for while the tasks list is turned on. */
export const useTaskList = (enabled = true) =>
  useQuery({ queryKey: keys.tasks, queryFn: fetchTasks, enabled, select: withTags });

/** Warms the cache for the tabs the user has not opened yet. */
export function prefetchEssentials() {
  void queryClient.prefetchQuery({ queryKey: keys.habits, queryFn: fetchHabits });
  void queryClient.prefetchQuery({ queryKey: keys.today, queryFn: fetchToday });
}

/**
 * Refreshes these queries when the tab comes back into view — but only the
 * ones that went stale, so flipping between tabs costs nothing.
 */
export function useRefreshOnFocus(...queryKeys: QueryKey[]) {
  const first = useRef(true);
  const serialized = JSON.stringify(queryKeys);
  useFocusEffect(
    useCallback(() => {
      // The first focus is the mount, which useQuery already handles.
      if (first.current) {
        first.current = false;
        return;
      }
      for (const queryKey of JSON.parse(serialized) as QueryKey[]) {
        void queryClient.refetchQueries({ queryKey, stale: true, type: "active" });
      }
    }, [serialized]),
  );
}

/** Marks data as changed on the server, so every screen showing it refetches. */
export function invalidate(...queryKeys: QueryKey[]) {
  return Promise.all(queryKeys.map((queryKey) => queryClient.invalidateQueries({ queryKey })));
}
