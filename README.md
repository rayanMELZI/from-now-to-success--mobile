# fromNowToSuccess — mobile

The Android/iOS app of [fromNowToSuccess](https://github.com/rayanMELZI/from-now-to-success),
the habit tracker where habits form a roadmap from "now" to "success" and each
habit's gauge fills toward validation.

It is a client of the same Spring Boot backend as the web app — same account,
same habits, same points. Nothing is stored only on the phone.

The daily plan and the tasks list are opt-in, from Settings › Extras. Each adds
its own tab; with both on, the tasks sit inside the Plan tab (Android's tab bar
holds five tabs at most), and a task can be pulled into a line of the plan —
ticking the line ticks the task.

## Features

- **Roadmap** — habits as islands on a map from "now" to "success" (pan,
  pinch-zoom) or as a searchable list; a habit unlocks once its prerequisites
  are validated.
- **Check-in** — answer each scheduled habit, or reset a timer habit's clock.
- **Plan** (opt-in) — lay the day out hour by hour and pull habits into it.
  - **Day presets** — named templates ("Workday", "Gym day") written line by
    line or saved from a day you planned: the one on screen or any past day,
    picked from a list. An empty day starts from a preset in one tap.
- **Tasks** (opt-in) — a to-do list; a task can be pulled into a line of the
  plan.
  - **Coloured tags** — up to 5 per task, 30 in all. The tag button on a row
    opens a checklist: each tick is saved at once, typing finds a tag and
    Enter makes a new one in the next unused colour.
  - **Groups** — gather the tasks about one problem ("Move flat"): a name, a
    note and a colour, one group per task, 50 in all. The **By group** view
    shows each group as a card that folds away (remembered on the phone), with
    its own add button and editor; deleting a group keeps its tasks or takes
    its open ones with it. A task moves from its folder button, its editor, or
    is added straight into a group from the quick add.
  - Filter by a tag, view **by group**, **by date** or **by tag** (remembered
    on the phone), and rename, recolour or delete tags from the Tags sheet.
- **Stats** — points, level, streaks and the last 30 days.
- **Your data** — Settings › Your data downloads everything you have put in
  (habits, check-ins and reasons, timer runs, plans, presets, tasks), as a ZIP
  of spreadsheet-ready CSV files plus the JSON, or the JSON alone, and opens
  the share sheet to save or send it.
- **Formatted text** everywhere you write: habit names and notes, plan lines,
  task titles and the reason for a miss. While typing, a bar under the field
  makes the selected words **bold**, _italic_, ~~struck~~, underlined or
  coloured — or, with nothing selected, what you type next. Text is stored
  with light marks (`**bold**`, `_italic_`, `~~struck~~`, `++underlined++`,
  `{red:coloured}`), the same as the web app, and the marks count towards each
  field's length limit. The roadmap canvas shows names as plain words.
- **Archive** — put a habit you no longer need away with every habit that
  depends on it. It leaves the map, the check-in, the plan picker and the
  stats, but keeps its gauge, streaks and history; the "Archived" section
  under the roadmap (as a map or a list) brings a branch back. The time away
  never counts as missed, and a timer resumes where its clock stood.
- **Offline** — every screen opens on its last saved copy and refreshes
  behind the scenes.

## Download

Get the latest `.apk` from the [Releases](../../releases/latest) page and open it
on your phone (Android 8 or newer). Android asks you to allow installing apps
from your browser or file manager.

**Updates itself.** The app checks GitHub's latest release when it opens (and
every few hours after), downloads the new APK and installs it. The first update
asks you to tap Update once in Android's dialog; after that, Android 12+
installs updates silently. It can be turned off in Settings › App updates.

**Home-screen widget (Android).** Long-press the home screen › Widgets ›
fromNowToSuccess › *Daily plan*. It lists today's plan with the line you are
on highlighted and the share of lines done. Its **+** button opens the app with
a new line already started. The app hands the widget a copy of the plan every
time the plan changes, so open the app once a day to fill it. The widget moves
"now" along on its own and says so when its copy is from a day that has ended.

## Stack

- **Expo SDK 57** (React Native 0.86, React 19, TypeScript)
- **Expo Router** — file-based routes in `src/app/`, like the web app's App Router
- **react-native-svg** + **gesture-handler** + **reanimated** — the island map
  (pan / pinch-zoom), gauges, progress ring and history chart
- **expo-notifications** — the daily check-in reminder, scheduled on the phone
- **lucide-react-native** — the same icon set as the web app

## Layout

```
src/
  app/
    _layout.tsx          providers + signed-in / signed-out guard
    (auth)/              login, register
    (tabs)/              roadmap (index), check-in, plan, tasks, stats, settings
  components/            screens' building blocks (island map, habit form…)
    ui/                  primitives: Txt, Btn, Card, Sheet, Segmented, pickers…
  lib/
    api.ts               fetch wrapper: token refresh, offline cache
    auth.tsx             session state
    types.ts             shared with the web app (copied from frontend/src/lib)
    reminders.ts         local daily notifications
    widget.ts            today's plan → the home-screen widget
    theme.tsx            light/dark tokens (same palette as globals.css)
```

## Run it

```bash
npm install
npx expo start            # scan the QR code with Expo Go on your phone
```

By default the app talks to production (`https://fnts.rayanemelzi.dev`).
To use a local stack (`docker compose up` in the main repo), copy
`.env.example` to `.env.local` and set `EXPO_PUBLIC_API_URL`:

- Android emulator: `http://10.0.2.2:3000`
- Real phone on the same Wi-Fi: `http://<your-PC-LAN-IP>:3000`

## Releases

Releases are built by GitHub Actions (`.github/workflows/release.yml`), not on
a PC. To ship a version:

```bash
git tag v1.1.0
git push origin v1.1.0
```

The workflow stamps the version into `app.json` (versionCode = 1.1.0 → 10100),
generates the Android project, builds a signed APK and publishes it as a
release. Installed apps pick it up on their next check.

### Signing key

Release APKs are signed with `release.keystore` (project root, not committed),
its passwords in `keystore.properties`:

```properties
storeFile=release.keystore
storePassword=...
keyAlias=fnts
keyPassword=...
```

**Keep a backup of both files.** An installed app only accepts updates signed
with the same key — lose it and every user has to uninstall and reinstall.

The workflow reads the key from four repository secrets. Set them once with
`gh auth login` then `bash scripts/set-release-secrets.sh`, or by hand under
Settings › Secrets and variables › Actions:

| Secret | Value |
| --- | --- |
| `ANDROID_KEYSTORE_BASE64` | `base64 -w0 release.keystore` |
| `ANDROID_STORE_PASSWORD` | `storePassword` |
| `ANDROID_KEY_ALIAS` | `keyAlias` |
| `ANDROID_KEY_PASSWORD` | `keyPassword` |

### Building one locally

Needs JDK 17 and the Android SDK:

```bash
npx expo prebuild -p android
cd android && ./gradlew assembleRelease \
  -PFNTS_STORE_FILE=../../release.keystore -PFNTS_STORE_PASSWORD=... \
  -PFNTS_KEY_ALIAS=fnts -PFNTS_KEY_PASSWORD=...
```

## Checks

```bash
npx tsc --noEmit
npx expo lint
npx expo-doctor
```
