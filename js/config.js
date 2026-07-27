/**
 * config.js — Central application configuration.
 * NOTHING is hardcoded elsewhere; every default lives here.
 */
export const APP = {
  name: 'AI VTuber Shorts Editor',
  version: '1.0.0',
  projectExt: '.vtproject',
  autosaveIntervalMs: 60_000,
};

/** Supported project aspect-ratio presets */
export const ASPECT_PRESETS = {
  '9:16': { width: 1080, height: 1920, label: 'Shorts / TikTok / Reels', icon: 'fa-mobile-screen' },
  '16:9': { width: 1920, height: 1080, label: 'YouTube / Desktop', icon: 'fa-desktop' },
};

/**
 * Target output video format — MUTABLE singleton.
 * All engines read VIDEO.width/height at call time, so switching the active
 * project's ratio via applyVideoFormat() propagates everywhere instantly.
 */
export const VIDEO = {
  width: 1080,
  height: 1920,
  fps: 30,
  aspect: '9:16',
  codec: 'h264',
};

/** Apply an aspect ratio preset to the global VIDEO singleton */
export function applyVideoFormat(aspect) {
  const p = ASPECT_PRESETS[aspect] || ASPECT_PRESETS['9:16'];
  VIDEO.width = p.width;
  VIDEO.height = p.height;
  VIDEO.aspect = ASPECT_PRESETS[aspect] ? aspect : '9:16';
}

/** VTuber import defaults — plain video, centered, normal size.
 * No auto chroma, no preset position: the user adjusts everything manually.
 * x/y are getters so they always reflect the ACTIVE project format center. */
export const VTUBER_DEFAULTS = {
  get x() { return VIDEO.width / 2; },   // frame center X
  get y() { return VIDEO.height / 2; },  // frame center Y
  scale: 100,          // percent (fit width)
  rotation: 0,
  opacity: 100,
};

/** Default chroma key parameters — OFF until the user enables it manually */
export const CHROMA_DEFAULTS = {
  enabled: false,
  keyColor: '#00ff00',
  tolerance: 0.30,
  softness: 0.10,
  spill: 0.50,
  feather: 0.0,
  blur: 0.0,
  preview: true,
};

/** Default TikTok-style caption template */
export const CAPTION_DEFAULTS = {
  templateId: 'tiktok',
  get x() { return VIDEO.width / 2; },
  get y() { return VIDEO.height / 2; },
  scale: 100,
  maxCharsPerLine: 18,
  font: 'Cairo',
  fontSize: 64,
  activeColor: '#FFD400',   // current spoken word — bright yellow
  inactiveColor: '#B8960C', // other words — dark yellow
  activeScale: 1.15,        // current word slightly larger
  outlineColor: '#000000',
  outlineWidth: 8,
  align: 'center',
};

/** Built-in caption templates (unlimited user templates supported) */
export const CAPTION_TEMPLATES = [
  { id: 'tiktok',  name: 'TikTok Style',   activeColor: '#FFD400', inactiveColor: '#B8960C', font: 'Cairo',  fontSize: 64, outlineWidth: 8 },
  { id: 'shorts',  name: 'YouTube Shorts', activeColor: '#FFFFFF', inactiveColor: '#BBBBBB', font: 'Inter',  fontSize: 60, outlineWidth: 7 },
  { id: 'minimal', name: 'Minimal',        activeColor: '#FFFFFF', inactiveColor: '#888888', font: 'Inter',  fontSize: 52, outlineWidth: 0 },
  { id: 'gaming',  name: 'Gaming',         activeColor: '#2DD4BF', inactiveColor: '#0E7C6B', font: 'Cairo',  fontSize: 66, outlineWidth: 9 },
  { id: 'neon',    name: 'Neon',           activeColor: '#F368E0', inactiveColor: '#8A3B7F', font: 'Inter',  fontSize: 62, outlineWidth: 6 },
];

/** Default music mastering settings */
export const MUSIC_DEFAULTS = {
  trebleDb: -24,
  volumeDbMin: -30,
  volumeDbMax: -25,
  volumeDb: -27,
  fadeIn: 0.5,
  fadeOut: 1.0,
};

/** Supported Gemini models (older models not supported) */
export const GEMINI_MODELS = [
  'gemini-3.5-flash',
  'gemini-3.6-flash',
  'gemini-3-flash-preview',
  'gemini-3.1-flash-lite',
  'gemini-3.1-flash-lite-preview',
  'gemini-2.5-flash',
  'gemini-2.5-flash-lite',
];
export const GEMINI_DEFAULT_MODEL = 'gemini-2.5-flash';
export const GEMINI_API_BASE = 'https://generativelanguage.googleapis.com/v1beta/models';

/** Palette offered when creating / recoloring tracks */
export const TRACK_COLORS = ['#4aa3ff','#7c5cff','#2dd4bf','#3ecf8e','#f368e0','#ff9f43','#ffd400','#b9b9c3','#9d7bff','#f0475c','#54d1ff','#ff6b81','#a3e635','#fb923c'];

/** Track kinds a user can create */
export const TRACK_KINDS = [
  { kind: 'video',   icon: 'fa-film' },
  { kind: 'image',   icon: 'fa-image' },
  { kind: 'overlay', icon: 'fa-layer-group' },
  { kind: 'text',    icon: 'fa-font' },
  { kind: 'audio',   icon: 'fa-volume-high' },
];

/** Default timeline track definitions — dynamic, extendable, per-project */
export const TRACKS = [
  { id: 'background', name: { en: 'Background',  ar: 'الخلفية' },        color: '#4aa3ff', kind: 'video',   height: 34 },
  { id: 'vtuber',     name: { en: 'VTuber',      ar: 'الشخصية' },        color: '#7c5cff', kind: 'video',   height: 40 },
  { id: 'broll_img',  name: { en: 'B-Roll Img',  ar: 'صور B-Roll' },     color: '#2dd4bf', kind: 'image',   height: 32 },
  { id: 'broll_vid',  name: { en: 'B-Roll Vid',  ar: 'فيديو B-Roll' },   color: '#3ecf8e', kind: 'video',   height: 32 },
  { id: 'memes',      name: { en: 'Memes',       ar: 'ميمز' },           color: '#f368e0', kind: 'image',   height: 32 },
  { id: 'overlays',   name: { en: 'Overlays',    ar: 'طبقات علوية' },    color: '#ff9f43', kind: 'image',   height: 30 },
  { id: 'captions',   name: { en: 'Captions',    ar: 'الترجمة' },        color: '#ffd400', kind: 'caption', height: 30 },
  { id: 'transitions',name: { en: 'Transitions', ar: 'الانتقالات' },     color: '#b9b9c3', kind: 'fx',      height: 26 },
  { id: 'music',      name: { en: 'Music',       ar: 'الموسيقى' },       color: '#9d7bff', kind: 'audio',   height: 32 },
  { id: 'sfx',        name: { en: 'SFX',         ar: 'مؤثرات صوتية' },   color: '#f0475c', kind: 'audio',   height: 30 },
];

export const TRANSITIONS = ['cut','fade','crossDissolve','zoom','blur','whip','flash','glitch','slide','pop'];

/* ============================================================
 * AI SFX & VFX Director
 * ============================================================ */

/** Procedural GPU/canvas effects the FX engine can render in real time.
 * target: 'overlay' = fullscreen visual, 'camera' = virtual camera motion */
export const FX_TYPES = [
  { id: 'shake',        target: 'camera',  icon: 'fa-arrows-up-down-left-right', color: '#f0475c' },
  { id: 'zoomPunch',    target: 'camera',  icon: 'fa-magnifying-glass-plus',     color: '#ff9f43' },
  { id: 'zoomIn',       target: 'camera',  icon: 'fa-magnifying-glass-plus',     color: '#ff9f43' },
  { id: 'zoomOut',      target: 'camera',  icon: 'fa-magnifying-glass-minus',    color: '#ff9f43' },
  { id: 'pushIn',       target: 'camera',  icon: 'fa-arrow-right-to-bracket',    color: '#ffb020' },
  { id: 'pullBack',     target: 'camera',  icon: 'fa-arrow-right-from-bracket',  color: '#ffb020' },
  { id: 'panLeft',      target: 'camera',  icon: 'fa-arrow-left',                color: '#54d1ff' },
  { id: 'panRight',     target: 'camera',  icon: 'fa-arrow-right',               color: '#54d1ff' },
  { id: 'whipPan',      target: 'camera',  icon: 'fa-wind',                      color: '#54d1ff' },
  { id: 'dutch',        target: 'camera',  icon: 'fa-rotate',                    color: '#9d7bff' },
  { id: 'flash',        target: 'overlay', icon: 'fa-bolt',                      color: '#ffd400' },
  { id: 'impactFrame',  target: 'overlay', icon: 'fa-burst',                     color: '#ffffff' },
  { id: 'speedLines',   target: 'overlay', icon: 'fa-lines-leaning',             color: '#e8e8ef' },
  { id: 'shockwave',    target: 'overlay', icon: 'fa-circle-dot',                color: '#54d1ff' },
  { id: 'glowPulse',    target: 'overlay', icon: 'fa-sun',                       color: '#ffd97a' },
  { id: 'vignette',     target: 'overlay', icon: 'fa-circle-half-stroke',        color: '#666677' },
  { id: 'glitch',       target: 'overlay', icon: 'fa-bug',                       color: '#f368e0' },
  { id: 'sparkBurst',   target: 'overlay', icon: 'fa-star',                      color: '#ffcf5c' },
  { id: 'energyAura',   target: 'overlay', icon: 'fa-fire-flame-simple',         color: '#7c5cff' },
  { id: 'lightning',    target: 'overlay', icon: 'fa-bolt-lightning',            color: '#c9e8ff' },
  { id: 'rain',         target: 'overlay', icon: 'fa-cloud-rain',                color: '#7fb2d9' },
  { id: 'snow',         target: 'overlay', icon: 'fa-snowflake',                 color: '#eaf4ff' },
  { id: 'dust',         target: 'overlay', icon: 'fa-smog',                      color: '#c8b89a' },
  { id: 'lensFlare',    target: 'overlay', icon: 'fa-certificate',               color: '#fff3b0' },
  { id: 'lightRays',    target: 'overlay', icon: 'fa-rainbow',                   color: '#ffe9a8' },
  { id: 'comicPop',     target: 'overlay', icon: 'fa-comment',                   color: '#ffd400' },
  { id: 'filmBurn',     target: 'overlay', icon: 'fa-film',                      color: '#ff8a3c' },
  { id: 'motionBlur',   target: 'overlay', icon: 'fa-water',                     color: '#8899aa' },
];
export const FX_IDS = FX_TYPES.map(f => f.id);

/** Cinematic color grades (canvas filter based — export-safe) */
export const COLOR_GRADES = {
  none:      { label: 'None',      filter: '' },
  cinematic: { label: 'Cinematic', filter: 'contrast(1.08) saturate(1.12) brightness(0.98)' },
  gaming:    { label: 'Gaming',    filter: 'contrast(1.15) saturate(1.35)' },
  anime:     { label: 'Anime',     filter: 'contrast(1.1) saturate(1.45) brightness(1.04)' },
  dark:      { label: 'Dark',      filter: 'contrast(1.2) saturate(0.85) brightness(0.82)' },
  horror:    { label: 'Horror',    filter: 'contrast(1.25) saturate(0.55) brightness(0.75) hue-rotate(-10deg)' },
  retro:     { label: 'Retro',     filter: 'contrast(0.95) saturate(0.8) sepia(0.28)' },
  neon:      { label: 'Neon',      filter: 'contrast(1.2) saturate(1.6) hue-rotate(8deg)' },
  comedy:    { label: 'Comedy',    filter: 'contrast(1.05) saturate(1.25) brightness(1.06)' },
  minimal:   { label: 'Minimal',   filter: 'contrast(1.02) saturate(0.92)' },
};

/** Semantic tags for the smart SFX library search */
export const SFX_TAGS = ['explosion','magic','fire','water','ice','sword','arrow','punch','impact','footstep','whoosh','glitch','ui','comedy','anime','scifi','fantasy','horror','cute','gaming','boom','pop','click','hit','notification','riser','bass'];

/** Scene presets — named bundles of effects the director can apply at once */
export const SCENE_PRESETS = {
  animeBattle: ['shake','speedLines','impactFrame','flash','sparkBurst','glowPulse'],
  comedy:      ['comicPop','zoomPunch','flash'],
  epic:        ['glowPulse','pushIn','lensFlare','shake'],
  horror:      ['vignette','glitch','dust'],
  cinematic:   ['vignette','lightRays','pushIn'],
};

/** Layout Director frame-sampling intervals (seconds) */
export const LAYOUT_INTERVALS = [0.25, 0.5, 1, 2, 5];
export const ANIMATIONS = ['none','fade','zoom','pop','slideLeft','slideRight','slideUp','slideDown','scale','rotate','bounce','flash','rgbPop'];
export const MATERIAL_TYPES = ['image','png','meme','gif','video','sticker','sfx','music','logo','screenshot'];
export const MATERIAL_STATUS = ['waiting','uploaded','skipped','missing','ready'];
export const ASSET_CATEGORIES = ['vtuber','background','broll','meme','music','sfx','other'];
export const BG_CATEGORIES = ['gaming','anime','dark','funny','minimal','custom'];

export const ACCEPTED = {
  image: '.png,.jpg,.jpeg,.webp,.gif',
  video: '.mp4,.mov,.webm',
  audio: '.mp3,.wav,.ogg',
  font: '.ttf,.otf',
  any: '.png,.jpg,.jpeg,.webp,.gif,.mp4,.mov,.webm,.mp3,.wav,.ogg',
};

/** Timeline UI constants */
export const TL = {
  headerWidth: 128,
  rulerHeight: 26,
  minPxPerSec: 6,
  maxPxPerSec: 480,
  defaultPxPerSec: 60,
  snapThresholdPx: 8,
  minClipDur: 0.05,
};
