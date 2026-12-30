const steps = [
  ["Trigger workflow", "Send the run to n8n", "The webhook starts a manual workflow execution.", "▶"],
  ["Discover a topic", "Find and select a YouTube topic", "n8n gathers candidate topics and selects one for the Short.", "⌕"],
  ["Write script and captions", "Prepare title and three scenes", "Gemini prepares the video title, script and caption scenes.", "✎"],
  ["Render and validate", "Build a vertical MP4", "The renderer turns the captions into an 18-second MP4.", "▣"],
  ["Upload privately", "Send the MP4 to YouTube", "The workflow uploads to the YouTube channel configured in n8n.", "↑"],
  ["Confirm upload", "Get the video ID and Studio link", "A successful receipt contains a confirmed YouTube video ID.", "◇"],
];

const pageNames = {
  workflow: "Workflow",
  history: "Run history",
  connections: "Connections",
  profile: "Channel profile",
  guide: "User guide",
};

const states = { done: "Completed", idle: "Ready", queued: "Queued", running: "Running", failed: "Failed", unknown: "Awaiting confirmation" };
const byId = (id) => document.getElementById(id);
const element = (tag, content, className) => {
  const node = document.createElement(tag);
  if (content) node.textContent = content;
  if (className) node.className = className;
  return node;
};

const role = document.querySelector(".layout").dataset.role;
const personal = role === "user";
if (role === "admin") {
  pageNames.members = "Manage users";
  document.querySelector('[data-page="members"]').hidden = false;
}
let assigned = true;
const storagePrefix = (document.querySelector(".layout").dataset.user || "demo") + ":";
function restore(key, fallback) {
  try {
    const saved = localStorage.getItem(storagePrefix + key);
    return saved ? JSON.parse(saved) : fallback;
  } catch {
    return fallback;
  }
}

function save(key, value) {
  try {
    localStorage.setItem(storagePrefix + key, JSON.stringify(value));
    return true;
  } catch {
    return false;
  }
}

const examples = [
  { id: "demo-success", title: "Why do stars twinkle?", mode: "demo", state: "done", time: Date.now() - 7200000, duration: 5 },
  { id: "demo-error", title: "Why are honeycombs hexagonal?", mode: "demo", state: "failed", time: Date.now() - 14400000, duration: 3, stage: 3, message: "Sample error: the MP4 renderer was unavailable." },
];
const savedRuns = restore("pilotdaily-runs-v1", []);
let runs = Array.isArray(savedRuns) ? savedRuns : [];
let profile = restore("pilotdaily-profile-v1", null);
let mode = "checking";
let testWebhook = true;
let current = null;
let selectedStep = null;
let busy = false;

const formatter = new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" });
const viewTime = (time) => formatter.format(new Date(time));
const videoIdIsValid = (value) => typeof value === "string" && /^[A-Za-z0-9_-]{11}$/.test(value);

function visibleRuns() {
  return mode === "demo" ? [...runs.filter((run) => run.mode === "demo"), ...examples] : runs.filter((run) => run.mode === "live");
}

function addStudioLink(container, videoId) {
  if (!videoIdIsValid(videoId)) return;
  const link = element("a", "Open in YouTube Studio", "subtle-link");
  link.href = "https://studio.youtube.com/video/" + videoId + "/edit";
  link.target = "_blank";
  link.rel = "noopener noreferrer";
  container.append(link);
}

function pathState(index) {
  if (!current) return "queued";
  if (current.state === "done") return "done";
  if (current.mode === "live") {
    if (index !== 0) return "queued";
    return current.state;
  }
  if (index < current.stage) return "done";
  if (index === current.stage) return current.state;
  return "queued";
}

function renderStages() {
  const list = byId("stages");
  const focused = document.activeElement?.dataset.step;
  list.replaceChildren();
  steps.forEach(([title, summary, explanation, icon], index) => {
    const state = pathState(index);
    const row = element("li", "", "stage " + state);
    const marker = element("span", state === "done" ? "✓" : state === "failed" ? "!" : icon, "stage-icon");
    marker.setAttribute("aria-hidden", "true");
    const button = element("button");
    button.type = "button";
    button.dataset.step = index;
    button.title = explanation;
    button.setAttribute("aria-pressed", String(selectedStep === index));
    const copy = element("span", "", "stage-copy");
    copy.append(element("span", title, "stage-name"), element("span", summary, "stage-summary"));
    button.append(marker, copy, element("span", states[state], "stage-status"));
    button.addEventListener("click", () => {
      selectedStep = selectedStep === index ? null : index;
      list.querySelectorAll("[data-step]").forEach((item) => {
        item.setAttribute("aria-pressed", String(Number(item.dataset.step) === selectedStep));
      });
      renderDetails();
    });
    row.append(button);
    list.append(row);
  });
  if (focused !== undefined) list.querySelector('[data-step="' + focused + '"]')?.focus();
}

function renderDetails() {
  const panel = byId("details");
  const state = current?.state ?? "idle";
  const status = byId("run-status");
  status.textContent = states[state];
  status.className = "badge " + state;
  panel.replaceChildren();

  if (selectedStep !== null) {
    const [title, , explanation] = steps[selectedStep];
    panel.append(element("h3", title), element("p", explanation));
    if (current?.mode === "live" && selectedStep > 0 && state !== "done") {
      panel.append(element("p", "Intermediate step updates are unavailable for this webhook."));
    }
  }

  if (!current) {
    if (selectedStep === null) panel.append(element("p", "Start a run to see its status and upload receipt."));
    return;
  }
  if (selectedStep === null || selectedStep === 5) {
    panel.append(element("h3", current.title));
  }
  if (current.message) panel.append(element("p", current.message));
  if (state === "running" && current.mode === "live") {
    panel.append(element("p", "Waiting for the final n8n response. Track individual steps in the n8n editor."));
  }
  if (state === "done" && current.mode === "demo") {
    panel.append(element("p", "Sample private upload. Demo runs do not create a video on YouTube.", "sample-result"));
  }
  if (state === "done" && videoIdIsValid(current.videoId)) {
    const values = element("dl", "", "key-values");
    const pair = element("div");
    pair.append(element("dt", "Video ID"), element("dd", current.videoId));
    values.append(pair);
    panel.append(values);
    addStudioLink(panel, current.videoId);
  }
  if (state !== "running") panel.append(element("p", viewTime(current.time) + " · " + current.duration + " sec"));
}

function renderHistory() {
  const container = byId("history-list");
  container.replaceChildren();
  if (!visibleRuns().length) {
    container.append(element("p", "Completed runs will appear here.", "history-empty"));
    return;
  }
  for (const run of visibleRuns()) {
    const row = element("article", "", "history-row");
    const copy = element("div");
    copy.append(element("h3", run.title), element("p", viewTime(run.time) + " · " + run.duration + " sec", "muted"));
    const actions = element("div", "", "history-actions");
    const open = element("button", "View run", "button secondary-button");
    open.type = "button";
    open.disabled = busy;
    open.addEventListener("click", () => {
      current = run;
      selectedStep = null;
      renderRun();
      window.location.hash = "workflow";
    });
    actions.append(element("span", states[run.state], "badge " + run.state));
    actions.append(open);
    row.append(copy, actions);
    container.append(row);
  }
}

function renderConnections() {
  const list = byId("connection-list");
  list.replaceChildren();
  const labels = [
    ["n8n", mode === "live" ? "Uses the " + (testWebhook ? "test" : "production") + " webhook configured on your Mac." : "Run the local app on your Mac to use your webhook.", mode === "live" ? "Local route configured" : "Demo only"],
    ["Gemini API", "Set the script and caption credentials inside the n8n workflow.", "Managed in n8n"],
    ["YouTube Data API", "Set the discovery API credential in n8n.", "Managed in n8n"],
    ["YouTube channel", "Connect or review the upload credential in n8n.", "Managed in n8n"],
    ["MP4 renderer", "Keep the renderer process running while you generate a Short.", "Managed on your Mac"],
  ];
  for (const [name, detail, status] of labels) {
    const row = element("li");
    const text = element("div");
    text.append(element("h3", name), element("p", detail, "muted"));
    row.append(text, element("span", status, "badge"));
    list.append(row);
  }
}

function renderRun() {
  const run = byId("run");
  run.disabled = busy || !assigned || mode === "checking";
  byId("run-label").textContent = busy ? "Running…" : mode === "demo" ? "Run demo" : "Run workflow";
  renderStages();
  renderDetails();
  renderHistory();
}

const pause = (duration) => new Promise((resolve) => setTimeout(resolve, duration));

async function demoRun() {
  for (let stage = 0; stage < steps.length; stage++) {
    current.stage = stage;
    renderRun();
    await pause(stage === 3 ? 900 : 460);
  }
  current.state = "done";
}

function needsSignIn(response) {
  if (!role || response.status !== 401) return false;
  location.replace("/?auth=expired" + (role === "admin" ? "&admin=1" : ""));
  return true;
}

async function liveRun() {
  try {
    const response = await fetch("/api/run", { method: "POST", headers: { "Content-Type": "application/json" }, body: "{}" });
    if (needsSignIn(response)) return false;
    const data = await response.json();
    if (!response.ok || !videoIdIsValid(data.videoId)) {
      current.state = data.uncertain || response.ok ? "unknown" : "failed";
      current.message = typeof data.message === "string" ? data.message : "No upload receipt was confirmed. Check n8n and YouTube Studio before running again.";
      return;
    }
    current.state = "done";
    current.title = typeof data.title === "string" && data.title.trim() ? data.title : "Private Short";
    current.videoId = data.videoId;
  } catch {
    current.state = "unknown";
    current.message = "The connection ended before an upload receipt arrived. Check n8n and YouTube Studio before running again.";
  }
}

async function runWorkflow() {
  if (busy || !assigned || mode === "checking") return;
  busy = true;
  selectedStep = null;
  const time = Date.now();
  const demoTitle = profile?.niche ? ("Short about " + profile.niche) : "Why do rainbows form?";
  current = { id: crypto.randomUUID(), time, mode, state: "running", stage: 0, title: mode === "demo" ? demoTitle : "Manual n8n run" };
  renderRun();
  try {
    if (await (mode === "demo" ? demoRun() : liveRun()) === false) return;
    current.duration = Math.round((Date.now() - time) / 1000);
    runs = [current, ...runs].slice(0, 30);
    save("pilotdaily-runs-v1", runs);
  } finally {
    busy = false;
    renderRun();
  }
}

const dialog = byId("confirm-run");
byId("run").addEventListener("click", () => {
  if (mode === "demo") {
    void runWorkflow();
  } else if (mode === "live") {
    dialog.returnValue = "";
    dialog.showModal();
  }
});
dialog.addEventListener("close", () => {
  if (dialog.returnValue === "start") void runWorkflow();
});

function renderChannel() {
  const name = profile?.channel || "Your channel";
  byId("channel-name").textContent = name;
  byId("channel-initials").textContent = profile?.channel ? name.split(/\s+/).slice(0, 2).map((word) => word[0]).join("").toUpperCase() : "PD";
}

const form = byId("profile-form");
const account = document.querySelector(".layout").dataset.user;
const feedback = byId("profile-status");
const controls = [...form.querySelectorAll("input, select, button")];
const edited = new Set();
form.addEventListener("input", event => edited.add(event.target.name));
const setBusy = busy => controls.forEach(control => control.disabled = busy);
let savedPreferences = {};

function showProfile() {
  if (!profile) return;
  for (const key of ["full_name", "phone_number", "channel", "handle", "niche", "language", "region", "hashtags"]) {
    if (!edited.has(key) && typeof profile[key] === "string") form.elements[key].value = profile[key];
  }
  if (!edited.has("ages")) {
    for (const box of form.querySelectorAll('[name="ages"]')) box.checked = profile.ages?.includes(box.value) ?? false;
  }
  renderChannel();
}

async function requestSettings(path, method, data) {
  const response = await fetch("/api/v1/me/" + path, {
    method, headers: {"Content-Type":"application/json", "X-Profile-Account":account}, body: JSON.stringify(data),
    signal: AbortSignal.timeout(20000)
  });
  const result = await response.json();
  if (!response.ok) throw new Error(result.message || result.detail?.[0]?.msg || "Profile unavailable.");
  return result;
}

async function loadProfile() {
  if (!account) return showProfile();
  const submit = form.querySelector('[type="submit"]');
  submit.disabled = true;
  feedback.textContent = "Loading saved profile…";
  try {
    const data = await requestSettings("initialize", "POST", {});
    savedPreferences = data.preferences || {};
    const prefs = savedPreferences;
    profile = {
      ...(data.preferences ? {} : profile),
      full_name: data.full_name || "", phone_number: data.phone_number || ""
    };
    if (data.preferences) Object.assign(profile, {
      channel: prefs.channel, handle: prefs.handle, niche: prefs.niche || prefs.categories?.[0] || "",
      language: prefs.language, region: prefs.region, ages: prefs.audience_age_groups,
      hashtags: (prefs.hashtags || []).join(", ")
    });
    showProfile();
    feedback.textContent = "";
    return true;
  } catch (error) {
    feedback.textContent = "Could not load profile. " + error.message + " Save profile will retry.";
    return false;
  } finally {
    submit.disabled = false;
  }
}
let profileReady = loadProfile();

form.addEventListener("submit", async event => {
  event.preventDefault();
  if (account && !(await profileReady)) {
    profileReady = loadProfile();
    if (await profileReady) feedback.textContent = "Profile loaded. Review your changes and save again.";
    return;
  }
  const values = new FormData(form);
  const draft = Object.fromEntries(values);
  for (const key of Object.keys(draft)) draft[key] = draft[key].trim();
  draft.ages = values.getAll("ages");
  draft.phone_number = draft.phone_number.replace(/[\s()-]/g, "");
  if (draft.region.toUpperCase() === "IN" && /^\d{10}$/.test(draft.phone_number)) {
    draft.phone_number = "+91" + draft.phone_number;
  }
  if (draft.phone_number && !/^\+[1-9]\d{6,14}$/.test(draft.phone_number)) {
    feedback.textContent = "Enter a phone number with country code, for example +919876543210.";
    form.elements.phone_number.focus();
    return;
  }
  if (!account && (!draft.channel || !draft.niche || !draft.ages.length)) {
    feedback.textContent = "Enter a channel name and niche, and select at least one age band.";
    return;
  }
  if (!account) {
    profile = draft;
    feedback.textContent = save("pilotdaily-profile-v1", profile) ? "Demo profile saved in this browser." : "Saved for this session.";
    renderChannel();
    return;
  }
  setBusy(true);
  feedback.textContent = "Saving...";
  try {
    const preferences = {
      channel: draft.channel, handle: draft.handle, niche: draft.niche,
      region: draft.region.toUpperCase(), language: draft.language,
      timezone: savedPreferences.timezone || Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC",
      categories: [draft.niche, ...(savedPreferences.categories || []).slice(1)].filter(Boolean),
      audience_age_groups: draft.ages,
      hashtags: draft.hashtags.split(/[,\s]+/).map(tag => tag.trim()).filter(Boolean)
    };
    const data = await requestSettings("settings", "PUT", {
      full_name: draft.full_name || null, phone_number: draft.phone_number || null, preferences
    });
    savedPreferences = data.preferences;
    profile = draft;
    renderChannel();
    form.elements.phone_number.value = draft.phone_number;
    feedback.textContent = draft.niche && draft.ages.length
      ? "Profile saved to your account."
      : "Profile saved. Add a niche and viewer age to finish audience settings.";
  } catch (error) {
    feedback.textContent = error.message + " Changes were not confirmed.";
  } finally {
    setBusy(false);
  }
});
renderChannel();

async function loadMembers(change) {
  const status = byId("member-status");
  const list = byId("member-list");
  status.textContent = change ? "Saving…" : "Loading…";
  try {
    const response = await fetch("/api/members", change ? {
      method:"POST", headers:{"Content-Type":"application/json"}, body:JSON.stringify(change)
    } : {});
    if (needsSignIn(response)) return;
    const data = await response.json();
    if (!response.ok) throw Error(data.message || "Admin access required.");
    list.replaceChildren();
    status.textContent = data.users.length ? (change ? "User settings saved." : "") : "No users yet.";
    for (const user of data.users) {
      const row = element("form","","card member-row");
      const name = element("div");
      name.append(element("h2",user.email || user.id),element("p",user.id,"muted"));
      const field = element("label","Webhook path");
      const path = element("input");
      path.placeholder = "webhook/shorts-name";
      path.value = user.path;
      field.append(path);
      const pause = element("label"," Pause access");
      const checkbox = element("input");
      checkbox.type = "checkbox";
      checkbox.checked = user.disabled;
      pause.prepend(checkbox);
      const save = element("button","Save","button primary");
      row.append(name,field,pause,save);
      row.onsubmit = async event => {
        event.preventDefault();
        save.disabled = true;
        await loadMembers({id:user.id,path:path.value.trim(),disabled:checkbox.checked});
        save.disabled = false;
      };
      list.append(row);
    }
  } catch (error) { status.textContent = error.message; }
}
byId("refresh-users").onclick = () => loadMembers();

function showPage() {
  const hash = window.location.hash.slice(1);
  const page = Object.hasOwn(pageNames, hash) && !(personal && hash === "connections") ? hash : "workflow";
  if (hash && hash !== page) history.replaceState(null, "", "#" + page);
  if (page === "members") loadMembers();
  byId("page-name").textContent = pageNames[page];
  document.querySelectorAll(".page").forEach((section) => { section.hidden = section.id !== page; });
  document.querySelectorAll("[data-page]").forEach((link) => {
    if (link.dataset.page === page) link.setAttribute("aria-current", "page");
    else link.removeAttribute("aria-current");
  });
  return page;
}

function openWorkflow() {
  if (window.location.hash !== "#workflow") window.history.pushState(null, "", "#workflow");
  showPage();
  window.scrollTo(0, 0);
}

document.querySelectorAll('a[href="#workflow"]').forEach((link) => {
  link.addEventListener("click", (event) => {
    if (event.button !== 0 || event.metaKey || event.ctrlKey || event.altKey || event.shiftKey) return;
    event.preventDefault();
    openWorkflow();
  });
});

window.addEventListener("hashchange", showPage);
showPage();

async function loadMode() {
  if (role) assigned = false;
  try {
    const response = await fetch("/api/status", { signal: AbortSignal.timeout(22000) });
    if (needsSignIn(response)) return;
    if (role && !response.ok) throw Error("Status unavailable");
    const status = response.ok ? await response.json() : null;
    if (role) assigned = status?.assigned === true;
    mode = status?.pilotDailyLocal === true ? "live" : "demo";
    testWebhook = status?.testWebhook !== false;
  } catch {
    if (role) {
      byId("mode").textContent = "Unavailable";
      const retry = element("button","Retry","button secondary-button");
      retry.onclick = () => { retry.disabled = true; void loadMode(); };
      byId("notice").replaceChildren("Could not verify your connection. ",retry);
      return;
    }
    mode = "demo";
  }
  current = visibleRuns()[0] ?? null;
  const live = mode === "live";
  const modeLabel = byId("mode");
  modeLabel.textContent = live ? (personal ? "User" : "Admin · Local n8n") : "Demo mode";
  modeLabel.classList.toggle("live", live);
  byId("endpoint-label").textContent = live ? (testWebhook ? "Test webhook" : "Production webhook") : "Demo";
  byId("notice").textContent = live
    ? (testWebhook ? "In n8n, click Execute workflow before starting each test run." : "This app sends the run to the production webhook configured on your Mac.")
    : "Demo data only. To use the webhook running on your Mac, start the local PilotDaily app.";
  if (!assigned) {
    byId("endpoint-label").textContent = "Not connected";
    byId("notice").textContent = live ? "Ask your admin to assign your n8n workflow, then refresh this page." : "Could not load your workflow. Refresh to retry.";
  }
  renderConnections();
  renderRun();
}
renderRun();
void loadMode();

// Decorative star field, independent of workflow execution.
function setupSky(canvas) {
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  const motion = matchMedia("(prefers-reduced-motion: reduce)");
  const stars = Array.from({ length: 540 }, () => [Math.random(), Math.random(), Math.random()]);
  const tau = Math.PI * 2;
  let width, height, frame, visible = false;
  let x = 0, y = 0, dx = 0, dy = 0;

  function draw(now) {
    const t = motion.matches ? 0 : now / 1000;
    x = motion.matches ? 0 : x + (dx - x) * .07;
    y = motion.matches ? 0 : y + (dy - y) * .07;
    ctx.clearRect(0, 0, width, height);
    ctx.fillStyle = "#c0eaff";
    for (const [u, v, z] of stars) {
      const size = .45 + z ** 6 * 1.6;
      ctx.globalAlpha = .44 + .32 * Math.sin(t * (1 + z) + u * 100);
      ctx.fillRect((width * (1 + u) + (t * 3 + x * 2) * z) % width, v * height + y * z, size, size);
    }
    ctx.globalAlpha = 1;
    ctx.save();
    const mobile = innerWidth <= 540;
    const radius = mobile ? 57 : Math.min(72, width * .115);
    ctx.translate(width * (mobile ? .5 : innerWidth <= 1100 ? .79 : .62) + x,
      (mobile ? 80 : 103) + y + Math.sin(t) * 3);
    ctx.scale(radius, radius);
    const halo = ctx.createRadialGradient(0, 0, 0, 0, 0, 1.4);
    halo.addColorStop(0, "#51bcff55");
    halo.addColorStop(1, "#287aff00");
    ctx.fillStyle = halo;
    ctx.fillRect(-1.4, -1.4, 2.8, 2.8);
    ctx.shadowColor = "#5acaff";
    ctx.shadowBlur = 10;
    ctx.fillStyle = "white";
    ctx.lineWidth = 1 / radius;
    function light(a, b, r) {
      ctx.beginPath();
      ctx.arc(a, b, r, 0, tau);
      ctx.fill();
    }
    for (let i = 0; i < 3; i++) {
      ctx.save();
      ctx.rotate(t * .13 + i * tau / 3);
      ctx.strokeStyle = "#a3dfff66";
      ctx.beginPath();
      ctx.ellipse(0, 0, 1, .69, 0, 0, tau);
      ctx.stroke();
      const angle = t * .55 + i * 2;
      light(Math.cos(angle), .69 * Math.sin(angle), .026);
      ctx.restore();
    }
    ctx.strokeStyle = "#c6f5ff";
    ctx.beginPath();
    ctx.moveTo(-.25, -.44);
    ctx.lineTo(.51, 0);
    ctx.lineTo(-.25, .44);
    ctx.closePath();
    ctx.stroke();
    for (const [a,b] of [[-.25,-.44],[.51,0],[-.25,.44]]) light(a,b,.035);
    ctx.restore();
    if (!motion.matches) frame = requestAnimationFrame(draw);
  }

  function refresh() {
    cancelAnimationFrame(frame);
    if (!visible || document.hidden || !width || !height) return;
    draw(performance.now());
  }
  new ResizeObserver(() => {
    width = canvas.clientWidth;
    height = canvas.clientHeight;
    const ratio = Math.min(devicePixelRatio, 2);
    canvas.width = width * ratio;
    canvas.height = height * ratio;
    ctx.scale(ratio, ratio);
    refresh();
  }).observe(canvas);
  new IntersectionObserver(([entry]) => {
    visible = entry.isIntersecting;
    refresh();
  }).observe(canvas);
  motion.addEventListener("change", refresh);
  document.addEventListener("visibilitychange", refresh);
  canvas.parentElement.addEventListener("pointermove", event => {
    const rect = canvas.getBoundingClientRect();
    dx = ((event.clientX - rect.left) / width - .5) * 20;
    dy = ((event.clientY - rect.top) / height - .5) * 16;
  });
  canvas.parentElement.addEventListener("pointerleave", () => { dx = dy = 0; });
}
setupSky(byId("sky"));
