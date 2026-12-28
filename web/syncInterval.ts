export const syncMinutes = () =>
  Math.max(
    1,
    Math.min(1440, Number(localStorage.getItem("leaflow.syncMinutes")) || 15),
  );
