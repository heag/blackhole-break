# Black Hole Break 🕳️

**Take screen breaks — or be swallowed by a black hole.**

Black Hole Break is a small desktop app that helps you step away from your
computer regularly. You tell it how long you want to work; when time is up, a
tiny black hole appears on your screen. It drifts slowly around, bending and
pulling your screen's content into itself — text and windows visibly warp and
spiral into it, just like light around a real black hole. It grows as it
"feeds" until it has swallowed your entire screen. Then you get a calm,
starry countdown while you rest. When the break is over, the black hole
evaporates and your screen comes back.

If you ever need out early, hold the `Esc` key for 3 seconds and the black
hole collapses.

## What you can configure

Open the app and set three things:

| Setting | What it means |
| --- | --- |
| **Work session** | How many minutes you work before a break starts |
| **Break length** | How many minutes the break lasts |
| **Time to swallow the screen** | How many seconds the black hole takes to consume your screen (longer = slower, more ominous) |

Press **Start protection** and keep working — the app counts down and unleashes
the black hole on schedule. **Summon black hole now** lets you try it
immediately.

## Setting up your environment

The app is built with [Tauri](https://tauri.app) (Rust) and
[Angular](https://angular.dev) (TypeScript). To run it from source you need
three things installed. Each one is a single installer or command — no deep
technical knowledge required.

### 1. Install Node.js

Node.js runs the user-interface part of the app.

- Download the **LTS** version from <https://nodejs.org> and run the
  installer, **or** on macOS with [Homebrew](https://brew.sh):

  ```sh
  brew install node
  ```

- Check it worked:

  ```sh
  node --version   # should print v20 or newer
  ```

### 2. Install Rust

Rust builds the desktop part of the app (windows, screen capture).

- Run the official one-line installer from <https://rustup.rs>:

  ```sh
  curl --proto '=https' --tlsv1.2 -sSf https://sh.rustup.rs | sh
  ```

  Accept the defaults, then restart your terminal.

- Check it worked:

  ```sh
  cargo --version
  ```

### 3. Platform extras

- **macOS** — install the Xcode Command Line Tools (compilers Apple provides):

  ```sh
  xcode-select --install
  ```

- **Windows** — install
  [Microsoft C++ Build Tools](https://visualstudio.microsoft.com/visual-cpp-build-tools/)
  and [WebView2](https://developer.microsoft.com/en-us/microsoft-edge/webview2/)
  (usually already present on Windows 11).

- **Linux** — install your distribution's WebKitGTK packages; see the
  [Tauri prerequisites guide](https://tauri.app/start/prerequisites/).

### 4. Get the code and install dependencies

From a terminal, inside the project folder:

```sh
npm install
```

This downloads everything else the app needs (a few minutes the first time).

## Running the app

```sh
npm run tauri dev
```

The first launch compiles the Rust side and can take a few minutes; later
launches are fast. The settings window opens — set your times and press
**Start protection**.

## Building an installable app

```sh
npm run tauri build
```

This produces a regular app you can keep in your Applications folder (macOS
`.app`/`.dmg`, Windows installer, Linux packages) — after that you don't need
the terminal anymore.

## Important: screen recording permission (macOS)

The "swallowing" illusion works by taking a screenshot of your desktop the
moment a break starts, then warping that image into the black hole. To take
that screenshot, macOS requires you to grant permission once:

**System Settings → Privacy & Security → Screen Recording** — enable it for
the app (or for your terminal when running in development mode).

Without the permission the black hole still appears and the break still
happens, but it warps your wallpaper instead of your actual windows.

## Tips & troubleshooting

- **The black hole ignores my menu bar (macOS)** — known limitation: the
  system menu bar always draws on top. Everything else gets swallowed.
- **Multiple monitors** — currently only the primary monitor is covered.
- **The screen looks frozen during the swallow** — that's by design: the
  black hole feeds on a snapshot of your screen. Think of it as time dilation.
- **I need to escape a break** — hold `Esc` for 3 seconds.
- **Compile errors right after pulling new code** — stop and re-run
  `npm run tauri dev`; a stale dev server sometimes misses newly added files.

## How it works (for the curious)

- The **settings window** schedules breaks and persists your preferences.
- When a break starts, the Rust backend captures the screen, then opens a
  **fullscreen, transparent, always-on-top window** across your desktop.
- A **WebGL2 fragment shader** renders the black hole: an event horizon,
  bright photon ring, orbiting hot spot, and gravitational lensing that bends
  the screenshot into arcs, spirals it inward over time, and ripples the
  surrounding content — composited over your real desktop with premultiplied
  alpha.
- The hole wanders on a smooth random path while small, returns to center,
  engulfs the screen, and a countdown plays out under the stars until the
  break ends.
