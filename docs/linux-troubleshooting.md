# Linux troubleshooting

## The window turns grey or stops responding

0.8.7 brings the page back by itself when WebKit's page process crashes or stops answering for
45 seconds; a note at the bottom says so. Your checks and settings are kept.

If it keeps happening:

1. Settings, Rendering: pick **NVIDIA compatibility** (NVIDIA cards), restart. Still happening:
   pick **Software rendering**, restart.
2. On Wayland, try **Run through XWayland** as well.
3. Settings, Diagnostics, **Save diagnostic report**, and send the file from Downloads with the bug.

The app won't open at all after a change: delete `~/.config/app.worldscope.desktop/render-mode`
to go back to the default, Software rendering (GPU off).

## Rendering modes

| Mode | What it sets | When |
|---|---|---|
| GPU, automatic | `WEBKIT_DISABLE_DMABUF_RENDERER=1`; on NVIDIA under Wayland also `__NV_DISABLE_EXPLICIT_SYNC=1` | GPU drawing with the usual workarounds |
| Hardware accelerated | nothing | Smoothest, if your driver copes |
| NVIDIA compatibility | `WEBKIT_DISABLE_DMABUF_RENDERER=1`, `__NV_DISABLE_EXPLICIT_SYNC=1` | Grey or blank window on NVIDIA |
| Software rendering | the DMA-BUF one plus `WEBKIT_DISABLE_COMPOSITING_MODE=1`, `WEBKIT_SKIA_ENABLE_CPU_RENDERING=1`, and WebKit's hardware acceleration policy "never" | **Default since 0.8.11.** Lowest GPU power |
| XWayland (switch) | `GDK_BACKEND=x11` | Wayland-only problems |

They are applied before the window opens, so a change needs a restart (Settings has a button).
Variables you set yourself, for example when starting from a terminal, always win. WebKit's
sandbox is never switched off.

## The GPU stays at full clocks

Try Software rendering and compare `nvidia-smi --query-gpu=pstate,power.draw --format=csv -l 5`
with the app open, before and after. Gaming Mode (Settings) also stops animations and slows the
clock while the window is not in front.

## No sound with notifications

The chime plays through `pw-play` (PipeWire), `paplay`, `aplay` or `canberra-gtk-play`, whichever
is installed. If none is, the log says "no sound player found"; install `pipewire-utils` or
`pulseaudio-utils` (on Bazzite they are there already).

## "GStreamer element ... not found"

From 0.8.7 the AppImage carries its own GStreamer plugins and never loads the system's (which may be
a different GStreamer version). `appsink` and `autoaudiosink` messages mean an older AppImage. The
diagnostic report lists any missing elements. `fakevideosink not found` and the WebVTT line are
harmless: they are for video, which the app does not play.

## Where things are

| What | Where |
|---|---|
| Log | `~/.local/share/app.worldscope.desktop/logs/plat-index.log` |
| Rendering choice | `~/.config/app.worldscope.desktop/render-mode` |
| World state cache, chime, GStreamer registry | `~/.cache/app.worldscope.desktop/` |
| Checks and settings | WebKit's storage under `~/.local/share/app.worldscope.desktop/` |
