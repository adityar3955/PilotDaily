const el = id => document.getElementById(id);
const message = el("login-error");
const local = location.hostname === "127.0.0.1" || location.hostname === "localhost";

const motion = matchMedia("(prefers-reduced-motion: reduce)");
const screen = el("signin");

function flight() {
  const canvas = document.createElement("canvas");
  canvas.setAttribute("aria-hidden", "true");
  canvas.className = "flight";
  const ctx = canvas.getContext("2d");
  if (!ctx) return () => {};
  screen.prepend(canvas);
  const stars = Array.from({length: 850}, () => {
    const angle = Math.random() * 2 * Math.PI;
    const r = Math.random() ** .66 + .025;
    return [Math.cos(angle)*r, Math.sin(angle)*r, Math.random()];
  });
  let w, h, scale, x, y, frame, start, finish;
  let px = 0, py = 0, dx = 0, dy = 0;
  function resize() {
    const rect = screen.querySelector(".planet").getBoundingClientRect();
    const bounds = screen.getBoundingClientRect();
    x = rect.left + rect.width/2 - bounds.left;
    y = rect.top + rect.height/2 - bounds.top;
    w = bounds.width;
    h = bounds.height;
    scale = Math.max(w,h) * .65;
    const ratio = Math.min(devicePixelRatio, 2);
    canvas.width = w * ratio;
    canvas.height = h * ratio;
    ctx.scale(ratio, ratio);
  }
  function paint(now) {
    const t = start == null ? 0 : Math.min(1, Math.max(0,now-start)/1350);
    const speed = t*t;
    const shift = 1 - (1-t)**3;
    px += (dx-px)*.06;
    py += (dy-py)*.06;
    const cx = x + (w/2-x)*shift;
    const cy = y + (h/2-y)*shift;
    ctx.clearRect(0,0,w,h);
    const glow = ctx.createRadialGradient(cx,cy,0,cx,cy,scale*(.32+speed));
    glow.addColorStop(0,"#e2fcff");
    glow.addColorStop(.15,"#58cfff");
    glow.addColorStop(1,"#1260eb00");
    ctx.globalAlpha = speed;
    ctx.fillStyle = glow;
    ctx.fillRect(0,0,w,h);
    ctx.lineCap = "round";
    for (const [a,b,depth] of stars) {
      const z = 1.03 - (depth + now*.000022 + speed*t*2.4)%1;
      const u = (a*scale + px*(1-shift))/z;
      const v = (b*scale + py*(1-shift))/z;
      if (cx+u < -50 || cx+u > w+50 || cy+v < -50 || cy+v > h+50) continue;
      ctx.globalAlpha = Math.min(1,.15+(1-z)*.8+speed);
      ctx.strokeStyle = depth>.6 ? "#86cbff" : "#eefaff";
      ctx.lineWidth = .6+depth+speed;
      ctx.beginPath();
      ctx.moveTo(cx+u, cy+v);
      ctx.lineTo(cx+u*(1+speed*.85)+.2, cy+v*(1+speed*.85));
      ctx.stroke();
    }
    if (t===1) { finish(); return; }
    if (!motion.matches || finish) frame=requestAnimationFrame(paint);
  }
  const observer = new ResizeObserver(() => {
    resize();
    if (motion.matches && !finish) paint(0);
  });
  observer.observe(screen);
  screen.onpointermove = e => {
    dx = (e.clientX/w-.5)*25;
    dy = (e.clientY/h-.5)*20;
  };
  function restart() {
    cancelAnimationFrame(frame);
    paint(performance.now());
  }
  motion.addEventListener("change",restart);
  resize();
  restart();
  return async () => {
    if (!motion.matches && !document.hidden) {
      screen.classList.add("launch");
      start = performance.now();
      await new Promise(resolve => { finish = resolve; setTimeout(resolve,1550); });
    }
    observer.disconnect();
    motion.removeEventListener("change",restart);
    cancelAnimationFrame(frame);
  };
}

let launch;
async function enter(demo = false) {
  if (launch) await launch();
  el("signin").remove();
  document.querySelector(".layout").hidden = false;
  if (demo) el("logout").textContent = "Exit demo";
  el("logout").onclick = async () => {
    try {
      if (!demo && !(await fetch("/api/logout", {method:"POST"})).ok) throw Error();
      location.replace(location.pathname);
    } catch {
      alert("Could not sign out. Check the local server and try again.");
    }
  };
  await import("./app.js");
}

const button = el("login");
let access = "user";
const switchAccess = el("switch-access");
let view = "user";
const screens = {
  user: ["Welcome back", "Sign in to your personal workspace.", "Sign in"],
  admin: ["Admin login", "Sign in with the designated admin account.", "Sign in"],
  signup: ["Create account", "Set up your PilotDaily workspace.", "Create account"],
  recover: ["Forgot password?", "Enter your email to get a password reset link.", "Send reset link"],
  reset: ["New password", "Choose a new password for your account.", "Update password"],
  verify: ["Check your inbox", "Open the confirmation link in this browser to finish signing up."],
  sent: ["Check your inbox", "If your account exists, open the latest reset link in this browser."],
  updated: ["Password updated", "Sign in with your new password."],
  created: ["Account created", "You can now sign in with your email."]
};
function showPassword(show) {
  el("password").type = show ? "text" : "password";
  el("show-pass").setAttribute("aria-pressed",String(show));
  el("show-pass").setAttribute("aria-label",show ? "Hide password" : "Show password");
}
el("show-pass").onclick = () => showPassword(el("password").type === "password");
function chooseAccess(next) {
  view = next;
  const admin = next === "admin";
  const login = admin || next === "user";
  const [title,info,action] = screens[next];
  if (login || next === "signup") access = admin ? "admin" : "user";
  el("signin-title").textContent = title;
  el("instructions").textContent = info;
  el("signal").textContent = next === "verify" || next === "sent" ? "Email verification" : "Creator workspace";
  el("email-login").hidden = !action;
  button.hidden = el("email-divider").hidden = !(login || next === "signup");
  el("email-field").hidden = el("email").disabled = next === "reset";
  el("password-field").hidden = el("password").disabled = next === "recover";
  el("forgot").hidden = !login;
  el("pass-label").textContent = next === "reset" ? "New password" : "Password";
  el("password").autocomplete = login ? "current-password" : "new-password";
  el("password").minLength = login ? 1 : 8;
  el("password").placeholder = login ? "Enter password" : "At least 8 characters";
  el("password").value = "";
  showPassword(false);
  el("submit-label").textContent = action || "";
  el("auth-links").hidden = admin;
  el("auth-prompt").textContent = next === "user" ? "New to PilotDaily?" : next === "signup" ? "Already registered?" : "";
  el("change-auth").textContent = next === "user" ? "Sign up" : next === "signup" ? "Sign in" : "Back to sign in";
  switchAccess.hidden = !login;
  switchAccess.querySelector("span").textContent = admin ? "Back to user login" : "Admin login";
  switchAccess.querySelector("svg").style.display = admin ? "none" : "";
  message.textContent = "";
}
switchAccess.onclick = () => chooseAccess(access === "admin" ? "user" : "admin");
el("change-auth").onclick = () => chooseAccess(view === "user" ? "signup" : access);
el("forgot").onclick = () => { chooseAccess("recover"); el("email").focus(); };
function busyLogin(value) {
  for (const control of document.querySelectorAll(".access button")) control.disabled = value;
  el("email-login").setAttribute("aria-busy",String(value));
}
const denied = "This account has no admin access. Switch back to user login to continue.";
el("email-login").onsubmit = async event => {
  event.preventDefault();
  message.textContent = "";
  busyLogin(true);
  const action = view === "user" || view === "admin" ? "password" : view;
  const payload = {};
  if (action !== "reset") payload.email = el("email").value.trim();
  if (action !== "recover") payload.password = el("password").value;
  try {
    const response = await fetch("/api/"+action, {
      method:"POST", headers:{"Content-Type":"application/json","X-Pilot-Role":access},
      body:JSON.stringify(payload)
    });
    const data = await response.json();
    if (response.ok) {
      if (action === "password") return location.replace("/?welcome=1");
      chooseAccess(action === "signup" ? (data.confirmed ? "created" : "verify") : action === "recover" ? "sent" : "updated");
    } else {
      if (action === "reset" && response.status === 401) chooseAccess("recover");
      message.textContent = data.message || (response.status === 403 ? (access === "admin" ? denied : "Access paused. Contact your admin.") : "Check your email and password and try again.");
    }
  } catch {
    message.textContent = "Unable to reach the local server.";
  } finally {
    busyLogin(false);
  }
};
button.onclick = async () => {
  busyLogin(true);
  message.textContent = "";
  try {
    const response = await fetch("/api/login", {method: "POST",headers:{"X-Pilot-Role":access}});
    if (!response.ok) throw Error();
    location.assign((await response.json()).url);
  } catch {
    message.textContent = "Unable to connect. Check your local server.";
    busyLogin(false);
  }
};

async function start() {
  try {
    const response = await fetch("/api/session", {cache:"no-store"});
    if (response.ok && response.headers.get("content-type")?.includes("application/json")) {
      const {signedIn, configured, userId, role, resetPending} = await response.json();
      const params = new URLSearchParams(location.search);
      if (params.has("welcome") || params.has("auth")) history.replaceState(null,"",location.pathname+location.hash);
      if (resetPending && params.get("auth") === "reset") {
        launch = flight();
        chooseAccess("reset");
        return;
      }
      if (signedIn && userId) {
        document.querySelector(".layout").dataset.user = userId;
        document.querySelector(".layout").dataset.role = role === "admin" ? "admin" : "user";
        if (params.has("welcome")) launch = flight();
        return enter();
      }

      launch = flight();
      button.firstChild.textContent = "Continue with Google ";
      el("email-login").hidden = false;
      el("email-submit").disabled = button.disabled = !configured;
      el("email").disabled = el("password").disabled = !configured;
      switchAccess.hidden = !configured;
      if (configured) chooseAccess(params.get("auth") === "denied" || params.has("admin") ? "admin" : "user");
      else el("instructions").textContent = "Connect Supabase in the server settings to enable sign-in.";
      if (params.get("auth") === "expired") message.textContent = "Your session ended. Please sign in again.";
      else if (params.has("auth")) message.textContent = params.get("auth") === "blocked" ? "Access paused. Contact your admin." : params.get("auth") === "denied" ? denied : "Link expired or invalid. Open the latest link in the same browser or try again.";
      button.hidden = false;
      return;
    }
    if (local) throw Error();
    launch = flight();
    el("signal").textContent = "Demo workspace";
    el("instructions").textContent = "Preview your Shorts workflow with sample data.";
    button.hidden = false;
    button.onclick = () => enter(true);
  } catch {
    el("instructions").textContent = "Start the local server and reload this page at 127.0.0.1:3000.";
  }
}
start();
