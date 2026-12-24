export {};

if (
  (localStorage.getItem("leaflow.language") ||
    (navigator.language.startsWith("zh") ? "zh-CN" : "en")) === "en"
) {
  document.documentElement.lang = "en";
  document.title = "Leaflow · Offline";
  document.querySelector("h1")!.textContent = "Leaflow is offline";
  document.querySelector("p")!.textContent =
    "Connect to the internet to continue reading.";
  document.querySelector("button")!.textContent = "Reconnect";
}

document.querySelector("button")!.onclick = () => location.replace("/");

import { snapshots, removeSaved } from "./offlineStore";
const en = document.documentElement.lang === "en";
const saved = snapshots();
if (saved.length)
  document.querySelector("p")!.textContent = en
    ? "Saved on this device"
    : "已保存在此设备";
for (const row of saved) {
  const box = document.createElement("details"),
    heading = document.createElement("summary"),
    article = document.createElement("article"),
    remove = document.createElement("button");
  heading.textContent = row.title;
  article.textContent = row.body;
  remove.textContent = en ? "Remove" : "移除";
  remove.onclick = () => {
    removeSaved(row.id);
    box.remove();
  };
  box.append(heading, article, remove);
  document.body.append(box);
}
