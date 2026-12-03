import { useEffect, useMemo, useState } from "react";
import { usePerfFocus } from "@/lib/perf";
import { Alert, View } from "react-native";
import { router, useLocalSearchParams } from "expo-router";
import * as Haptics from "expo-haptics";
import { CalendarDays, ChevronLeft, ChevronRight, CircleCheckBig, ClipboardList, Copy, LayoutTemplate, ListChecks, Plus, Sparkles } from "lucide-react-native";
import { api, errorMessage } from "@/lib/api";
import { useAuth, useUser } from "@/lib/auth";
import {
  formatGap,
  formatMinute,
  minuteOfUserDay,
  type CheckinResult,
  type Habit,
  type PlanBlock,
  type PlanDay,
  type PlanPreset,
  type PlanShiftResult,
  type TodayEntry,
} from "@/lib/types";
import { tw, useTheme } from "@/lib/theme";
import { invalidate, keys, useHabits, usePlanDay, usePlanPresets, useRefreshOnFocus, useTaskList, useToday } from "@/lib/queries";
import { queryClient } from "@/lib/queryClient";
import { usePersistentState } from "@/lib/usePersistentState";
import { TasksView } from "@/components/TasksView";
import { BlockFields, BlockRow, DAY_MINUTES, NowLine, SelectBar } from "@/components/PlanParts";
import { PresetsSheet, presetSummary } from "@/components/PlanPresets";
import { Banner, Card } from "@/components/ui/Card";
import { Btn, IconBtn } from "@/components/ui/Button";
import { DateTimeInput, SelectField } from "@/components/ui/Pickers";
import { Screen, ScreenHeader } from "@/components/ui/Screen";
import { Segmented } from "@/components/ui/Segmented";
import { Sheet } from "@/components/ui/Sheet";
import { SkeletonScreen } from "@/components/ui/Skeleton";
import { Txt } from "@/components/ui/Txt";
import { plainText } from "@/lib/richText";

/** Dates in the app's language, never the phone's — one place to change it. */
const DATE_LOCALE = "en-GB";

function parseIso(iso: string): Date {
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(y, m - 1, d);
}
function toIso(date: Date): string {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}
function shiftIso(iso: string, days: number): string {
  const d = parseIso(iso);
  d.setDate(d.getDate() + days);
  return toIso(d);
}
function daysBetween(from: string, to: string): number {
  return Math.round((parseIso(to).getTime() - parseIso(from).getTime()) / 86_400_000);
}
function dayLabel(iso: string, today: string): string {
  const delta = daysBetween(today, iso);
  if (delta === 0) return "Today";
  if (delta === -1) return "Yesterday";
  if (delta === 1) return "Tomorrow";
  return parseIso(iso).toLocaleDateString(DATE_LOCALE, { weekday: "short", day: "numeric", month: "short" });
}
const shortDate = (iso: string) => parseIso(iso).toLocaleDateString(DATE_LOCALE, { day: "numeric", month: "short" });

/** How a planned day reads in a picker: "Yesterday · 30 Aug", "Thu 14 Aug". */
function dayOptionLabel(iso: string, today: string): string {
  return Math.abs(daysBetween(today, iso)) <= 1 ? `${dayLabel(iso, today)} · ${shortDate(iso)}` : dayLabel(iso, today);
}

interface Slot {
  endMinute: number;
  items: PlanBlock[];
}
function toSlots(blocks: PlanBlock[]): Slot[] {
  const slots: Slot[] = [];
  for (const block of blocks) {
    const last = slots[slots.length - 1];
    if (last && last.endMinute === block.endMinute) last.items.push(block);
    else slots.push({ endMinute: block.endMinute, items: [block] });
  }
  return slots;
}

/** Never claim "moved 1h later" when the day's edge only let it move 20 minutes. */
function shiftNotice(count: number, asked: number, applied: number): string {
  const lines = `${count} line${count === 1 ? "" : "s"}`;
  if (applied === 0) return `Nothing to move — ${lines} already sit at the edge of your day`;
  const direction = applied < 0 ? "earlier" : "later";
  const trimmed = Math.abs(applied) < Math.abs(asked) ? " — the day ends there" : "";
  return `${lines} moved ${formatGap(Math.abs(applied))} ${direction}${trimmed}`;
}

const nowMinuteOf = () => {
  const now = new Date();
  return now.getHours() * 60 + now.getMinutes();
};

export default function PlanScreen() {
  usePerfFocus("plan");
  const user = useUser();
  if (!user.plannerEnabled) return <PlannerOff />;
  if (user.tasksEnabled) return <PlanWithTasks />;
  return <Planner />;
}

/**
 * Plan and tasks both on: the phone's tab bar has no room left for a sixth
 * tab, so the list sits beside the plan here, one switch away.
 */
function PlanWithTasks() {
  const { c } = useTheme();
  const [view, setView] = usePersistentState<"plan" | "tasks">("plan-view", "plan");
  return (
    <View style={{ flex: 1, backgroundColor: c.page }}>
      <View style={{ paddingHorizontal: 16, paddingTop: 12 }}>
        <Segmented
          value={view}
          onChange={setView}
          options={[
            { value: "plan", label: "Plan", icon: <ClipboardList size={14} color={c.inkSoft} /> },
            { value: "tasks", label: "Tasks", icon: <CircleCheckBig size={14} color={c.inkSoft} /> },
          ]}
        />
      </View>
      {view === "plan" ? <Planner /> : <TasksView />}
    </View>
  );
}

function Planner() {
  const { c, isDark } = useTheme();
  const { refreshUser } = useAuth();
  const user = useUser();

  // The day being looked at; null = the user's logical today.
  const [date, setDate] = useState<string | null>(null);
  const dayQuery = usePlanDay(date);
  const day = dayQuery.data ?? null;
  const habits = useHabits().data ?? [];
  const today = useToday().data ?? null;
  const presets = usePlanPresets().data ?? [];
  // Open tasks, to pull into a line — only asked for while the list is on.
  const openTasks = useTaskList(user.tasksEnabled).data?.open ?? [];
  useRefreshOnFocus(keys.plan(date), keys.habits, keys.today, keys.presets);
  const [presetsOpen, setPresetsOpen] = useState(false);
  const [composing, setComposing] = useState(false);
  const [editing, setEditing] = useState<PlanBlock | null>(null);
  const [selecting, setSelecting] = useState(false);
  const [selectedIds, setSelectedIds] = useState<Set<number>>(new Set());
  const [shiftAmount, setShiftAmount] = useState(60);
  const [busy, setBusy] = useState(false);
  const [pendingIds, setPendingIds] = useState<Set<number>>(new Set());
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [nowMinute, setNowMinute] = useState(nowMinuteOf);

  useEffect(() => {
    const id = setInterval(() => setNowMinute(nowMinuteOf()), 30_000);
    return () => clearInterval(id);
  }, []);

  // The widget's + lands here as /plan?add=1: today's plan, a new line started.
  // Handled while rendering (once per arrival), then the link is cleared so
  // the next tap on + counts again.
  const { add } = useLocalSearchParams<{ add?: string }>();
  const [seenAdd, setSeenAdd] = useState<string | undefined>(undefined);
  if (add !== seenAdd) {
    setSeenAdd(add);
    if (add) {
      setSelecting(false);
      setSelectedIds(new Set());
      setEditing(null);
      setDate(null);
      setComposing(true);
    }
  }
  useEffect(() => {
    if (add) router.setParams({ add: undefined });
  }, [add]);

  const reload = () => invalidate(keys.plan(date), keys.habits, keys.today);
  /** Writes a fresh copy of the day being looked at into the cache. */
  const setDay = (next: PlanDay) => queryClient.setQueryData(keys.plan(date), next);
  /** Asks the server for the day being looked at again. */
  const refetchDay = () => invalidate(keys.plan(date));

  const blocks = useMemo(() => day?.blocks ?? [], [day]);
  const slots = useMemo(() => toSlots(blocks), [blocks]);
  const isToday = day != null && day.date === day.today;
  const doneCount = blocks.filter((b) => b.done).length;
  const donePercent =
    doneCount === 0 || blocks.length === 0
      ? 0
      : doneCount === blocks.length
        ? 100
        : Math.min(99, Math.max(1, Math.round((doneCount / blocks.length) * 100)));

  // The timeline runs in the user's own day: with a day ending at 04:00, a
  // 01:00 block belongs at the bottom, not the top.
  const position = (minute: number) => minuteOfUserDay(minute, user.dayEndHour);
  const nowPosition = position(nowMinute);
  const currentIndex = isToday ? slots.findIndex((slot) => position(slot.endMinute) > nowPosition) : -1;

  function entryFor(habitId: number | null): TodayEntry | null {
    if (habitId === null || !isToday) return null;
    return today?.entries.find((e) => e.habitId === habitId) ?? null;
  }

  async function run<T>(action: () => Promise<T>): Promise<T | null> {
    setBusy(true);
    setError(null);
    try {
      return await action();
    } catch (err) {
      setError(errorMessage(err));
      return null;
    } finally {
      setBusy(false);
    }
  }

  const setPending = (id: number, on: boolean) =>
    setPendingIds((current) => {
      const next = new Set(current);
      if (on) next.add(id);
      else next.delete(id);
      return next;
    });

  const patchBlock = (id: number, patch: Partial<PlanBlock>) =>
    queryClient.setQueryData<PlanDay>(keys.plan(date), (current) =>
      current && { ...current, blocks: current.blocks.map((b) => (b.id === id ? { ...b, ...patch } : b)) },
    );

  function startSelecting() {
    setEditing(null);
    setSelecting(true);
  }

  function stopSelecting() {
    setSelecting(false);
    setSelectedIds(new Set());
  }

  const goTo = (next: string) => {
    stopSelecting();
    // Today keeps one cache entry however it is reached.
    setDate(day && next === day.today ? null : next);
  };

  async function addBlock(title: string, endMinute: number, habitId: number | null, taskId: number | null): Promise<boolean> {
    if (!day) return false;
    const ok = await run(async () => {
      await api<PlanBlock>(`/api/plan?date=${day.date}`, { method: "POST", body: { title, endMinute, habitId, taskId } });
      await refetchDay();
      return true;
    });
    return ok === true;
  }

  async function saveBlock(id: number, title: string, endMinute: number, habitId: number | null, taskId: number | null): Promise<boolean> {
    if (!day) return false;
    const ok = await run(async () => {
      await api<PlanBlock>(`/api/plan/${id}`, { method: "PUT", body: { title, endMinute, habitId, taskId } });
      await refetchDay();
      setEditing(null);
      return true;
    });
    return ok === true;
  }

  /** A preference, not a plan change: lands at once, bounces back on failure. */
  async function toggleMuted(habit: Habit) {
    const muted = !habit.plannerMuted;
    const patch = (value: boolean) =>
      queryClient.setQueryData<Habit[]>(keys.habits, (cur) =>
        cur?.map((h) => (h.id === habit.id ? { ...h, plannerMuted: value } : h)),
      );
    patch(muted);
    try {
      await api<Habit>(`/api/habits/${habit.id}/planner-muted`, { method: "PUT", body: { muted } });
    } catch (err) {
      patch(!muted);
      setError(errorMessage(err));
    }
  }

  /**
   * Ticking a block off answers its habit's daily question too — a planned
   * habit is never ticked twice. Only on today's plan, only while still
   * unanswered; un-ticking leaves the check-in standing (it cannot be undone).
   */
  async function toggleDone(block: PlanBlock) {
    if (!day || pendingIds.has(block.id)) return;
    const done = !block.done;
    const entry = entryFor(block.habitId);

    patchBlock(block.id, { done });
    setPending(block.id, true);
    setError(null);
    if (done) void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});

    try {
      const saved = await api<PlanBlock>(`/api/plan/${block.id}/done`, { method: "PUT", body: { done } });
      patchBlock(block.id, saved);
      // The line IS the task: the server ticked it along.
      if (block.taskId !== null) void invalidate(keys.tasks).catch(() => {});
    } catch (err) {
      patchBlock(block.id, { done: block.done });
      setError(errorMessage(err));
      setPending(block.id, false);
      return;
    }

    try {
      if (done && entry?.todayStatus === "PENDING") await checkIn(entry.habitId, entry.name);
    } catch (err) {
      setError(errorMessage(err, "Could not check that habit in"));
    } finally {
      setPending(block.id, false);
    }
  }

  function removeBlock(block: PlanBlock) {
    if (!day) return;
    Alert.alert("Delete this line?", plainText(block.title), [
      { text: "Cancel", style: "cancel" },
      {
        text: "Delete",
        style: "destructive",
        onPress: () =>
          void run(async () => {
            await api(`/api/plan/${block.id}`, { method: "DELETE" });
            await refetchDay();
          }),
      },
    ]);
  }

  async function shiftSelected(delta: number) {
    if (!day) return;
    const ids = blocks.filter((b) => selectedIds.has(b.id)).map((b) => b.id);
    if (ids.length === 0) return;
    await run(async () => {
      const result = await api<PlanShiftResult>("/api/plan/shift", { method: "POST", body: { blockIds: ids, deltaMinutes: delta } });
      setDay(result.day);
      setNotice(shiftNotice(ids.length, delta, result.appliedMinutes));
    });
  }

  /** Removes every picked line at once — after one confirmation. */
  function deleteSelected() {
    if (!day) return;
    const ids = blocks.filter((b) => selectedIds.has(b.id)).map((b) => b.id);
    if (ids.length === 0) return;
    Alert.alert(ids.length === 1 ? "Delete the picked line?" : `Delete the ${ids.length} picked lines?`, undefined, [
      { text: "Cancel", style: "cancel" },
      {
        text: "Delete",
        style: "destructive",
        onPress: () =>
          void run(async () => {
            const fresh = await api<PlanDay>("/api/plan/delete", { method: "POST", body: { blockIds: ids } });
            setDay(fresh);
            setSelectedIds(new Set());
            setNotice(ids.length === 1 ? "Deleted 1 line" : `Deleted ${ids.length} lines`);
            if (blocks.some((b) => ids.includes(b.id) && b.taskId !== null)) void invalidate(keys.tasks).catch(() => {});
          }),
      },
    ]);
  }

  /**
   * Ticks (or unticks) every picked line. Lines already in that state are
   * left alone, and habits a tick finishes are checked in together, in one
   * request — the same as ticking them one by one would do.
   */
  async function setSelectedDone(done: boolean) {
    if (!day) return;
    const targets = blocks.filter((b) => selectedIds.has(b.id) && b.done !== done);
    if (targets.length === 0) return;
    const ok = await run(async () => {
      const saved = await Promise.all(
        targets.map((b) => api<PlanBlock>(`/api/plan/${b.id}/done`, { method: "PUT", body: { done } })),
      );
      saved.forEach((block) => patchBlock(block.id, block));
      return true;
    });
    if (!ok) {
      // Some may have landed before the failure: the server has the truth.
      void refetchDay();
      return;
    }
    if (done) void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
    // A line pulled from the tasks list ticks its task too.
    if (targets.some((b) => b.taskId !== null)) void invalidate(keys.tasks).catch(() => {});

    const habitIds = done
      ? [
          ...new Set(
            targets
              .map((b) => entryFor(b.habitId))
              .filter((e): e is TodayEntry => e?.todayStatus === "PENDING")
              .map((e) => e.habitId),
          ),
        ]
      : [];
    const lines = `${targets.length} line${targets.length === 1 ? "" : "s"}`;
    const verb = done ? "Marked" : "Unmarked";
    if (habitIds.length === 0) {
      setNotice(`${verb} ${lines}`);
      return;
    }
    try {
      const result = await api<CheckinResult>("/api/checkins", {
        method: "POST",
        body: { entries: habitIds.map((habitId) => ({ habitId, done: true })) },
      });
      setNotice(
        `${verb} ${lines} · ${habitIds.length} habit${habitIds.length === 1 ? "" : "s"} checked in · ${
          result.earnedPoints > 0 ? "+" : ""
        }${result.earnedPoints} points`,
      );
      void Promise.all([invalidate(keys.today, keys.habits, ["history"]), refreshUser()]).catch(() => {});
    } catch (err) {
      setError(errorMessage(err, "Could not check those habits in"));
    }
  }

  async function copyFrom(from: string) {
    if (!day) return;
    await run(async () => {
      const copied = await api<PlanDay>(`/api/plan/copy?date=${day.date}`, { method: "POST", body: { from } });
      setDay(copied);
    });
  }

  /** Lays a preset out on the (empty) day being looked at. */
  async function applyPreset(preset: PlanPreset) {
    if (!day) return;
    // Closed first, so a refusal lands in the screen's banner, in plain sight.
    setPresetsOpen(false);
    await run(async () => {
      const applied = await api<PlanDay>(`/api/plan/apply-preset?date=${day.date}`, {
        method: "POST",
        body: { presetId: preset.id },
      });
      setDay(applied);
      setNotice(`Started from "${preset.name}" — change anything you like`);
    });
  }

  /**
   * Keeps a day's plan — the one being looked at or any earlier one — as a new
   * preset. Errors are the sheet's to show.
   */
  async function saveDayAsPreset(name: string, from: string) {
    if (!day) return;
    const saved = await api<PlanPreset>("/api/plan/presets/from-day", { method: "POST", body: { name, date: from } });
    await invalidate(keys.presets);
    setNotice(
      from === day.date ? `Saved as the preset "${saved.name}"` : `${dayLabel(from, day.today)} saved as the preset "${saved.name}"`,
    );
  }

  /** The one bridge to the game. */
  async function checkIn(habitId: number, name: string) {
    const result = await api<CheckinResult>("/api/checkins", { method: "POST", body: { entries: [{ habitId, done: true }] } });
    setNotice(
      result.earnedPoints === 0
        ? `${plainText(name)} was already counted for today`
        : `${plainText(name)} checked in · ${result.earnedPoints > 0 ? "+" : ""}${result.earnedPoints} points`,
    );
    void Promise.all([invalidate(keys.today, keys.habits, ["history"]), refreshUser()]).catch(() => {});
  }

  if (!day) {
    return dayQuery.error ? (
      <Screen onRefresh={reload}>
        <Banner>{errorMessage(dayQuery.error, "Could not load your plan")}</Banner>
      </Screen>
    ) : (
      <SkeletonScreen cards={5} />
    );
  }

  const suggestedMinute =
    blocks.length === 0
      ? Math.min(DAY_MINUTES - 1, Math.ceil(nowMinute / 5) * 5)
      : Math.min(DAY_MINUTES - 1, blocks[blocks.length - 1].endMinute + 10);
  const amber = isDark ? tw.amber[400] : tw.amber[600];

  const overlay = (
    <>
      {selecting && (
        <SelectBar
          selectedCount={selectedIds.size}
          totalCount={blocks.length}
          amount={shiftAmount}
          busy={busy}
          onAmount={setShiftAmount}
          onSelectAll={() => setSelectedIds(new Set(blocks.map((b) => b.id)))}
          onClear={() => setSelectedIds(new Set())}
          onShift={shiftSelected}
          onMarkDone={(done) => void setSelectedDone(done)}
          onDelete={deleteSelected}
          onDone={stopSelecting}
        />
      )}
      {/* The way into select mode, within thumb's reach however far the plan is scrolled. */}
      {!selecting && blocks.length > 0 && (
        <View style={{ position: "absolute", right: 84, bottom: 24 }}>
          <Btn
            size="sm"
            variant="ghost"
            label="Select"
            icon={<ListChecks size={15} color={c.ink} />}
            onPress={startSelecting}
            accessibilityLabel="Pick lines to move them in time, tick them off or delete them together"
            style={{ backgroundColor: c.surface, minHeight: 40, borderRadius: 20, elevation: 4, shadowColor: "#000", shadowOpacity: 0.18, shadowRadius: 6 }}
          />
        </View>
      )}
      {!selecting && (
        <View style={{ position: "absolute", right: 16, bottom: 16 }}>
          <IconBtn label="Add a line" onPress={() => setComposing(true)} size={56} style={{ backgroundColor: c.accent, elevation: 6, shadowColor: "#000", shadowOpacity: 0.25, shadowRadius: 8 }}>
            <Plus size={26} color="#fff" />
          </IconBtn>
        </View>
      )}
      <PresetsSheet
        open={presetsOpen}
        onClose={() => setPresetsOpen(false)}
        presets={presets}
        habits={habits}
        dayHasPlan={blocks.length > 0}
        date={day.date}
        plannedDates={day.plannedDates}
        labelDay={(iso) => dayOptionLabel(iso, day.today)}
        busy={busy}
        onChanged={() => invalidate(keys.presets)}
        onApply={applyPreset}
        onSaveDay={saveDayAsPreset}
      />
      <Sheet open={composing} onClose={() => setComposing(false)} tall>
        <BlockFields
          key={`${day.date}-${composing}`}
          habits={habits}
          busy={busy}
          suggestedMinute={suggestedMinute}
          plannedHabitIds={blocks.map((b) => b.habitId).filter((id): id is number => id !== null)}
          tasks={openTasks}
          plannedTaskIds={blocks.map((b) => b.taskId).filter((id): id is number => id !== null)}
          today={today}
          isToday={isToday}
          onSubmit={addBlock}
          onCancel={() => setComposing(false)}
          onToggleMuted={toggleMuted}
        />
      </Sheet>
      <Sheet open={editing !== null} onClose={() => setEditing(null)} tall>
        {editing && (
          <BlockFields
            key={editing.id}
            habits={habits}
            initial={editing}
            busy={busy}
            onSubmit={(title, endMinute, habitId, taskId) => saveBlock(editing.id, title, endMinute, habitId, taskId)}
            onCancel={() => setEditing(null)}
            onToggleMuted={toggleMuted}
          />
        )}
      </Sheet>
    </>
  );

  return (
    <Screen onRefresh={reload} overlay={overlay} contentStyle={{ paddingBottom: selecting ? 320 : 110 }}>
      <ScreenHeader
        title="Daily plan"
        subtitle={`${dayLabel(day.date, day.today)} · ${parseIso(day.date).toLocaleDateString(DATE_LOCALE, {
          weekday: "long",
          day: "numeric",
          month: "long",
        })}`}
        actions={
          <Btn
            size="sm"
            variant="ghost"
            label="Presets"
            icon={<LayoutTemplate size={14} color={c.ink} />}
            onPress={() => setPresetsOpen(true)}
            accessibilityLabel="Day presets: start a day from a template, or keep this day or a past one as one"
          />
        }
      />

      <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
        <IconBtn label="Previous day" onPress={() => goTo(shiftIso(day.date, -1))} bordered size={40}>
          <ChevronLeft size={18} color={c.inkSoft} />
        </IconBtn>
        <View style={{ flex: 1 }}>
          <DateTimeInput
            mode="date"
            compact
            value={parseIso(day.date)}
            onChange={(d) => goTo(toIso(d))}
            accessibilityLabel="Jump to a day"
          />
        </View>
        {!isToday && <Btn size="sm" variant="ghost" label="Today" onPress={() => goTo(day.today)} />}
        <IconBtn label="Next day" onPress={() => goTo(shiftIso(day.date, 1))} bordered size={40}>
          <ChevronRight size={18} color={c.inkSoft} />
        </IconBtn>
      </View>

      {blocks.length > 0 && (
        <View style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
          <View style={{ flex: 1, height: 6, borderRadius: 3, backgroundColor: c.track, overflow: "hidden" }}>
            <View style={{ width: `${(doneCount / blocks.length) * 100}%`, height: "100%", backgroundColor: tw.emerald[500] }} />
          </View>
          <Txt variant="tiny" color="soft" tabular>
            <Txt variant="tiny" weight="700" color={donePercent === 100 ? tw.emerald[600] : "soft"}>
              {donePercent}%
            </Txt>{" "}
            {doneCount}/{blocks.length}
          </Txt>
        </View>
      )}

      {error && <Banner onClose={() => setError(null)}>{error}</Banner>}
      {notice && (
        <Banner tone="success" onClose={() => setNotice(null)}>
          <View style={{ flexDirection: "row", alignItems: "center", gap: 5 }}>
            <Sparkles size={13} color={tw.emerald[600]} />
            <Txt variant="small" color={isDark ? tw.emerald[300] : tw.emerald[800]} style={{ flex: 1 }}>
              {notice}
            </Txt>
          </View>
        </Banner>
      )}

      {blocks.length === 0 ? (
        <EmptyDay
          plannedDates={day.plannedDates}
          date={day.date}
          today={day.today}
          busy={busy}
          onCopy={copyFrom}
          onAdd={() => setComposing(true)}
          presets={presets}
          onApplyPreset={applyPreset}
          onOpenPresets={() => setPresetsOpen(true)}
        />
      ) : (
        <View>
          {slots.map((slot, index) => {
            const previous = slots[index - 1];
            const length = previous === undefined ? null : position(slot.endMinute) - position(previous.endMinute);
            const current = index === currentIndex;
            const leftOfIt = position(slot.endMinute) - nowPosition;
            return (
              <View key={slot.endMinute} style={{ flexDirection: "row", gap: 8 }}>
                <View style={{ width: 50, alignItems: "flex-end", paddingTop: 8 }}>
                  <Txt variant="small" weight="700" tabular color={current ? amber : "ink"}>
                    {formatMinute(slot.endMinute)}
                  </Txt>
                  {length !== null && length > 0 && (
                    <Txt variant="tiny" color="faint">
                      {formatGap(length)}
                    </Txt>
                  )}
                  {current && leftOfIt > 0 && (
                    <Txt variant="tiny" weight="600" color={amber}>
                      {formatGap(leftOfIt)} left
                    </Txt>
                  )}
                  {slot.items.length > 1 && (
                    <Txt variant="tiny" color="faint">
                      ×{slot.items.length}
                    </Txt>
                  )}
                </View>
                <View style={{ flex: 1 }}>
                  {slot.items.map((block, itemIndex) => (
                    <BlockRow
                      key={block.id}
                      block={block}
                      habit={habits.find((h) => h.id === block.habitId) ?? null}
                      entry={entryFor(block.habitId)}
                      current={current}
                      last={index === slots.length - 1 && itemIndex === slot.items.length - 1}
                      attachedAbove={itemIndex > 0}
                      attachedBelow={itemIndex < slot.items.length - 1}
                      selecting={selecting}
                      selected={selectedIds.has(block.id)}
                      pending={pendingIds.has(block.id)}
                      busy={busy}
                      onToggleDone={() => toggleDone(block)}
                      onToggleSelect={() =>
                        setSelectedIds((cur) => {
                          const next = new Set(cur);
                          if (!next.delete(block.id)) next.add(block.id);
                          return next;
                        })
                      }
                      onEdit={() => setEditing(block)}
                      onDelete={() => removeBlock(block)}
                    />
                  ))}
                </View>
              </View>
            );
          })}
          {isToday && currentIndex === -1 && <NowLine minute={nowMinute} />}
        </View>
      )}
    </Screen>
  );
}

/** A day with nothing on it yet — and the fastest way out of that. */
function EmptyDay({
  plannedDates,
  date,
  today,
  busy,
  onCopy,
  onAdd,
  presets,
  onApplyPreset,
  onOpenPresets,
}: {
  plannedDates: string[];
  date: string;
  today: string;
  busy: boolean;
  onCopy: (from: string) => void;
  onAdd: () => void;
  presets: PlanPreset[];
  onApplyPreset: (preset: PlanPreset) => void;
  onOpenPresets: () => void;
}) {
  const { c } = useTheme();
  // Yesterday is the usual answer: the most recent planned day before this one.
  const nearest = plannedDates.find((d) => d < date) ?? plannedDates[plannedDates.length - 1];
  const [source, setSource] = useState(nearest ?? "");
  const chosen = plannedDates.includes(source) ? source : (nearest ?? "");
  // Presets keep the order they were made in; the first is the one to hand.
  const [presetId, setPresetId] = useState<number | null>(null);
  const preset = presets.find((p) => p.id === presetId) ?? presets[0] ?? null;

  return (
    <View style={{ borderWidth: 1.5, borderStyle: "dashed", borderColor: c.lineStrong, borderRadius: 18, padding: 22, alignItems: "center", gap: 8 }}>
      <CalendarDays size={28} color={c.inkFaint} />
      <Txt weight="600">Nothing planned yet</Txt>
      <Txt variant="small" color="soft" center>
        Add the first line — what you are doing and the time it is done. Each line runs from the end of the one above it.
      </Txt>
      <Txt variant="tiny" color="faint" center style={{ fontFamily: "monospace", lineHeight: 18 }}>
        {"(12:00) Planning\n(12:10) prayer\n(12:20) Write dailies"}
      </Txt>
      {/* A preset is what the day was meant to look like, so it comes first. */}
      {preset ? (
        <View style={{ alignSelf: "stretch", gap: 8, marginTop: 4 }}>
          <SelectField
            title="Start from a preset"
            value={preset.id}
            onChange={setPresetId}
            icon={<LayoutTemplate size={15} color={c.inkFaint} />}
            options={presets.map((p) => ({ value: p.id, label: p.name, hint: presetSummary(p) }))}
          />
          <Btn label="Start from this preset" icon={<LayoutTemplate size={15} color="#fff" />} onPress={() => onApplyPreset(preset)} loading={busy} />
        </View>
      ) : null}
      <Btn
        variant={preset ? "ghost" : "primary"}
        label="Add the first line"
        icon={<Plus size={15} color={preset ? c.ink : "#fff"} />}
        onPress={onAdd}
        style={{ alignSelf: "stretch", marginTop: 4 }}
      />
      {!preset && (
        <Btn variant="plain" size="sm" label="Make a preset for the kinds of day you live" icon={<LayoutTemplate size={14} color={c.inkSoft} />} onPress={onOpenPresets} />
      )}
      {chosen ? (
        <View style={{ alignSelf: "stretch", gap: 8, marginTop: 6 }}>
          <Txt variant="label">Or copy a day you already planned</Txt>
          <SelectField
            title="Copy from"
            value={chosen}
            onChange={setSource}
            options={plannedDates.map((d) => ({ value: d, label: dayOptionLabel(d, today) }))}
          />
          <Btn variant="ghost" label="Copy this day" icon={<Copy size={14} color={c.ink} />} onPress={() => onCopy(chosen)} loading={busy} />
        </View>
      ) : null}
    </View>
  );
}

/** Reached with the setting off — explain, then point at the switch. */
function PlannerOff() {
  return (
    <Screen>
      <Card style={{ alignItems: "center", gap: 8, padding: 24, marginTop: 24 }}>
        <ClipboardList size={32} color={tw.amber[600]} />
        <Txt weight="600">The daily plan is off</Txt>
        <Txt variant="small" color="soft" center>
          Turn it on to lay your day out hour by hour and pull habits straight into the timeline.
        </Txt>
        <Btn label="Open settings" onPress={() => router.navigate("/settings")} style={{ marginTop: 6, alignSelf: "stretch" }} />
      </Card>
    </Screen>
  );
}
