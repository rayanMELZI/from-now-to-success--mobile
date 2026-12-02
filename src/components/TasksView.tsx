import { Fragment, useState, type ReactNode } from "react";
import { Alert, Pressable, View } from "react-native";
import { router } from "expo-router";
import { ChevronRight, CircleCheckBig, FolderInput, Pencil, Plus, Tag, Trash2 } from "lucide-react-native";
import { errorMessage } from "@/lib/api";
import { invalidate, keys, useRefreshOnFocus, useTaskList } from "@/lib/queries";
import { plainText } from "@/lib/richText";
import type { Task, TaskGroup } from "@/lib/types";
import { tw, useTheme } from "@/lib/theme";
import { usePersistentState } from "@/lib/usePersistentState";
import { TagChip, TagChooser, groupByTag, type CreateTag } from "./TagParts";
import { TagFilter, TagManager, type SortBy } from "./TagManager";
import { TaskEditor, TaskQuickAdd, TaskRow, taskActions, type GroupOptions, type TagOptions } from "./TaskParts";
import { GroupChooser, GroupDot, GroupForm, type CreateGroup } from "./GroupParts";
import { Banner, Card } from "./ui/Card";
import { Btn, IconBtn } from "./ui/Button";
import { Disclosure } from "./ui/Disclosure";
import { Screen, ScreenHeader } from "./ui/Screen";
import { Sheet } from "./ui/Sheet";
import { SkeletonScreen } from "./ui/Skeleton";
import { Txt } from "./ui/Txt";

/** The whole list: quick add, what is open, what is finished. */
export function TasksView() {
  const { c } = useTheme();
  const query = useTaskList();
  const list = query.data ?? null;
  useRefreshOnFocus(keys.tasks);
  const [editing, setEditing] = useState<Task | null>(null);
  const [taggingId, setTaggingId] = useState<number | null>(null);
  const [movingId, setMovingId] = useState<number | null>(null);
  // The group being edited, "new" for the blank form, null when closed.
  const [editingGroup, setEditingGroup] = useState<TaskGroup | "new" | null>(null);
  const [folded, setFolded] = usePersistentState<number[]>("tasks-groups-folded", []);
  const [filterId, setFilterId] = useState<number | null>(null);
  const [managing, setManaging] = useState(false);
  // Groups first until a choice is made: that is what they are for.
  const [sortBy, setSortBy] = usePersistentState<SortBy>("tasks-sort", "group");
  const [error, setError] = useState<string | null>(null);

  const reload = () => invalidate(keys.tasks);

  /** Runs one change and says whether it went through. */
  async function run(action: Promise<string | null>): Promise<boolean> {
    setError(null);
    const failed = await action;
    if (failed) setError(failed);
    return failed === null;
  }

  function remove(task: Task) {
    Alert.alert("Delete this task?", plainText(task.title), [
      { text: "Cancel", style: "cancel" },
      {
        text: "Delete",
        style: "destructive",
        onPress: () => {
          setEditing(null);
          void run(taskActions.remove(task.id));
        },
      },
    ]);
  }

  function clearDone() {
    Alert.alert("Clear finished tasks?", "They are removed for good.", [
      { text: "Cancel", style: "cancel" },
      { text: "Clear", style: "destructive", onPress: () => void run(taskActions.clearDone()) },
    ]);
  }

  if (!list) {
    return query.error ? (
      <Screen onRefresh={reload}>
        <Banner>{errorMessage(query.error, "Could not load your tasks")}</Banner>
      </Screen>
    ) : (
      <SkeletonScreen cards={4} />
    );
  }

  const overdue = list.open.filter((t) => t.dueDate !== null && t.dueDate < list.today).length;
  // An offline copy saved before groups existed has none.
  const allGroups = list.groups ?? [];
  // A view with nothing to sort by falls back to dates.
  const view: SortBy =
    (sortBy === "tag" && list.tags.length === 0) || (sortBy === "group" && allGroups.length === 0) ? "date" : sortBy;
  // A filter on a tag that has since been deleted simply falls away.
  const filter = list.tags.find((t) => t.id === filterId) ?? null;
  const matches = (task: Task) => filter === null || task.tags.some((t) => t.id === filter.id);
  const open = list.open.filter(matches);
  const done = list.done.filter(matches);
  const groups = view === "tag" ? groupByTag(open, list.tags) : [{ tag: null, tasks: open }];
  const showHeads = groups.length > 1 || (view === "tag" && groups[0]?.tag != null);
  // Read from the list, so the checklist follows each tick as it lands.
  const tagging = list.open.find((t) => t.id === taggingId) ?? null;
  const moving = list.open.find((t) => t.id === movingId) ?? null;
  const groupOf = (task: Task) => allGroups.find((g) => g.id === task.groupId) ?? null;
  // The group view: every group (those with nothing matching a tag filter
  // left out), then whatever sits in none.
  const sections = allGroups
    .map((group) => ({ group, tasks: open.filter((t) => t.groupId === group.id) }))
    .filter(({ tasks }) => filter === null || tasks.length > 0);
  const loose = open.filter((t) => !allGroups.some((g) => g.id === t.groupId));
  const toggleFolded = (id: number) => setFolded(folded.includes(id) ? folded.filter((x) => x !== id) : [...folded, id]);

  const createTag: CreateTag = async (name, color) => {
    setError(null);
    const made = await taskActions.addTag(name, color);
    if (made.error) setError(made.error);
    return made.tag;
  };
  const tagOptions: TagOptions = {
    tags: list.tags,
    onCreate: createTag,
    error,
    onDismissError: () => setError(null),
  };
  const createGroup: CreateGroup = async (name, color) => {
    setError(null);
    const made = await taskActions.addGroup(name, color);
    if (made.error) setError(made.error);
    return made.group;
  };
  const groupOptions: GroupOptions = {
    groups: allGroups,
    onCreate: createGroup,
    error,
    onDismissError: () => setError(null),
  };
  // A sheet covers the screen's banner: it shows the error itself.
  const sheetOpen = editing !== null || tagging !== null || moving !== null || editingGroup !== null || managing;

  /** One open task with its actions; in the group view its group goes without saying. */
  const openRow = (task: Task, index: number) => (
    <View key={task.id} style={index > 0 ? { borderTopWidth: 1, borderTopColor: c.line } : undefined}>
      <TaskRow
        task={task}
        today={list.today}
        group={view === "group" ? null : groupOf(task)}
        onToggle={() => void run(taskActions.toggleDone(task))}
        onPress={() => setEditing(task)}
      >
        <IconBtn label={`Move ${plainText(task.title)} to a group`} onPress={() => setMovingId(task.id)} size={34}>
          <FolderInput size={15} color={c.inkFaint} />
        </IconBtn>
        <IconBtn label={`Tag ${plainText(task.title)}`} onPress={() => setTaggingId(task.id)} size={34}>
          <Tag size={15} color={c.inkFaint} />
        </IconBtn>
        <IconBtn label={`Delete ${plainText(task.title)}`} onPress={() => remove(task)} size={34}>
          <Trash2 size={15} color={c.inkFaint} />
        </IconBtn>
      </TaskRow>
    </View>
  );

  return (
    <Screen
      onRefresh={reload}
      overlay={
        <>
          <Sheet open={editing !== null} onClose={() => setEditing(null)}>
            {editing && (
              <View style={{ gap: 12 }}>
                <TaskEditor
                  key={editing.id}
                  task={editing}
                  today={list.today}
                  tagOptions={tagOptions}
                  groupOptions={editing.done ? undefined : groupOptions}
                  onCancel={() => setEditing(null)}
                  onDelete={() => remove(editing)}
                  onSave={async (title, dueDate, tagIds, groupId) => {
                    const saved = await run(taskActions.update(editing.id, title, dueDate, tagIds));
                    const moved =
                      saved && groupId !== undefined && groupId !== (editing.groupId ?? null)
                        ? await run(taskActions.setGroup(editing, groupId))
                        : saved;
                    if (moved) setEditing(null);
                  }}
                />
                {error && <Banner onClose={() => setError(null)}>{error}</Banner>}
              </View>
            )}
          </Sheet>
          <TagChooser
            open={tagging !== null}
            onClose={() => setTaggingId(null)}
            title={tagging ? `Tag “${plainText(tagging.title)}”` : "Tags"}
            tags={list.tags}
            selected={tagging?.tags.map((t) => t.id) ?? []}
            onChange={(ids) => {
              if (tagging) void run(taskActions.setTags(tagging, ids));
            }}
            onCreate={createTag}
            error={error}
            onDismissError={() => setError(null)}
          />
          <GroupChooser
            open={moving !== null}
            onClose={() => setMovingId(null)}
            title={moving ? `Move “${plainText(moving.title)}”` : "Group"}
            groups={allGroups}
            selected={moving?.groupId ?? null}
            onChange={(id) => {
              if (moving) void run(taskActions.setGroup(moving, id));
            }}
            onCreate={createGroup}
            error={error}
            onDismissError={() => setError(null)}
          />
          <Sheet open={editingGroup !== null} onClose={() => setEditingGroup(null)} tall>
            {editingGroup !== null && (
              <GroupForm
                key={editingGroup === "new" ? "new" : editingGroup.id}
                group={editingGroup === "new" ? null : editingGroup}
                groups={allGroups}
                openCount={editingGroup === "new" ? 0 : list.open.filter((t) => t.groupId === editingGroup.id).length}
                error={error}
                onDismissError={() => setError(null)}
                onSave={async (name, note, color) => {
                  setError(null);
                  if (editingGroup === "new") {
                    const made = await taskActions.addGroup(name, color, note);
                    if (made.error) setError(made.error);
                    else {
                      setEditingGroup(null);
                      setSortBy("group");
                    }
                  } else if (await run(taskActions.updateGroup(editingGroup.id, name, note, color))) {
                    setEditingGroup(null);
                  }
                }}
                onDelete={async (withTasks) => {
                  if (editingGroup !== "new" && (await run(taskActions.removeGroup(editingGroup.id, withTasks)))) {
                    setEditingGroup(null);
                  }
                }}
                onClose={() => setEditingGroup(null)}
              />
            )}
          </Sheet>
          <Sheet open={managing} onClose={() => setManaging(false)} tall>
            <TagManager
              tags={list.tags}
              error={error}
              onDismissError={() => setError(null)}
              onCreate={createTag}
              onUpdate={(id, name, color) => run(taskActions.updateTag(id, name, color))}
              onRemove={(id) => run(taskActions.removeTag(id))}
              onClose={() => setManaging(false)}
            />
          </Sheet>
        </>
      }
    >
      <ScreenHeader
        title="Tasks"
        subtitle={
          list.open.length === 0
            ? "Nothing waiting on you."
            : `${list.open.length} to get done${overdue > 0 ? ` · ${overdue} overdue` : ""}`
        }
      />

      {error && !sheetOpen && <Banner onClose={() => setError(null)}>{error}</Banner>}

      <Card>
        <TaskQuickAdd
          today={list.today}
          tagOptions={tagOptions}
          groupOptions={groupOptions}
          onAdd={(title, dueDate, tagIds, groupId) => run(taskActions.add(title, dueDate, tagIds, groupId))}
        />
      </Card>

      <TagFilter
        tags={list.tags}
        hasGroups={allGroups.length > 0}
        value={filter?.id ?? null}
        onChange={setFilterId}
        sortBy={view}
        onSort={setSortBy}
        onManage={() => setManaging(true)}
        onNewGroup={() => setEditingGroup("new")}
      />

      {view === "group" && (sections.length > 0 || open.length > 0) ? (
        <>
          {sections.map(({ group, tasks }) => (
            <GroupSection
              key={group.id}
              group={group}
              count={tasks.length}
              overdue={tasks.filter((t) => t.dueDate !== null && t.dueDate < list.today).length}
              folded={folded.includes(group.id)}
              onFold={() => toggleFolded(group.id)}
              onEdit={() => setEditingGroup(group)}
              quickAdd={
                <TaskQuickAdd
                  today={list.today}
                  tagOptions={tagOptions}
                  placeholder={`Add to ${group.name}…`}
                  onAdd={(title, dueDate, tagIds) => run(taskActions.add(title, dueDate, tagIds, group.id))}
                />
              }
            >
              {tasks.map(openRow)}
            </GroupSection>
          ))}
          {loose.length > 0 && (
            <Card style={{ paddingVertical: 6 }}>
              <View style={{ flexDirection: "row", alignItems: "center", gap: 8, paddingTop: 6, paddingBottom: 2 }}>
                <Txt variant="label">Not in a group</Txt>
                <Txt variant="tiny" weight="600" color="faint" tabular>
                  {loose.length}
                </Txt>
              </View>
              {loose.map(openRow)}
            </Card>
          )}
        </>
      ) : open.length > 0 ? (
        <Card style={{ paddingVertical: 6 }}>
          {groups.map(({ tag, tasks }, groupIndex) => (
            <Fragment key={tag?.id ?? "none"}>
              {showHeads && (
                <View
                  style={{
                    flexDirection: "row",
                    alignItems: "center",
                    gap: 8,
                    paddingTop: groupIndex === 0 ? 6 : 14,
                    paddingBottom: 2,
                  }}
                >
                  {tag ? <TagChip tag={tag} /> : <Txt variant="label">No tag</Txt>}
                  <Txt variant="tiny" weight="600" color="faint" tabular>
                    {tasks.length}
                  </Txt>
                </View>
              )}
              {tasks.map(openRow)}
            </Fragment>
          ))}
        </Card>
      ) : filter !== null && list.open.length > 0 ? (
        <Card style={{ alignItems: "center", padding: 22 }}>
          <View style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", justifyContent: "center", gap: 6 }}>
            <Txt variant="small" color="soft">
              Nothing open is tagged
            </Txt>
            <TagChip tag={filter} />
          </View>
        </Card>
      ) : (
        <Card style={{ alignItems: "center", gap: 8, padding: 22 }}>
          <CircleCheckBig size={28} color={tw.emerald[500]} />
          <Txt variant="small" color="soft" center>
            All clear. Add something above when it comes to mind.
          </Txt>
        </Card>
      )}

      {done.length > 0 && (
        <Card style={{ paddingVertical: 4 }}>
          <Disclosure title="Finished" count={done.length} storageKey="tasks-finished">
            {done.map((task, index) => (
              <View key={task.id} style={index > 0 ? { borderTopWidth: 1, borderTopColor: c.line } : undefined}>
                <TaskRow
                  task={task}
                  today={list.today}
                  group={groupOf(task)}
                  onToggle={() => void run(taskActions.toggleDone(task))}
                >
                  <IconBtn label={`Delete ${plainText(task.title)}`} onPress={() => remove(task)} size={34}>
                    <Trash2 size={15} color={c.inkFaint} />
                  </IconBtn>
                </TaskRow>
              </View>
            ))}
            <Btn variant="ghost" size="sm" label="Clear finished tasks" onPress={clearDone} style={{ marginTop: 6, marginBottom: 8 }} />
          </Disclosure>
        </Card>
      )}
    </Screen>
  );
}

/**
 * One group as a card: its name, count and note up top, its open tasks
 * below. It folds away to just the header, and adds tasks straight into
 * itself.
 */
function GroupSection({
  group,
  count,
  overdue,
  folded,
  onFold,
  onEdit,
  quickAdd,
  children,
}: {
  group: TaskGroup;
  count: number;
  overdue: number;
  folded: boolean;
  onFold: () => void;
  onEdit: () => void;
  quickAdd: ReactNode;
  children: ReactNode;
}) {
  const { c, isDark } = useTheme();
  const [adding, setAdding] = useState(false);
  return (
    <Card style={{ paddingVertical: 4 }}>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 2 }}>
        <Pressable
          onPress={onFold}
          accessibilityRole="button"
          accessibilityState={{ expanded: !folded }}
          accessibilityLabel={`${group.name}, ${count} open`}
          style={{ flex: 1, flexDirection: "row", alignItems: "center", gap: 8, minHeight: 44 }}
        >
          <ChevronRight size={16} color={c.inkFaint} style={{ transform: [{ rotate: folded ? "0deg" : "90deg" }] }} />
          <GroupDot group={group} size={16} />
          <Txt weight="600" numberOfLines={1} style={{ flexShrink: 1 }}>
            {group.name}
          </Txt>
          <View style={{ backgroundColor: c.surfaceSunken, borderRadius: 999, paddingHorizontal: 7, paddingVertical: 1 }}>
            <Txt variant="tiny" weight="600" color="soft" tabular>
              {count}
            </Txt>
          </View>
          {overdue > 0 && (
            <Txt variant="tiny" weight="500" color={isDark ? tw.rose[400] : tw.rose[600]}>
              {overdue} overdue
            </Txt>
          )}
        </Pressable>
        <IconBtn
          label={`Add a task to ${group.name}`}
          onPress={() => {
            setAdding(!adding);
            if (folded) onFold();
          }}
          size={36}
        >
          <Plus size={17} color={adding ? c.ink : c.inkSoft} />
        </IconBtn>
        <IconBtn label={`Edit the ${group.name} group`} onPress={onEdit} size={36}>
          <Pencil size={15} color={c.inkSoft} />
        </IconBtn>
      </View>
      {!folded && (
        <View style={{ borderTopWidth: 1, borderTopColor: c.line, paddingBottom: 2 }}>
          {group.note ? (
            <Txt variant="small" color="soft" style={{ paddingTop: 8 }}>
              {group.note}
            </Txt>
          ) : null}
          {adding && <View style={{ paddingTop: 10, paddingBottom: 4 }}>{quickAdd}</View>}
          {count > 0
            ? children
            : !adding && (
                <View style={{ flexDirection: "row", alignItems: "center", gap: 4, paddingVertical: 8 }}>
                  <Txt variant="small" color="faint">
                    Nothing left to do here.
                  </Txt>
                  <Btn variant="plain" size="sm" label="Add a task" onPress={() => setAdding(true)} />
                </View>
              )}
        </View>
      )}
    </Card>
  );
}

/** Reached with the setting off — explain, then point at the switch. */
export function TasksOff() {
  return (
    <Screen>
      <Card style={{ alignItems: "center", gap: 8, padding: 24, marginTop: 24 }}>
        <CircleCheckBig size={32} color={tw.amber[600]} />
        <Txt weight="600">Tasks are off</Txt>
        <Txt variant="small" color="soft" center>
          Turn them on to keep a list of one-off things to get done, and pull them straight into your daily plan.
        </Txt>
        <Btn label="Open settings" onPress={() => router.navigate("/settings")} style={{ marginTop: 6, alignSelf: "stretch" }} />
      </Card>
    </Screen>
  );
}
