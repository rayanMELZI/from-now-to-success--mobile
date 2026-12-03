import { useState } from "react";
import { Alert, Pressable, View } from "react-native";
import * as Haptics from "expo-haptics";
import { Check, Folder, Plus, Search, Trash2, X } from "lucide-react-native";
import { MAX_GROUPS, MAX_GROUP_NAME, MAX_GROUP_NOTE, type TagColor, type TaskGroup } from "@/lib/types";
import { useTheme } from "@/lib/theme";
import { TAG_SHADES, TagColorSwatches, nextTagColor } from "./TagParts";
import { Btn, IconBtn } from "./ui/Button";
import { Banner } from "./ui/Card";
import { Field, Labeled } from "./ui/Field";
import { Sheet } from "./ui/Sheet";
import { Txt } from "./ui/Txt";

export type CreateGroup = (name: string, color: TagColor) => Promise<TaskGroup | null>;

/** A group's colour as a small folder mark. */
export function GroupDot({ group, size = 12 }: { group: TaskGroup; size?: number }) {
  const color = TAG_SHADES[group.color].dot;
  return <Folder size={size} color={color} fill={color} fillOpacity={0.25} />;
}

/** The group a task sits in, as a quiet label: a folder mark and the name. */
export function GroupChip({ group, onRemove }: { group: TaskGroup; onRemove?: () => void }) {
  const { c } = useTheme();
  return (
    <View
      style={{
        flexDirection: "row",
        alignItems: "center",
        gap: 4,
        maxWidth: 200,
        ...(onRemove
          ? { borderWidth: 1, borderColor: c.line, borderRadius: 8, paddingLeft: 8, paddingRight: 4, paddingVertical: 3 }
          : null),
      }}
    >
      <GroupDot group={group} size={onRemove ? 13 : 11} />
      <Txt variant={onRemove ? "small" : "tiny"} weight="500" color="soft" numberOfLines={1} style={{ flexShrink: 1 }}>
        {group.name}
      </Txt>
      {onRemove && (
        <Pressable
          onPress={onRemove}
          hitSlop={8}
          accessibilityRole="button"
          accessibilityLabel={`Leave the ${group.name} group`}
          style={{ padding: 2, opacity: 0.75 }}
        >
          <X size={13} strokeWidth={3} color={c.inkSoft} />
        </Pressable>
      )}
    </View>
  );
}

/**
 * The groups to choose from, one at most, in a sheet: "No group" first, then
 * each group. The pick goes straight to onChange, so a saved task moves at
 * once. Typing filters the list; Enter picks the match, or makes the group.
 */
export function GroupChooser({
  open,
  onClose,
  title = "Put it in a group",
  groups,
  selected,
  onChange,
  onCreate,
  error,
  onDismissError,
}: {
  open: boolean;
  onClose: () => void;
  title?: string;
  groups: TaskGroup[];
  selected: number | null;
  onChange: (id: number | null) => void;
  onCreate: CreateGroup;
  error?: string | null;
  onDismissError?: () => void;
}) {
  const { c } = useTheme();
  const [query, setQuery] = useState("");
  const [busy, setBusy] = useState(false);
  const q = query.trim().toLowerCase();
  const shown = q ? groups.filter((g) => g.name.toLowerCase().includes(q)) : groups;
  const exact = groups.find((g) => g.name.toLowerCase() === q);
  const canCreate = q.length > 0 && !exact && groups.length < MAX_GROUPS;

  const close = () => {
    setQuery("");
    onClose();
  };

  function pick(id: number | null) {
    void Haptics.selectionAsync().catch(() => {});
    if (id !== selected) onChange(id);
    close();
  }

  async function create() {
    if (!canCreate || busy) return;
    setBusy(true);
    const group = await onCreate(query.trim(), nextTagColor(groups));
    setBusy(false);
    if (group) pick(group.id);
  }

  const row = (id: number | null, label: string, group: TaskGroup | null) => {
    const on = selected === id;
    return (
      <Pressable
        key={id ?? "none"}
        onPress={() => pick(id)}
        accessibilityRole="radio"
        accessibilityState={{ checked: on }}
        accessibilityLabel={label}
        style={({ pressed }) => ({
          flexDirection: "row",
          alignItems: "center",
          gap: 12,
          minHeight: 48,
          paddingHorizontal: 8,
          borderRadius: 10,
          backgroundColor: pressed ? c.surfaceSunken : "transparent",
        })}
      >
        <View style={{ width: 18, alignItems: "center" }}>{on && <Check size={16} strokeWidth={3} color={c.ink} />}</View>
        {group && <GroupDot group={group} size={15} />}
        <Txt color={group ? "ink" : "soft"} weight={on ? "600" : "400"} numberOfLines={1} style={{ flex: 1 }}>
          {label}
        </Txt>
      </Pressable>
    );
  };

  return (
    <Sheet open={open} onClose={close} tall>
      <View style={{ flexDirection: "row", alignItems: "center", marginBottom: 10 }}>
        <Txt variant="heading" numberOfLines={1} style={{ flex: 1 }}>
          {title}
        </Txt>
        <IconBtn label="Close" onPress={close} size={36}>
          <X size={18} color={c.inkSoft} />
        </IconBtn>
      </View>
      {error ? (
        <Banner onClose={onDismissError} style={{ marginBottom: 8 }}>
          {error}
        </Banner>
      ) : null}
      <Field
        value={query}
        onChangeText={setQuery}
        maxLength={MAX_GROUP_NAME}
        placeholder={groups.length > 0 ? "Find or make a group…" : "Name your first group…"}
        accessibilityLabel="Find or make a group"
        returnKeyType="done"
        submitBehavior="submit"
        onSubmitEditing={() => (exact ? pick(exact.id) : void create())}
        icon={<Search size={15} color={c.inkFaint} />}
      />
      <View style={{ marginTop: 6 }} accessibilityRole="radiogroup">
        {!q && row(null, "No group", null)}
        {shown.map((group) => row(group.id, group.name, group))}
        {canCreate && (
          <Pressable
            onPress={() => void create()}
            disabled={busy}
            accessibilityRole="button"
            style={({ pressed }) => ({
              flexDirection: "row",
              alignItems: "center",
              gap: 12,
              minHeight: 48,
              paddingHorizontal: 8,
              borderRadius: 10,
              backgroundColor: pressed ? c.surfaceSunken : "transparent",
              opacity: busy ? 0.5 : 1,
            })}
          >
            <Plus size={18} color={c.inkSoft} />
            <Txt color="soft" numberOfLines={1} style={{ flex: 1 }}>
              New group <Txt weight="600">“{query.trim()}”</Txt>
            </Txt>
          </Pressable>
        )}
        {q && shown.length === 0 && !canCreate && (
          <Txt variant="small" color="faint" style={{ padding: 8 }}>
            {groups.length >= MAX_GROUPS ? `${MAX_GROUPS} groups at most.` : "No group by that name."}
          </Txt>
        )}
      </View>
    </Sheet>
  );
}

/**
 * Name, note and colour of a group, new or saved. Deleting asks what to do
 * with its open tasks: keep them on the list, or let them go with it.
 */
export function GroupForm({
  group,
  groups,
  openCount,
  error,
  onDismissError,
  onSave,
  onDelete,
  onClose,
}: {
  group: TaskGroup | null;
  groups: TaskGroup[];
  /** Open tasks in it, so deleting can offer to take them along. */
  openCount: number;
  error: string | null;
  onDismissError: () => void;
  onSave: (name: string, note: string | null, color: TagColor) => Promise<void>;
  onDelete: (withTasks: boolean) => Promise<void>;
  onClose: () => void;
}) {
  const { c } = useTheme();
  const [name, setName] = useState(group?.name ?? "");
  const [note, setNote] = useState(group?.note ?? "");
  const [color, setColor] = useState<TagColor>(() => group?.color ?? nextTagColor(groups));
  const [busy, setBusy] = useState(false);
  const full = group === null && groups.length >= MAX_GROUPS;
  const valid = name.trim().length > 0 && !full;

  async function run(action: () => Promise<void>) {
    if (busy) return;
    setBusy(true);
    await action();
    setBusy(false);
  }
  const save = () => {
    if (valid) void run(() => onSave(name.trim(), note.trim() || null, color));
  };

  function confirmDelete() {
    if (!group) return;
    const tasks = `${openCount} open task${openCount === 1 ? "" : "s"}`;
    Alert.alert(
      `Delete the “${group.name}” group?`,
      openCount > 0 ? `It still holds ${tasks}.` : "It holds no open task.",
      openCount > 0
        ? [
            { text: "Cancel", style: "cancel" },
            { text: "Keep its tasks", onPress: () => void run(() => onDelete(false)) },
            { text: "With its tasks", style: "destructive", onPress: () => void run(() => onDelete(true)) },
          ]
        : [
            { text: "Cancel", style: "cancel" },
            { text: "Delete", style: "destructive", onPress: () => void run(() => onDelete(false)) },
          ],
    );
  }

  return (
    <View style={{ gap: 14 }}>
      <View style={{ flexDirection: "row", alignItems: "center" }}>
        <Txt variant="heading" style={{ flex: 1 }}>
          {group ? "Edit group" : "New group"}
        </Txt>
        <IconBtn label="Close" onPress={onClose} size={36}>
          <X size={18} color={c.inkSoft} />
        </IconBtn>
      </View>
      {group === null && (
        <Txt variant="small" color="soft">
          Gather the tasks that belong to the same problem, so that when you take it on everything it needs is in one
          place. A task sits in one group at most.
        </Txt>
      )}
      {error && <Banner onClose={onDismissError}>{error}</Banner>}
      <Labeled label="Name">
        <Field
          value={name}
          onChangeText={setName}
          maxLength={MAX_GROUP_NAME}
          autoFocus={group === null}
          placeholder="e.g. Move flat"
          accessibilityLabel="Group name"
          returnKeyType="done"
          submitBehavior="blurAndSubmit"
          onSubmitEditing={save}
        />
      </Labeled>
      <Labeled label="Note" hint="Optional — what it is about.">
        <Field
          value={note}
          onChangeText={setNote}
          maxLength={MAX_GROUP_NOTE}
          multiline
          placeholder="What it is about"
          accessibilityLabel="Note"
        />
      </Labeled>
      <Labeled label="Colour">
        <TagColorSwatches value={color} onChange={setColor} />
      </Labeled>
      {full && (
        <Txt variant="tiny" color="faint">
          {MAX_GROUPS} groups at most.
        </Txt>
      )}
      <View style={{ flexDirection: "row", gap: 8 }}>
        <Btn label={group ? "Save" : "Create group"} onPress={save} disabled={!valid} loading={busy} flex />
        <Btn label="Cancel" variant="ghost" onPress={onClose} />
      </View>
      {group && (
        <Btn variant="plain" label="Delete this group" icon={<Trash2 size={14} color={c.inkSoft} />} onPress={confirmDelete} />
      )}
    </View>
  );
}
