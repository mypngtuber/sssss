# 🎬 AI VTuber Shorts Editor

An AI-powered, production-grade web editor built for **one workflow only**: turning a VTuber green-screen recording into a finished YouTube Short / TikTok video — with Gemini acting as the **Video Director**, automating 80–100% of the edit.

**Target output:** 9:16 (1080×1920) **or** 16:9 (1920×1080) · 30 fps · H.264-ready — switchable at any time

---

## ✅ Currently Completed Features

### Core Application
- **Professional dark UI** inspired by Premiere Pro / DaVinci Resolve / CapCut Desktop
- **Full Arabic / English** instant language switching (RTL/LTR aware)
- **Main navigation**: Dashboard · Projects · Editor · Materials · Export · Settings
- **Modular ES-module architecture** — config, store, services, engines, views, panels all separated; nothing hardcoded (everything in `js/config.js`)

### Projects
- Create / open / continue / import / duplicate / rename / archive / delete
- **`.vtproject` custom format** — stores timeline, assets (embedded base64), captions, AI analysis, chroma settings, music settings; full restore on import
- **Autosave every 60s** + save before export/regenerate + **crash recovery** from autosave snapshot
- **Unlimited Undo/Redo** with history panel

### Settings
- **Gemini API key** — stored encrypted locally (never sent anywhere except Google), Save + **Test API** button
- **Model selector**: gemini-3.5-flash, gemini-3-flash-preview, gemini-3.1-flash-lite, gemini-3.1-flash-lite-preview, gemini-2.5-flash, gemini-2.5-flash-lite
- **Font system**: system font detection (Local Font Access API + canvas fallback), TTF/OTF import (instantly available + persisted)

### AI Director Engine (Gemini)
- Extracts audio from the VTuber video (WebAudio → 16 kHz WAV) and sends to Gemini
- Gemini returns **strict machine-readable JSON only**: word-level transcript, meaning-based scene detection (purpose/emotion/energy/importance/editing speed), **scene scores (★1–5)** with improvement suggestions, **hook evaluation**, silence detection with actions (b-roll/pop/zoom/meme…), **detailed material requests** with generated search queries, B-roll plan, meme placement rules, sound-effect plan, music mood recommendation, scene transitions
- **Improve Scene** — re-sends ONLY that scene; timeline regenerated only inside that scene's range
- **Materials Needed queue** — cards with type, rich description, status (Waiting/Uploaded/Skipped/Missing/Ready), **Search** (opens browser with the generated query — never auto-downloads copyrighted media), **Upload**, **Skip**
- **Execute** unlocks when all *required* materials are resolved — builds the whole edit from the stored plan with no new AI calls (the frontend builds everything from the JSON; Gemini never touches the UI)
- Retry (2×) + timeout (120 s) + validation + friendly errors; audio & analysis cached in IndexedDB

### Project Aspect Ratio (new)
- **Choose 9:16 or 16:9 at project creation** (new-project dialog with visual ratio cards)
- **Switch anytime** from the ratio button in the transport bar — preview, timeline, safe area, chroma, captions and MP4/FCPXML export all adapt instantly
- **Smart repositioning**: on switch, every clip + VTuber + caption style is proportionally remapped to the new frame (nothing gets lost off-screen); ratio badge shown on dashboard/project cards

### Professional Layer System (new)
- **Unlimited user tracks** — “+ Add Track” (Video / Image / Overlay / Text / Audio kinds)
- **Drag track headers to reorder layers** (render order = track order, exactly like Premiere) + context-menu Move Up/Down
- Per-track **lock / hide / mute / SOLO** header toggles, **per-layer opacity** (with % indicator), **rename + 14 color codes**, delete
- **Move clips between compatible layers** by dragging vertically; overlapping clips on different layers supported
- Solo works for both **video (render)** and **audio (playback/export)** paths

### AI Editing Assistant (new)
- **Chat tab in the editor** — natural-language edits in Arabic or English (“ارفع الكبشن لفوق”, “make transitions faster”…)
- Gemini reads a compact **project snapshot** (format, tracks, clips, captions, vtuber) and returns strict-JSON operations
- **Confirm-before-apply**: shows the plan → Apply(n)/Cancel; after apply, a change list + a one-click **Undo** button (single history step per request)
- Quick suggestion chips; chat history survives panel switches

### Background Music Prompt Generator (new)
- Analyzes the project (captions text, AI scenes/emotions, pacing, clip stats) and produces a **structured music prompt**: Genre · Mood · Tempo · Instruments · Energy Curve · Loop-friendly · Avoid · final polished English prompt
- Mood selector (auto/energetic/funny/epic/calm/suspense/motivational/happy/dark), duration, platform, loop toggle, **Copy Prompt**, Regenerate

### Editor
- **Preview**: project-format canvas (1080×1920 or 1920×1080), play/pause/stop, frame step, safe area, fullscreen, timecode
- **GPU Chroma Key (WebGL)** — no AI segmentation; controls: Key Color, Tolerance, Edge Softness, Spill Removal, Feather, Blur, Enable toggle — all live
- **VTuber defaults applied automatically**: X 547.5 · Y 1363.2 · Scale 206.1 (user-editable)
- **Direct manipulation** — click any object in the preview to move it / corner-drag to scale, exactly like Premiere
- **Canvas timeline** (no DOM clips → smooth with hundreds of clips): 10 default tracks (Background, VTuber, B-Roll Img, B-Roll Vid, Memes, Overlays, Captions, Transitions, Music, SFX) **+ unlimited user tracks**, zoom (Ctrl+wheel), scroll, ruler, **magnetic/frame/second snap**, playhead scrub, **auto-scroll follows playback (Premiere-style page forward)**, move, trim in/out, multi-select + marquee, track **lock/hide/mute/solo**, markers (dbl-click ruler), split
- **Clip ops**: move (incl. cross-layer), resize/trim, delete, duplicate, split, **Ctrl+C/V/D copy/paste/duplicate preserving all settings & animations** (multi-clip paste keeps relative offsets), replace, change timing/transitions
- **Right-click context menus** on clips (copy/paste/duplicate/split/delete) and tracks (rename/color/opacity/move/solo/delete)
- **Properties/Inspector**: transform (X/Y/scale/rotation/opacity/flip), transitions in/out (cut/fade/crossDissolve/zoom/blur/whip/flash/glitch/slide/pop), animations (fade/zoom/pop/slides/scale/rotate/bounce/flash/rgbPop), audio (volume dB, treble, fades, mute)
- **Keyboard shortcuts**: Space play · S split · Del delete · Ctrl+Z/Shift+Z undo/redo · Ctrl+C/V/D · ←/→ frame step · Home/End
- **Right panel tabs**: AI Director (incl. FX + Music Director) · **Layout Director** · **AI Assistant chat** · Properties · History

### Captions
- Auto-generated from Gemini word timings, **TikTok style default**: current word **bright yellow #FFD400 + 15% larger**, other words dark yellow #B8960C, centered at X 540 / Y 960 / Scale 100
- **Max 18 chars/line (spaces included), words never split**, auto line breaks + silence-gap breaks
- 5 built-in templates (TikTok, YouTube Shorts, Minimal, Gaming, Neon) — extensible
- Caption editor: text, timing, position, font (system + imported), size, colors, outline

### Materials Library
- Categories: Backgrounds (Gaming/Anime/Dark/Funny/Minimal/Custom) · Music · SFX · Memes · B-Roll · VTuber videos
- Upload once → reuse forever (IndexedDB blobs), drag-drop zones, search, favorites, audio preview
- File validation (type whitelist + 500 MB cap)
- **Music mastering defaults auto-applied**: Treble −24 dB, Volume −27 dB (−25…−30 range), fade in/out
- **Video → audio extraction**: drop a VIDEO file into SFX/Music (library, editor panel, or AI material upload) and the audio track is extracted automatically to WAV

### Media Extraction Toolbox (`js/services/mediaExtract.js`)
- **Extract from Video** button on every AI material card: give it a donor video → Gemini analyzes its **audio + sampled frames** and returns the best-matching segment for the requested material → the app auto-cuts it:
  - sfx/music → trimmed WAV
  - video/gif → trimmed WebM segment (canvas re-encode with audio)
  - image/meme/screenshot → best frame captured as PNG
- Frame capture and segment trimming available as reusable services

### ⚡ THE ONE Director — Analyze once → Requests → Execute
The AI Director IS the video editor, the SFX/VFX director AND the music director — one entity, one flow:

**1. “Full Analysis” button** — **ONE single Gemini call** (`DIRECTOR_PROMPT` tasks 1–12) analyzes the audio ONCE and decides the ENTIRE edit in the same analysis — nothing runs after anything, no results are handed between separate directors:
   - video analysis: transcript, scenes, hook, silences, material requests, b-roll plan, transitions
   - the complete **VFX / SFX / camera / color-grade plan** (`fxPlan`) — decided in the same response, stored ONCE on the project, so effects are never planned twice or stacked over old ones
   - the **composed music brief** (`music`) — written by the same analysis and synced to the fx accents it just planned
   The response is strictly validated & normalized client-side (unknown fx ids filtered, invalid cameras/grades rejected, confidence clamped, event times capped to the video duration, music capped to 30 s).

**2. ONE requests list** — everything the director needs appears as cards in a single queue: images, videos, memes, **missing SFX** (anything the plan needs that isn't in your library, with ready search queries) and **the generated song** (card shows title/genre/BPM with a “View music prompt” button → copy to Suno/Udio, generate, upload back on the same card). Resolve with Search / Upload / Extract-from-Video / Skip.

**3. “Execute” button** — builds the COMPLETE edit in one shot with **NO new AI calls**: timeline (clips, captions, b-roll, memes, transitions, uploaded music) + the stored effects plan (VFX, camera, SFX — uploaded SFX cards are linked to their exact planned moments) + color grade — all as **one undo step**. Re-executing first clears the previous AI-generated clips, so nothing ever duplicates.

Summary cards after analysis show the planned VFX/SFX counts, suggested grade and the composed track; everything stays fully editable.

### 🎇 SFX & VFX planning (inside the ONE analysis)
- Gemini returns **detected events** (impact / punchline / reveal / transition / hype …) each with **confidence %**, recommended effects, semantic-tag SFX picks and a camera move; the stored plan is applied on Execute (confidence ≥ 40%)
- **Effects timeline track** — every AI effect becomes a normal clip (`fx` + intensity) on a dedicated "Effects" track: move, trim, delete, retime, change intensity — nothing is locked
- **Smart SFX engine**: semantic tag search over your SFX library (name + tags scoring); missing SFX are reported, volume in dB per hit
- **28 procedural GPU/canvas effects** — flash, shockwave, speedlines, fire, lightning, rain, snow, sparks, glitch, chromatic aberration, vignette pulse … all **deterministic (seeded per clip)** so preview === export, and all render in the offline exporter automatically
- **AI Camera Director** — virtual camera (zoom punch, push-in, pull-back, pan, whip pan, shake, dutch tilt) composited around the whole frame; intensity driven by scene energy
- **AI Color Grading** — 10 LUT-like grades (cinematic / gaming / anime / dark / horror / retro / neon / comedy / minimal) applied as an export-safe canvas filter pass; AI suggests one with a reason, user can override anytime
- **Scene presets** — one-click effect bundles (Anime Battle, Comedy, Epic, Horror, Cinematic) dropped at the playhead
- **FX Toolbox grid** — manually add any effect at the playhead
- **Retention analysis** — AI flags boring/slow segments with suggestions

### 🎵 Music composition (inside the ONE analysis)
- Composed **in the same single Gemini call** as everything else, synced to the **planned** edit (scenes + planned fx/sfx accents) — one analysis produces video plan + effects plan + music together
- Timeline-aware **structured music prompt** (max 30 s): timed sections (intro/build/drop/outro) with energy levels, **sync notes for every visual accent**, genre + BPM auto-selected from editing speed, energy curve, avoid-list, final polished prompt + Copy
- Saved on the project (`musicDirectorResult`); the generated song appears as a **request card** — view prompt → generate externally → upload → it's placed on the music track on Execute; “Music Director” button re-opens/regenerates anytime

### 🖼️ AI Layout Director (standalone tab — auto-run)
- **Own tab** in the right panel; **runs automatically** when opened / when the sampling interval changes (0.25 / 0.5 / 1 / 2 / 5 s)
- Extracts frames via the offline renderer; Gemini Vision scores each frame: **rule of thirds, balance, clutter, visual interest** + overall score
- **VTuber & captions are locked** — the Layout Director never analyzes-for-change or moves them; it only adjusts backgrounds, b-roll, images, memes and overlays (element-targeted suggestions validated against the timeline before apply)
- Concrete **pixel-delta suggestions** with per-frame **Apply** buttons (single undo step); results cached per project+interval

### ⌨️ Professional Workspace (new)
- **Command Palette (Ctrl+K)** — VS Code style fuzzy search over all editor commands with shortcut hints
- **Keyboard Shortcut Manager** (Settings) — search commands, **record any combo**, conflict detection, clear/reset, **Export/Import JSON**; custom shortcuts persist in localStorage and drive ALL editor keys
- **22 registered commands** (transport, edit ops, zoom, add text, safe area, quick fx …) — every action is remappable

### ✍️ Professional Text Tool (new)
- **T button / shortcut** adds a styled text clip at the playhead on a text track
- Full style editor in Properties: font size (16–300), fill / stroke / background-box colors, bold, italic, shadow, alignment, rounded background box, **typewriter animation** — multiline, RTL-safe, renders identically in preview and export

### Export (rewritten — offline, frame-accurate)
- **MP4 H.264 + AAC export (primary)** — WebCodecs offline pipeline: every frame is seeked & awaited before drawing (**no dropped/black frames**), H.264 encode (hardware→software fallback across profiles), audio mixed with OfflineAudioContext (VTuber voice + music with dB/treble/fades + SFX) → AAC, muxed to .mp4 via `mp4-muxer` (CDN), 12 Mbps, faststart
- **Graceful fallbacks**: VP9-in-MP4 → MediaRecorder MP4 → MediaRecorder WebM (real-time) — user is told which format was produced
- **Premiere Pro Package (ZIP)** — `Project.fcpxml` + `Media/` folder with a copy of **every used material** (originals, uncompressed-stored) + bilingual README; import the XML in Premiere and all media links resolve automatically via relative paths
- **Premiere-compatible FCPXML 1.10** (standalone) — preserves timing, tracks/lanes, transforms, captions as titles, audio roles
- **.vtproject export** with embedded assets

---

## 🌐 Public URLs
- **Production**: publish via the Publish tab (static site — runs fully client-side)
- **Entry point**: `index.html` (SPA; views: dashboard / projects / editor / materials / export / settings — internal routing, no URL params)
- **External API used**: `https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent` (user's own key, called directly from the browser)

## 🗄️ Data Architecture
| Store | Technology | Contents |
|---|---|---|
| `projects` | IndexedDB | project JSON (timeline, captions, AI analysis, settings) |
| `assets` | IndexedDB | media blobs + metadata (category, duration, favorites) |
| `kv` | IndexedDB | settings, custom fonts, audio/analysis caches, autosave snapshots |
| `localStorage` | — | language, encrypted API key, selected model |

## 📁 File Structure
```
index.html
css/theme.css                     — dark professional theme
js/
  config.js                       — ALL defaults & constants (nothing hardcoded elsewhere)
  i18n.js  · store.js · utils.js  — translation / state+history / helpers
  services/
    db.js · assets.js · fonts.js  — IndexedDB, material manager, font system
    gemini.js                     — AI Director (prompt, retry, JSON validation, audio extraction)
    assistant.js                  — AI Editing Assistant (snapshot → strict-JSON ops → validated apply) + music prompt generator
    fxDirector.js                 — AI SFX/VFX event detection → effects timeline + smart SFX search + presets
    musicDirector.js              — timeline-aware structured music prompt (≤30 s, sections, BPM, sync notes)
    layoutDirector.js             — frame sampling → Gemini Vision composition scores → apply (VTuber & captions locked)
    commands.js                   — command registry + customizable shortcuts (localStorage, conflicts, import/export)
    timelineGenerator.js          — Director JSON → timeline clips
  engine/
    chromaKey.js                  — WebGL keyer
    effects.js                    — deterministic procedural FX (28 effects, virtual camera, color grades)
    renderer.js                   — frame compositor (layers, animations, karaoke captions, FX, camera, grade, styled text)
    audio.js                      — WebAudio playback (dB gains, treble shelf, fades)
    timeline.js                   — canvas NLE timeline
    exporter.js                   — MP4 H.264 (WebCodecs+mp4-muxer), Premiere ZIP package (JSZip), FCPXML, .vtproject
  ui/
    components.js                 — toast/modal/dropzone/sliders/contextMenu
    palette.js                    — Ctrl+K command palette
    views/                        — dashboard, projects, editor, materials, export, settings
    panels/                       — mediaPanel, aiPanel (AI Director + embedded FX/Music section), assistantPanel (AI chat), fxPanel (FX + Music Director section), layoutPanel (standalone auto-run Layout Director), propertiesPanel, historyPanel
```

## 🚧 Not Yet Implemented
- **Workspace**: dockable/floating panels, saveable workspace layouts, theme engine, icon packs, plugin system, multi-monitor, performance dashboard
- **FX**: real beat detection from audio waveform (music sync currently AI-timed), object detection/tracking, AI-generated VFX asset files (WebM alpha overlays), effect node graph UI
- Proxy media generation (currently renders originals; playback is realtime-synced)
- Slip/slide tools & dedicated ripple-delete button (move/trim/split/duplicate done)
- Waveform & thumbnail rendering inside timeline clips
- Per-word caption dragging; caption keyframe animations
- Crop/border/shadow/tint per-object controls (position/scale/rotation/opacity/flip done)
- Cloud sync, YouTube/TikTok/Instagram upload, AI thumbnail/title/SEO generators

## 👉 Recommended Next Steps
1. Timeline clip thumbnails + audio waveform cache
2. Proxy (low-res) preview transcoding for very large source videos
3. Custom caption template creator UI (save unlimited user templates)
4. Slip/slide edit modes + ripple delete
5. Optional quality/bitrate selector in the Export view
6. More aspect presets (1:1, 4:5) on top of the existing 9:16 / 16:9 engine

## 🧭 The Workflow
1. Upload VTuber green-screen video (defaults auto-applied)
2. Pick/upload a background (library persists forever)
3. **Full Analysis** (ONE Gemini call — يحلل مرة واحدة ويقرر كل عناصر المونتاج في نفس التحليل) → video analysis + effects plan + composed music, one integrated plan
4. Resolve the **ONE requests queue** — images, videos, missing SFX, the generated song (Search / Upload / Extract / Skip)
5. **Execute** — builds the complete edit: timeline + VFX/SFX/camera/grade + music track (no new AI calls, one undo step)
6. Fine-tune anything manually (timeline, captions, chroma, audio, effects)
7. Export MP4 (H.264) / Premiere Package (XML + Media) / FCPXML / `.vtproject`
