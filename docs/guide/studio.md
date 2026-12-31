# Rendiv Studio

Studio is a local development environment that launches in your browser. It provides a real-time preview of all your compositions with professional editing tools.

## Launch

```bash
npx rendiv studio src/index.tsx
```

Or with a custom port:

```bash
npx rendiv studio src/index.tsx --port 4000
```

## Features

- **Shots room**: see one shot, ask Claude Code to change it, edit its code and its props
- **Edit room**: cut shots, clips, voice, sounds and music into a video, for projects with an edit file
- **Layers**: drag to reposition and resize sequences, multi-track z-ordering
- **Hot module reload** on every file save, without losing your place
- **Server-side render queue** that persists across page refreshes
- **Terminal** with Claude Code or any CLI agent
- **Multi-project workspace mode** to manage several projects from one Studio

## The Shots Room

The list on the left has every shot, by section of the edit. Compositions that are not part of an edit are listed by folder.
The picture is in the middle. Below it is the shot at its place in the video, with its neighbours, the voice and its words.
A shot that is in no edit shows its layers there instead.

The panel on the right has three tabs:

- **Ask** sends a request to Claude Code, which runs in your project with your own settings and permissions. It is told which
  shot, which spoken words and which frame you are looking at. When it needs a permission, the panel shows exactly what it
  wants to do, and you allow it or not. Every shot has its own conversation. Claude Code has to be installed and signed in.
- **Code** is the file of the shot. `⌘S` saves. Code with a mistake is not written, so the picture keeps the last good
  version. If the agent changed the file meanwhile, both changes are merged. Where they touch the same lines, you pick.
- **Props** has a control for every value in the shot's `defaultProps`. For a shot in an edit, changes are saved in its clip.

"…" has the rest: files, layers, moving things in the picture, speed, the render queue, the terminal and the render command.

### Shots and Takes

A shot of an edit is a file that exports its length and one component:

```tsx
// src/shots/Counter.tsx
/** Counts up. This sentence shows above the conversation. */
export const defaultProps = { to: 12 };
export const durationInFrames = ({ to }: typeof defaultProps) => 8 + to * 3; // or just a number
export const Counter: React.FC<typeof defaultProps> = ({ to }) => { /* … */ };
```

`shotsFrom` makes the list of shots from the files in a folder:

```ts
// src/shots/index.ts
import { shotsFrom } from '@rendiv/core';

export const shots = shotsFrom(import.meta.glob('./*.tsx', { eager: true }));
```

Another take is a file beside it, `Counter.take2.tsx`, with the same exports. The clip says which one plays:
`{ "id": "c04", "shot": "Counter.take2", "at": 0, "len": 44 }`. A list of shots written by hand works too, but new files
have to be added to it by hand.

`examples/edit-demo` is a small project made this way.

## The Edit Room

A composition that renders `<Edit data={sections} shots={shots} />` opens in the Edit room. Every section is an `.edit.json`
file with one line per clip, and what you do in the room is saved there. When a shot becomes longer than its clip, the room
asks whether to make room for it or to keep the cut.

The room needs a `@rendiv/core` and `@rendiv/player` newer than 0.2.6 in the project. Projects with an older version open in the
Shots room and play and export as before.

The settings of a clip say how it comes in and how it ends:

| In the file | What it does |
|---|---|
| `"enter": "fade"` | Transition of 12 frames over the clip before it: `fade`, `slide`, `wipe` or `clock-wipe` |
| `"fadeOut": 20` | A picture disappears, or a sound becomes silent, in its last 20 frames |
| `"fadeIn": 20` | A sound becomes loud in its first 20 frames |

**Captions** shows the words of the voice on the picture. It needs voice clips with `words`, the path of a Whisper
transcript with word times. The switch is `"captions": true` in the edit file. They bring their own font (Inter), so a
preview and an export look the same on every machine, for Latin, Greek and Cyrillic letters. To change how they look:

```tsx
<Edit data={sections} shots={shots} captionStyle={{ color: '#ffd84d', fontSize: 72 }} />
```

**Export** renders the whole edit as it plays, with its sound. A shot with an error stops the export, and the queue shows the error.

## How It Works

1. The CLI writes temporary entry files (`.studio/entry.tsx`, `.studio/studio.html`) to your project root
2. A Vite dev server starts with the Studio UI injected alongside your compositions
3. Your compositions register via `setRootComponent()` — Studio reads this registry and renders each one in an isolated viewport
4. The timeline and playback controls manipulate the `TimelineContext` frame value
5. Rendering is dispatched to the server-side render queue, which uses `@rendiv/renderer` under the hood

## Layers

Layers is the timeline of one composition by itself, with every sequence in it. It is open for shots that are in no edit, and in "…" for the others. You can visually rearrange sequences without changing code — overrides are stored in a `timeline-overrides.json` file at your project root.

### Editing Sequences

- **Drag a sequence** left or right to change its start frame (`from`)
- **Drag the edges** of a sequence to change its duration (`durationInFrames`)
- **Drag vertically** to move a sequence to a different track (changes its z-order)

All changes are saved automatically to `timeline-overrides.json` in your project root. This file is read during headless rendering, so your visual edits carry through to the final video.

### Multi-Track Z-Ordering

Sequences can be placed on different tracks. Higher tracks render on top of lower tracks. The `trackIndex` is computed as:

- Track 0 is the base layer
- Higher track numbers render in front (higher z-index)
- You can set `trackIndex` directly in code via the `<Sequence trackIndex={2}>` prop, or drag sequences between tracks in the timeline editor

### Timeline Overrides File

The `timeline-overrides.json` file stores visual edits as a JSON object:

```json
{
  "MyVideo/IntroScene[0]": {
    "from": 0,
    "durationInFrames": 60,
    "trackIndex": 0
  },
  "MyVideo/MainContent[60]": {
    "from": 45,
    "durationInFrames": 120,
    "trackIndex": 1,
    "playbackRate": 1.5
  }
}
```

Keys use the format `CompositionId/SequenceName[originalFrom]`. Values override the sequence's `from`, `durationInFrames`, `trackIndex`, and `playbackRate`.

- **Code props take precedence** by default — if you change a sequence's props in code, those values are used
- **Overrides apply on top** when the original props match the override's key
- **External edits sync live** — if you edit `timeline-overrides.json` in your editor, Studio picks up the changes immediately via file watching

### CanvasElement and Override Scoping

**Always wrap your composition content with `<CanvasElement id="...">`** so that overrides work correctly when a composition is nested inside another "master" composition.

Without `<CanvasElement>`, the namePath prefix comes from the rendering `<Composition>` id. If you nest a child composition inside a master, the prefix changes and all overrides silently miss. With `<CanvasElement>`, inner Sequences always build namePaths starting with the given `id`, regardless of nesting context.

```tsx
import { CanvasElement, Series } from '@rendiv/core';

export const MyScene = () => (
  <CanvasElement id="MyScene">
    <Series>
      <Series.Sequence durationInFrames={60} name="Intro">
        <IntroScene />
      </Series.Sequence>
    </Series>
  </CanvasElement>
);
```

### Tracks and Tree

The timeline supports two view modes, toggled via buttons above the timeline:

- **Tracks** — the interactive drag-to-edit view with tracks and visual sequence blocks
- **Tree** — a hierarchical list view showing the composition's sequence structure

## Terminal

For longer work with an agent than the Ask tab is made for, Studio includes a browser terminal that launches an AI coding agent (Claude Code by default) directly in your project directory. This lets you interact with an AI agent while previewing your compositions side by side.

### Using the Terminal

1. Open **…** in the top bar and pick **Terminal**
2. Click **Launch Claude Code** to start a terminal session
3. The terminal runs a real PTY on the server — full TUI support with colors, formatting, and interactive input

### How It Works

The terminal communicates over Vite's existing HMR WebSocket, so there's no additional server or port needed. The PTY process runs server-side and survives page refreshes — if you reload the page, the terminal reconnects to the running session (though previous output history is lost).

The right panel is resizable by dragging its left edge. Both the panel width and the active tab (Queue or Terminal) are persisted to localStorage.

### Requirements

The terminal requires `node-pty` (included in `@rendiv/studio` dependencies). On first use, Studio automatically fixes file permissions if needed (pnpm may strip execute permissions from native binaries).

## Multi-Project Workspace Mode

Workspace mode lets you manage multiple Rendiv projects from a single Studio instance. This is useful for cloud-hosted setups where you want one constant URL to access from a remote machine.

### Launch

```bash
npx rendiv studio --workspace ./my-projects
```

This opens a project picker UI in the browser. The `--workspace` flag takes the path to a parent directory containing your Rendiv projects (each project is a subdirectory with its own `package.json`).

### Features

- **Project grid** — see all detected projects at a glance
- **Create new projects** — scaffold a new project with dependencies directly from the browser
- **Click to open** — select a project to launch its full Studio environment
- **Back to projects** — click the name of the project, top left, to return to the picker
- **Single port** — everything runs on the same port, suitable for cloud hosting

### How It Works

1. Studio scans subdirectories for `package.json` files with `@rendiv/core` in dependencies
2. Clicking a project card restarts the Vite server for that project on the same port
3. The browser auto-reconnects via Vite's HMR mechanism (~1-2 seconds)
4. The name of the project, top left, returns to the workspace picker

### Project Detection

A subdirectory is detected as a Rendiv project if it contains a `package.json` with `@rendiv/core` in `dependencies` or `devDependencies`. The entry point is detected from the `studio` script in `package.json` (e.g., `rendiv studio src/index.tsx`), falling back to `src/index.tsx`.

## Docker

Studio can run in a Docker container for cloud-hosted or remote setups. See the dedicated [Docker guide](/guide/docker) for full setup instructions, Docker Compose examples, and cloud hosting details.

## Keyboard Shortcuts

In the Shots room (the Edit room lists its own under "…"):

| Key | Action |
|-----|--------|
| `Space`, `K` | Play / Pause |
| `←` `→` | One frame, with `Shift` ten |
| `0`, `Home` | Jump to start |
| `End` | Jump to end |
| `J` `L` | Slower, faster |
| `P` | Move things in the picture |
| `⌘Z` `⇧⌘Z` | Undo, redo |
| `⌘S` | Save the code |
