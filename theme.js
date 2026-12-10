// Apply the saved preference before first paint; storage can be unavailable.
// The "js" class lets CSS show controls that only work with scripts.
(() => {
  const root = document.documentElement;
  root.classList.add("js");
  let theme;
  try { theme = localStorage.getItem("theme"); } catch {}
  if (theme !== "light" && theme !== "dark") {
    theme = window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
  }
  root.dataset.theme = theme;
})();
