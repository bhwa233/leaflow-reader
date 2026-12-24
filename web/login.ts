export {};

const demo = document.documentElement.dataset.demo === "true";
const en =
  (localStorage.getItem("leaflow.language") ||
    (navigator.language.startsWith("zh") ? "zh-CN" : "en")) === "en";
document.documentElement.lang = en ? "en" : "zh-CN";
const lang = document.querySelector<HTMLButtonElement>("#language")!;
lang.textContent = en ? "简体中文" : "English";
lang.onclick = () => {
  localStorage.setItem("leaflow.language", en ? "zh-CN" : "en");
  location.reload();
};
if (demo) {
  document.querySelector("#intro")!.textContent = en
    ? "Public demo · Username test · Password test"
    : "公开演示 · 账号 test · 密码 test";
  document.querySelector("#username")!.textContent = en ? "Username" : "账号";
  document.querySelector<HTMLInputElement>("input[name=email]")!.type = "text";
}
if (en) {
  document.title = "Sign in · Leaflow";
  if (!demo) {
    document.querySelector("#intro")!.textContent = "Personal RSS reader";
    document.querySelector("#username")!.textContent = "Email";
  }
  document.querySelector("#password-label")!.textContent = "Password";
  document.querySelector("form button")!.textContent = "Sign in";
}
const form = document.querySelector("form")!;
form.onsubmit = async (e) => {
  e.preventDefault();
  const button = form.querySelector("button")!,
    out = form.querySelector("output")!;
  button.disabled = true;
  try {
    const r = await fetch("/better-auth/sign-in/email", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(Object.fromEntries(new FormData(form))),
    });
    if (r.ok) {
      location.replace("/");
      return;
    }
    out.textContent =
      r.status === 429
        ? en
          ? "Too many attempts. Try later."
          : "尝试次数过多，请稍后重试"
        : en
          ? "Sign-in failed. Check your credentials."
          : "登录失败，请检查账号和密码";
  } catch {
    out.textContent = en ? "Connection failed. Try again." : "连接失败，请重试";
  } finally {
    button.disabled = false;
  }
};
