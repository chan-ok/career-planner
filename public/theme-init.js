// Apply the saved appearance before the first paint, including the session screen.
(() => {
  let theme;
  try {
    theme = localStorage.getItem("theme");
  } catch {
    // System appearance is available even in storage-restricted contexts.
  }
  const dark = theme === "dark" ||
    (theme !== "light" && matchMedia("(prefers-color-scheme: dark)").matches);
  document.documentElement.dataset.theme = dark ? "dark" : "light";
})();
