// Small interactions shared by every page: theme and sound switches,
// key clicks, the local clock, the mode dial, and the autofocus frame.
const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)");

/* ---- Sound and haptics ------------------------------------------- */
// Clicks are synthesised on the fly (no audio files) and only play in
// response to a press. Anyone can turn them off from the footer.
const feel = (() => {
  let context;
  let soundOn = true;
  try { soundOn = localStorage.getItem("sound") !== "off"; } catch {}

  const burst = (when, frequency, duration, gain) => {
    const length = Math.ceil(context.sampleRate * duration);
    const buffer = context.createBuffer(1, length, context.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < length; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / length) ** 4;
    const source = context.createBufferSource();
    const filter = context.createBiquadFilter();
    const volume = context.createGain();
    source.buffer = buffer;
    filter.type = "bandpass";
    filter.frequency.value = frequency;
    filter.Q.value = 1.4;
    volume.gain.value = gain;
    source.connect(filter).connect(volume).connect(context.destination);
    source.start(when);
  };

  const sounds = {
    tick: [[0, 3400, 0.014, 0.5]],
    key: [[0, 2000, 0.02, 0.35]],
    switch: [[0, 2600, 0.016, 0.5], [0.05, 1500, 0.024, 0.4]],
    shutter: [[0, 1800, 0.035, 0.8], [0.085, 950, 0.05, 0.7]],
  };
  const patterns = { tick: 4, key: 3, switch: 8, shutter: [6, 60, 12] };

  return {
    get soundOn() { return soundOn; },
    setSound(value) {
      soundOn = value;
      try { localStorage.setItem("sound", value ? "on" : "off"); } catch {}
    },
    play(kind) {
      try { navigator.vibrate?.(patterns[kind]); } catch {}
      if (!soundOn) return;
      try {
        context ||= new (window.AudioContext || window.webkitAudioContext)();
        if (context.state === "suspended") context.resume();
        const now = context.currentTime;
        for (const [offset, ...args] of sounds[kind]) burst(now + offset, ...args);
      } catch {}
    },
  };
})();

/* ---- Theme switch ------------------------------------------------ */
const themeSwitch = document.getElementById("theme-toggle");
const systemTheme = window.matchMedia("(prefers-color-scheme: dark)");
let manualChoice = false;
try { manualChoice = ["light", "dark"].includes(localStorage.getItem("theme")); } catch {}

function applyTheme(theme) {
  document.documentElement.dataset.theme = theme;
  themeSwitch?.setAttribute("aria-checked", String(theme === "dark"));
}

if (themeSwitch) {
  applyTheme(document.documentElement.dataset.theme);
  themeSwitch.hidden = false;
  themeSwitch.addEventListener("click", () => {
    const theme = document.documentElement.dataset.theme === "dark" ? "light" : "dark";
    applyTheme(theme);
    feel.play("switch");
    manualChoice = true;
    try { localStorage.setItem("theme", theme); } catch {}
  });
  systemTheme.addEventListener("change", (event) => {
    if (!manualChoice) applyTheme(event.matches ? "dark" : "light");
  });
}

/* ---- Sound switch ------------------------------------------------ */
const soundSwitch = document.getElementById("sound-toggle");
if (soundSwitch) {
  soundSwitch.setAttribute("aria-checked", String(feel.soundOn));
  soundSwitch.hidden = false;
  soundSwitch.addEventListener("click", () => {
    feel.setSound(!feel.soundOn);
    soundSwitch.setAttribute("aria-checked", String(feel.soundOn));
    feel.play("switch");
  });
}

/* ---- Keys -------------------------------------------------------- */
for (const key of document.querySelectorAll(".key")) {
  key.addEventListener("pointerdown", () => feel.play("key"));
}

const year = document.getElementById("year");
if (year) year.textContent = new Date().getFullYear();

/* ---- Local time, shown on a small readout ------------------------ */
const clock = document.getElementById("local-time");
if (clock) {
  const format = new Intl.DateTimeFormat("en-US", {
    hour: "numeric", minute: "2-digit", hour12: true, timeZone: clock.dataset.zone,
  });
  const tick = () => {
    const now = new Date();
    clock.textContent = format.format(now).replace(/\s/g, " ").toLowerCase();
    clock.dateTime = now.toISOString();
  };
  tick();
  clock.parentElement.hidden = false;
  setInterval(tick, 15000);
}

/* ---- Autofocus frame --------------------------------------------- */
// When you jump to a section, corner brackets close in on it once the
// page has finished scrolling.
function focusFrame(section) {
  if (!section || !section.classList.contains("section")) return;
  let done = false;
  const run = () => {
    if (done) return;
    done = true;
    section.classList.remove("af");
    void section.offsetWidth;
    section.classList.add("af");
    section.addEventListener("animationend", () => section.classList.remove("af"), { once: true });
  };
  if (reduceMotion.matches) return run();
  if ("onscrollend" in window) window.addEventListener("scrollend", run, { once: true });
  setTimeout(run, 900);
}

document.addEventListener("click", (event) => {
  const anchor = event.target.closest?.('a[href*="#"]');
  if (!anchor || anchor.pathname !== location.pathname) return;
  const target = anchor.hash && document.getElementById(anchor.hash.slice(1));
  if (target) focusFrame(target);
});

/* ---- Keys light up for the section in view ----------------------- */
const keyFor = new Map();
for (const key of document.querySelectorAll('.key[href*="#"]')) {
  if (key.pathname !== location.pathname) continue;
  const section = document.getElementById(key.hash.slice(1));
  if (section) keyFor.set(section, key);
}
if (keyFor.size && "IntersectionObserver" in window) {
  const observer = new IntersectionObserver((entries) => {
    for (const entry of entries) keyFor.get(entry.target)?.classList.toggle("is-lit", entry.isIntersecting);
  }, { rootMargin: "-45% 0px -50% 0px" });
  for (const section of keyFor.keys()) observer.observe(section);
}

/* ---- Mode dial and shutter --------------------------------------- */
// Turn the dial (drag, tap, or arrow keys) to choose a section, then
// press the shutter to go there.
const dial = document.getElementById("dial");
const shutter = document.getElementById("shutter");
if (dial && shutter) {
  const knob = document.getElementById("dial-knob");
  const readout = document.getElementById("deck-readout");
  const marks = [...dial.querySelectorAll(".dial-mark")];
  const STEP = 45;
  let index = 0;

  const paint = (degrees) => knob.style.setProperty("--rot", `${degrees}deg`);
  const select = (next, { silent = false } = {}) => {
    next = Math.max(0, Math.min(marks.length - 1, next));
    if (next !== index && !silent) feel.play("tick");
    index = next;
    const name = marks[index].dataset.name;
    marks.forEach((mark, i) => mark.classList.toggle("on", i === index));
    readout.textContent = name;
    dial.setAttribute("aria-valuenow", String(index + 1));
    dial.setAttribute("aria-valuetext", name);
    shutter.setAttribute("aria-label", `Go to ${name}`);
  };
  const settle = () => paint(-index * STEP);

  // Dragging: follow the pointer around the centre, clicking at each detent.
  let drag = null;
  const angleOf = (event) => {
    const box = dial.getBoundingClientRect();
    return Math.atan2(event.clientY - (box.top + box.height / 2), event.clientX - (box.left + box.width / 2)) * 180 / Math.PI;
  };
  dial.addEventListener("pointerdown", (event) => {
    if (event.button !== 0) return;
    drag = { x: event.clientX, y: event.clientY, angle: angleOf(event), start: -index * STEP, turned: 0, moved: false };
    dial.setPointerCapture(event.pointerId);
  });
  dial.addEventListener("pointermove", (event) => {
    if (!drag) return;
    if (!drag.moved && Math.hypot(event.clientX - drag.x, event.clientY - drag.y) < 5) return;
    if (!drag.moved) { drag.moved = true; dial.classList.add("is-turning"); knob.style.transition = "none"; }
    const angle = angleOf(event);
    drag.turned += ((angle - drag.angle + 540) % 360) - 180;
    drag.angle = angle;
    const min = -(marks.length - 1) * STEP;
    const live = Math.max(min - 14, Math.min(14, drag.start + drag.turned));
    paint(live);
    select(Math.round(-live / STEP));
  });
  const release = () => {
    if (!drag) return;
    knob.style.transition = "";
    dial.classList.remove("is-turning");
    if (!drag.moved) select((index + 1) % marks.length);
    drag = null;
    settle();
  };
  dial.addEventListener("pointerup", release);
  dial.addEventListener("pointercancel", release);

  dial.addEventListener("keydown", (event) => {
    const moves = { ArrowRight: 1, ArrowUp: 1, ArrowLeft: -1, ArrowDown: -1, Home: -Infinity, End: Infinity };
    if (event.key in moves) {
      event.preventDefault();
      const step = moves[event.key];
      select(Number.isFinite(step) ? index + step : step < 0 ? 0 : marks.length - 1);
      settle();
    } else if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      fire();
    }
  });

  function fire() {
    shutter.classList.add("is-pressed");
    setTimeout(() => shutter.classList.remove("is-pressed"), 150);
    feel.play("shutter");
    const href = marks[index].dataset.href;
    if (!href.startsWith("#")) {
      setTimeout(() => { location.href = href; }, reduceMotion.matches ? 0 : 180);
      return;
    }
    const target = document.querySelector(href);
    history.pushState(null, "", href);
    target.scrollIntoView({ behavior: reduceMotion.matches ? "auto" : "smooth" });
    target.setAttribute("tabindex", "-1");
    target.focus({ preventScroll: true });
    focusFrame(target);
  }
  shutter.addEventListener("click", fire);

  select(0, { silent: true });
  settle();
}
