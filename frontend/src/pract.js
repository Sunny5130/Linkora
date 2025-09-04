/* =====================================================================================
   Vanilla JS SPA Starter (Router + Store + Components + Utils + Demo)
   - Single-file, no build step, no dependencies.
   - Features:
     • Tiny router with hash-based navigation
     • Global state store (pub/sub, actions, reducers)
     • LocalStorage persistence & optimistic updates
     • HTTP client with retry, timeout, and mock mode
     • UI library: component base class, templating, diff/patch renderer
     • Utilities: debounce, throttle, memoize, LRU cache, event bus, schema validation
     • Demo app: Posts (create/like/edit/delete), dark mode, search, toast system
   ===================================================================================== */

/* ---------------------------------- helpers ---------------------------------------- */

const isFn = (v) => typeof v === "function";
const isObj = (v) => v !== null && typeof v === "object" && !Array.isArray(v);
const clamp = (n, lo, hi) => Math.max(lo, Math.min(hi, n));
const uid = (p = "id") => `${p}_${Math.random().toString(36).slice(2, 10)}_${Date.now().toString(36)}`;

/* Debounce: postpone fn until quiet period */
function debounce(fn, wait = 250) {
  let t;
  return (...args) => {
    clearTimeout(t);
    t = setTimeout(() => fn(...args), wait);
  };
}

/* Throttle: ensure fn runs at most once per window */
function throttle(fn, wait = 250) {
  let last = 0, timer = null, pendingArgs = null;
  return function throttled(...args) {
    const now = Date.now();
    const remaining = wait - (now - last);
    if (remaining <= 0) {
      clearTimeout(timer);
      timer = null;
      last = now;
      fn.apply(this, args);
    } else {
      pendingArgs = args;
      if (!timer) {
        timer = setTimeout(() => {
          last = Date.now();
          fn.apply(this, pendingArgs);
          timer = null;
        }, remaining);
      }
    }
  };
}

/* Simple memoize (by JSON key) */
function memoize(fn) {
  const cache = new Map();
  return (...args) => {
    const key = JSON.stringify(args);
    if (cache.has(key)) return cache.get(key);
    const val = fn(...args);
    cache.set(key, val);
    return val;
  };
}

/* LRU cache */
class LRU {
  constructor(limit = 50) {
    this.limit = limit;
    this.map = new Map();
  }
  get(k) {
    if (!this.map.has(k)) return undefined;
    const v = this.map.get(k);
    this.map.delete(k);
    this.map.set(k, v);
    return v;
  }
  set(k, v) {
    if (this.map.has(k)) this.map.delete(k);
    this.map.set(k, v);
    if (this.map.size > this.limit) {
      const oldest = this.map.keys().next().value;
      this.map.delete(oldest);
    }
  }
  has(k) { return this.map.has(k); }
  clear() { this.map.clear(); }
}

/* Event bus */
class Emitter {
  constructor() { this.evt = new Map(); }
  on(type, fn) {
    if (!this.evt.has(type)) this.evt.set(type, new Set());
    this.evt.get(type).add(fn);
    return () => this.off(type, fn);
  }
  off(type, fn) {
    if (this.evt.has(type)) this.evt.get(type).delete(fn);
  }
  emit(type, payload) {
    if (!this.evt.has(type)) return;
    for (const fn of this.evt.get(type)) fn(payload);
  }
}
const bus = new Emitter();

/* Schema validation (very tiny) */
function validate(obj, schema) {
  // schema: { field: { required: bool, type: 'string'|'number'|'boolean'|'object'|'array', min, max } }
  const errors = [];
  for (const [key, rule] of Object.entries(schema)) {
    const val = obj[key];
    if (rule.required && (val === undefined || val === null || val === "")) {
      errors.push(`${key} is required`);
      continue;
    }
    if (val === undefined || val === null) continue;
    if (rule.type) {
      const t = Array.isArray(val) ? "array" : typeof val;
      if (t !== rule.type) errors.push(`${key} must be ${rule.type}, got ${t}`);
    }
    if (rule.min !== undefined && typeof val === "number" && val < rule.min) {
      errors.push(`${key} must be >= ${rule.min}`);
    }
    if (rule.max !== undefined && typeof val === "number" && val > rule.max) {
      errors.push(`${key} must be <= ${rule.max}`);
    }
    if (rule.minLen !== undefined && typeof val === "string" && val.length < rule.minLen) {
      errors.push(`${key} length must be >= ${rule.minLen}`);
    }
    if (rule.maxLen !== undefined && typeof val === "string" && val.length > rule.maxLen) {
      errors.push(`${key} length must be <= ${rule.maxLen}`);
    }
  }
  return { ok: errors.length === 0, errors };
}

/* ---------------------------------- storage --------------------------------------- */

const storage = {
  get(key, fallback) {
    try {
      const raw = localStorage.getItem(key);
      return raw ? JSON.parse(raw) : fallback;
    } catch {
      return fallback;
    }
  },
  set(key, value) {
    try {
      localStorage.setItem(key, JSON.stringify(value));
    } catch {}
  },
  remove(key) { try { localStorage.removeItem(key); } catch {} }
};

/* ----------------------------------- http ----------------------------------------- */

class Http {
  constructor({ baseURL = "", timeout = 8000, retries = 1, mock = false } = {}) {
    this.baseURL = baseURL;
    this.timeout = timeout;
    this.retries = retries;
    this.mock = mock;
    this.cache = new LRU(100);
  }
  async request(path, { method = "GET", headers = {}, body, cache = false } = {}) {
    const url = `${this.baseURL}${path}`;
    const key = `${method}:${url}:${body ? JSON.stringify(body) : ""}`;
    if (cache && this.cache.has(key)) return this.cache.get(key);

    if (this.mock) {
      const data = await this.mockFetch(url, { method, headers, body });
      if (cache) this.cache.set(key, data);
      return data;
    }

    let lastErr;
    for (let attempt = 0; attempt <= this.retries; attempt++) {
      try {
        const ctrl = new AbortController();
        const id = setTimeout(() => ctrl.abort(), this.timeout);
        const res = await fetch(url, {
          method,
          headers: { "Content-Type": "application/json", ...headers },
          body: body ? JSON.stringify(body) : undefined,
          signal: ctrl.signal
        });
        clearTimeout(id);
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const data = await res.json().catch(() => ({}));
        if (cache) this.cache.set(key, data);
        return data;
      } catch (err) {
        lastErr = err;
        if (attempt === this.retries) throw err;
        await new Promise((r) => setTimeout(r, 300 * (attempt + 1)));
      }
    }
    throw lastErr;
  }
  get(path, opts = {}) { return this.request(path, { ...opts, method: "GET" }); }
  post(path, body, opts = {}) { return this.request(path, { ...opts, method: "POST", body }); }
  patch(path, body, opts = {}) { return this.request(path, { ...opts, method: "PATCH", body }); }
  delete(path, opts = {}) { return this.request(path, { ...opts, method: "DELETE" }); }

  // Mock API (in-memory)
  async mockFetch(url, { method, body }) {
    await new Promise((r) => setTimeout(r, 200 + Math.random() * 400)); // latency
    const u = new URL(url, location.origin);
    const p = u.pathname.replace(/^\/+/, "");
    Http.db = Http.db || {
      posts: [
        { id: "p1", user: "AsSaini", text: "today is 04 sept-2025", likes: 1, likedByMe: true, ts: Date.now() - 864e5 },
        { id: "p2", user: "_saini", text: "kjbn", likes: 1, likedByMe: false, ts: Date.now() - 2 * 864e5 }
      ]
    };
    // CRUD routes
    if (p === "api/posts" && method === "GET") {
      return { ok: true, data: Http.db.posts.slice().sort((a, b) => b.ts - a.ts) };
    }
    if (p === "api/posts" && method === "POST") {
      const post = { id: uid("p"), user: body.user || "me", text: (body.text || "").trim(), likes: 0, likedByMe: false, ts: Date.now() };
      if (!post.text) return { ok: false, error: "Text required" };
      Http.db.posts.unshift(post);
      return { ok: true, data: post };
    }
    if (p.startsWith("api/posts/") && method === "PATCH") {
      const id = p.split("/")[2];
      const post = Http.db.posts.find((x) => x.id === id);
      if (!post) return { ok: false, error: "Not found" };
      if (typeof body.text === "string") post.text = body.text;
      if (typeof body.likedByMe === "boolean") {
        post.likedByMe = body.likedByMe;
        post.likes = clamp(post.likes + (body.likedByMe ? 1 : -1), 0, 1e9);
      }
      return { ok: true, data: post };
    }
    if (p.startsWith("api/posts/") && method === "DELETE") {
      const id = p.split("/")[2];
      const idx = Http.db.posts.findIndex((x) => x.id === id);
      if (idx === -1) return { ok: false, error: "Not found" };
      Http.db.posts.splice(idx, 1);
      return { ok: true, data: id };
    }
    return { ok: false, error: "Unknown route" };
  }
}

const http = new Http({ mock: true }); // flip mock:false to hit a real API

/* ------------------------------------ store --------------------------------------- */

function createStore({ initialState, reducers, effects = {} }) {
  let state = initialState;
  const listeners = new Set();

  function getState() { return state; }

  function setState(next) {
    state = next;
    storage.set("__app_state__", state);
    for (const l of listeners) l(state);
    bus.emit("state", state);
  }

  function subscribe(fn) { listeners.add(fn); return () => listeners.delete(fn); }

  function dispatch(action) {
    if (!action || !action.type) throw new Error("Action must have type");
    const reducer = reducers[action.type];
    if (!reducer) {
      console.warn("Unknown action type:", action.type);
      return;
    }
    const next = reducer(state, action);
    setState(next);
    const fx = effects[action.type];
    if (isFn(fx)) fx({ action, getState, dispatch, http });
  }

  return { getState, subscribe, dispatch };
}

const initialState = storage.get("__app_state__", {
  theme: "dark",
  posts: [],
  loading: false,
  error: null,
  search: "",
  toast: null,
  user: { name: "AsSaini" }
});

const reducers = {
  SET_THEME: (s, a) => ({ ...s, theme: a.value }),
  SET_LOADING: (s, a) => ({ ...s, loading: a.value }),
  SET_ERROR: (s, a) => ({ ...s, error: a.value }),
  SET_POSTS: (s, a) => ({ ...s, posts: a.value }),
  ADD_POST_OPTIMISTIC: (s, a) => ({ ...s, posts: [a.value, ...s.posts] }),
  UPDATE_POST: (s, a) => ({ ...s, posts: s.posts.map((p) => (p.id === a.value.id ? a.value : p)) }),
  DELETE_POST: (s, a) => ({ ...s, posts: s.posts.filter((p) => p.id !== a.value) }),
  SET_SEARCH: (s, a) => ({ ...s, search: a.value }),
  TOAST: (s, a) => ({ ...s, toast: a.value })
};

const effects = {
  LOAD_POSTS: async ({ dispatch }) => {
    dispatch({ type: "SET_LOADING", value: true });
    const res = await http.get("/api/posts", { cache: true }).catch((e) => ({ ok: false, error: e.message }));
    if (res.ok) dispatch({ type: "SET_POSTS", value: res.data });
    else dispatch({ type: "SET_ERROR", value: res.error || "Failed to load posts" });
    dispatch({ type: "SET_LOADING", value: false });
  },
  CREATE_POST: async ({ action, dispatch, getState }) => {
    const temp = { id: uid("temp"), user: getState().user.name, text: action.text, likes: 0, likedByMe: false, ts: Date.now(), _optimistic: true };
    dispatch({ type: "ADD_POST_OPTIMISTIC", value: temp });
    const res = await http.post("/api/posts", { text: action.text, user: getState().user.name }).catch((e) => ({ ok: false, error: e.message }));
    if (res.ok) {
      dispatch({ type: "UPDATE_POST", value: res.data });
      dispatch({ type: "TOAST", value: { type: "success", msg: "Post created" } });
    } else {
      dispatch({ type: "DELETE_POST", value: temp.id });
      dispatch({ type: "TOAST", value: { type: "error", msg: res.error || "Create failed" } });
    }
  },
  TOGGLE_LIKE: async ({ action, dispatch, getState }) => {
    const post = getState().posts.find((p) => p.id === action.id);
    if (!post) return;
    const optimistic = { ...post, likedByMe: !post.likedByMe, likes: clamp(post.likes + (post.likedByMe ? -1 : 1), 0, 1e9) };
    dispatch({ type: "UPDATE_POST", value: optimistic });
    const res = await http.patch(`/api/posts/${post.id}`, { likedByMe: optimistic.likedByMe }).catch((e) => ({ ok: false, error: e.message }));
    if (!res.ok) {
      // revert
      dispatch({ type: "UPDATE_POST", value: post });
      dispatch({ type: "TOAST", value: { type: "error", msg: res.error || "Like failed" } });
    }
  },
  EDIT_POST: async ({ action, dispatch, getState }) => {
    const post = getState().posts.find((p) => p.id === action.id);
    if (!post) return;
    const original = { ...post };
    const edited = { ...post, text: action.text };
    dispatch({ type: "UPDATE_POST", value: edited });
    const res = await http.patch(`/api/posts/${post.id}`, { text: action.text }).catch((e) => ({ ok: false, error: e.message }));
    if (!res.ok) {
      dispatch({ type: "UPDATE_POST", value: original });
      dispatch({ type: "TOAST", value: { type: "error", msg: res.error || "Edit failed" } });
    } else {
      dispatch({ type: "TOAST", value: { type: "success", msg: "Updated" } });
    }
  },
  REMOVE_POST: async ({ action, dispatch }) => {
    const id = action.id;
    const res = await http.delete(`/api/posts/${id}`).catch((e) => ({ ok: false, error: e.message }));
    if (res.ok) dispatch({ type: "DELETE_POST", value: id });
    else dispatch({ type: "TOAST", value: { type: "error", msg: res.error || "Delete failed" } });
  }
};

const store = createStore({ initialState, reducers, effects });

/* ------------------------------------ router -------------------------------------- */

class Router {
  constructor() {
    this.routes = [];
    window.addEventListener("hashchange", () => this.resolve());
    window.addEventListener("load", () => this.resolve());
  }
  add(path, handler) {
    this.routes.push({ path, handler });
    return this;
  }
  navigate(path) {
    location.hash = path.startsWith("#") ? path : `#${path}`;
  }
  match(path, route) {
    if (route.path === path) return { params: {} };
    // dynamic: /post/:id
    const a = route.path.split("/").filter(Boolean);
    const b = path.split("/").filter(Boolean);
    if (a.length !== b.length) return null;
    const params = {};
    for (let i = 0; i < a.length; i++) {
      if (a[i].startsWith(":")) params[a[i].slice(1)] = decodeURIComponent(b[i]);
      else if (a[i] !== b[i]) return null;
    }
    return { params };
  }
  resolve() {
    const hash = location.hash.replace(/^#/, "") || "/";
    for (const r of this.routes) {
      const m = this.match(hash, r);
      if (m) {
        r.handler(m.params);
        bus.emit("route", { path: hash, params: m.params });
        return;
      }
    }
    console.warn("No route matched:", hash);
  }
}

const router = new Router();

/* ---------------------------------- templating ------------------------------------ */

/* Tiny hyperscript */
function h(tag, props = {}, ...children) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) {
    if (k === "style" && isObj(v)) Object.assign(el.style, v);
    else if (k.startsWith("on") && isFn(v)) el.addEventListener(k.slice(2).toLowerCase(), v);
    else if (k === "class" || k === "className") el.className = v;
    else if (k === "dataset" && isObj(v)) for (const [dk, dv] of Object.entries(v)) el.dataset[dk] = dv;
    else if (v !== false && v != null) el.setAttribute(k, String(v));
  }
  for (const ch of children.flat()) {
    if (ch == null || ch === false) continue;
    el.appendChild(ch.nodeType ? ch : document.createTextNode(String(ch)));
  }
  return el;
}

/* Diff & patch (very small): replace node if tag or key differs; update text; shallow props */
function patch(parent, oldNode, newNode) {
  if (!oldNode) {
    parent.appendChild(newNode);
    return newNode;
  }
  if (!newNode) {
    parent.removeChild(oldNode);
    return null;
  }
  if (oldNode.nodeType !== newNode.nodeType ||
      (oldNode.nodeType === 1 && oldNode.tagName !== newNode.tagName)) {
    parent.replaceChild(newNode, oldNode);
    return newNode;
  }
  if (newNode.nodeType === 3) {
    if (oldNode.nodeValue !== newNode.nodeValue) oldNode.nodeValue = newNode.nodeValue;
    return oldNode;
  }
  // props
  const oldAttrs = oldNode.attributes;
  const newAttrs = newNode.attributes;
  // remove old
  for (let i = oldAttrs.length - 1; i >= 0; i--) {
    const name = oldAttrs[i].name;
    if (!newNode.hasAttribute(name)) oldNode.removeAttribute(name);
  }
  // set new
  for (let i = 0; i < newAttrs.length; i++) {
    const { name, value } = newAttrs[i];
    if (oldNode.getAttribute(name) !== value) oldNode.setAttribute(name, value);
  }
  // children (simple)
  const oldChildren = Array.from(oldNode.childNodes);
  const newChildren = Array.from(newNode.childNodes);
  const max = Math.max(oldChildren.length, newChildren.length);
  for (let i = 0; i < max; i++) {
    patch(oldNode, oldChildren[i], newChildren[i]);
  }
  return oldNode;
}

/* Base component */
class Component {
  constructor(root) {
    this.root = root;
    this.current = null;
    this.unsubscribe = store.subscribe(() => this.render());
    window.addEventListener("beforeunload", () => this.destroy());
  }
  destroy() { this.unsubscribe && this.unsubscribe(); }
  mount(node) {
    this.root = node;
    this.render();
  }
  render() {
    const tree = this.view(store.getState());
    if (!this.current) {
      this.current = tree;
      this.root.innerHTML = "";
      this.root.appendChild(tree);
      return;
    }
    this.current = patch(this.root, this.current, tree);
  }
  // override
  view() { return h("div", {}, "Component"); }
}

/* ----------------------------------- UI bits -------------------------------------- */

function iconMoon() {
  return h("svg", { width: 16, height: 16, viewBox: "0 0 24 24", fill: "currentColor", "aria-hidden": "true" },
    h("path", { d: "M21 12.79A9 9 0 1 1 11.21 3a7 7 0 1 0 9.79 9.79z" })
  );
}
function iconSun() {
  return h("svg", { width: 16, height: 16, viewBox: "0 0 24 24", fill: "currentColor" },
    h("path", { d: "M6.76 4.84l-1.8-1.79L3.17 4.84l1.79 1.79 1.8-1.79zM1 13h3v-2H1v2zm10 10h2v-3h-2v3zm8.83-18.99l-1.79-1.79-1.8 1.79 1.8 1.79 1.79-1.79zM20 13h3v-2h-3v2zM6.76 19.16l-1.8 1.79 1.8 1.79 1.79-1.79-1.79-1.79zM17.24 19.16l1.79 1.79 1.79-1.79-1.79-1.79-1.79 1.79zM12 7a5 5 0 1 0 0 10 5 5 0 0 0 0-10z" })
  );
}
function button({ label, onclick, kind = "primary", small = false, title }) {
  const cls = {
    primary: "background: #2563eb; color: white;",
    danger: "background: #dc2626; color: white;",
    subtle: "background: #374151; color: white;"
  }[kind];
  const pad = small ? "4px 8px" : "8px 12px";
  return h("button", { style: `border:none;border-radius:8px;padding:${pad};${cls};cursor:pointer`, title, onClick: onclick }, label);
}

/* Toasts */
class Toast extends Component {
  constructor(root) {
    super(root);
    this.timer = null;
  }
  view(s) {
    const t = s.toast;
    if (!t) return h("div");
    clearTimeout(this.timer);
    this.timer = setTimeout(() => store.dispatch({ type: "TOAST", value: null }), 2000);
    const bg = t.type === "error" ? "#ef4444" : "#10b981";
    return h("div", { style: `position:fixed;right:16px;bottom:16px;background:${bg};color:white;padding:10px 14px;border-radius:8px;box-shadow:0 10px 20px rgba(0,0,0,.2);z-index:9999` }, t.msg);
  }
}

/* Navbar */
class Navbar extends Component {
  view(s) {
    const dark = s.theme === "dark";
    const toggle = () => store.dispatch({ type: "SET_THEME", value: dark ? "light" : "dark" });
    document.documentElement.dataset.theme = s.theme;
    return h("header", {
      style:
        "display:flex;justify-content:space-between;align-items:center;padding:12px 16px;border-bottom:1px solid #3f3f46;position:sticky;top:0;background:var(--bg);backdrop-filter:saturate(180%) blur(6px);z-index:50"
    },
      h("div", { style: "display:flex;align-items:center;gap:10px;color:var(--fg)" },
        h("strong", { style: "font-size:18px" }, "Linkora"),
        h("span", { style: "opacity:.7" }, "• a tiny JS SPA")
      ),
      h("div", { style: "display:flex;gap:8px" },
        button({ label: dark ? "Dark" : "Light", onclick: toggle, kind: "subtle", small: false, title: "Toggle theme" }),
        button({ label: "Logout", onclick: () => alert("Logged out (demo)"), kind: "danger" })
      )
    );
  }
}

/* Search bar */
class SearchBar extends Component {
  constructor(root) {
    super(root);
    this.do = debounce((v) => store.dispatch({ type: "SET_SEARCH", value: v }), 200);
  }
  view(s) {
    return h("div", { style: "display:flex;gap:8px;align-items:center;margin:16px 0" },
      h("input", {
        placeholder: "Search posts...",
        value: s.search || "",
        onInput: (e) => this.do(e.target.value),
        style: "flex:1;padding:10px 12px;border-radius:8px;border:1px solid #4b5563;background:var(--panel);color:var(--fg)"
      }),
      button({ label: "New", onclick: () => bus.emit("compose"), kind: "primary" })
    );
  }
}

/* Composer */
class Composer extends Component {
  constructor(root) {
    super(root);
    this.text = "";
    bus.on("compose", () => {
      this.text = "";
      this.render();
      this.root.querySelector("textarea")?.focus();
    });
  }
  submit() {
    const schema = { text: { required: true, type: "string", minLen: 1, maxLen: 240 } };
    const { ok, errors } = validate({ text: this.text.trim() }, schema);
    if (!ok) return store.dispatch({ type: "TOAST", value: { type: "error", msg: errors[0] } });
    store.dispatch({ type: "CREATE_POST", text: this.text.trim() });
    this.text = "";
    this.render();
  }
  view() {
    return h("section", { style: "border:1px solid #3f3f46;border-radius:12px;padding:12px;background:var(--panel);color:var(--fg)" },
      h("div", { style: "margin-bottom:8px;font-weight:600" }, "Create a post"),
      h("textarea", {
        rows: 3,
        value: this.text,
        onInput: (e) => (this.text = e.target.value),
        placeholder: "Write your post here...",
        style: "width:100%;resize:vertical;padding:8px 10px;border-radius:8px;border:1px solid #4b5563;background:transparent;color:var(--fg)"
      }),
      h("div", { style: "display:flex;justify-content:flex-end;margin-top:8px;gap:8px" },
        button({ label: "Submit Post", onclick: () => this.submit(), kind: "primary" })
      )
    );
  }
}

/* Post item */
class PostItem extends Component {
  constructor(root, post) {
    super(root);
    this.postId = post.id;
    this.editing = false;
    this.text = post.text;
  }
  toggleLike() { store.dispatch({ type: "TOGGLE_LIKE", id: this.postId }); }
  toggleEdit() { this.editing = !this.editing; this.render(); }
  saveEdit() {
    const t = this.text.trim();
    if (!t) return store.dispatch({ type: "TOAST", value: { type: "error", msg: "Text required" } });
    store.dispatch({ type: "EDIT_POST", id: this.postId, text: t });
    this.editing = false;
    this.render();
  }
  remove() { if (confirm("Delete this post?")) store.dispatch({ type: "REMOVE_POST", id: this.postId }); }
  view(s) {
    const p = s.posts.find((x) => x.id === this.postId);
    if (!p) return h("div"); // deleted
    return h("article", { style: "border:1px solid #3f3f46;border-radius:12px;padding:12px;background:var(--panel);color:var(--fg);margin-bottom:12px" },
      h("div", { style: "display:flex;justify-content:space-between;align-items:center" },
        h("div", {},
          h("div", { style: "font-weight:700;color:#60a5fa" }, `@${p.user}`),
          h("div", { style: "font-size:12px;opacity:.7" }, new Date(p.ts).toLocaleString())
        ),
        h("div", { style: "display:flex;gap:8px" },
          button({ label: p.likedByMe ? "unlike" : "like", onclick: () => this.toggleLike(), kind: "subtle", small: true }),
          button({ label: "edit", onclick: () => this.toggleEdit(), kind: "subtle", small: true }),
          button({ label: "delete", onclick: () => this.remove(), kind: "danger", small: true })
        )
      ),
      this.editing
        ? h("div", { style: "margin-top:8px" },
            h("textarea", {
              rows: 3, value: this.text,
              onInput: (e) => (this.text = e.target.value),
              style: "width:100%;padding:8px;border-radius:8px;border:1px solid #4b5563;background:transparent;color:var(--fg)"
            }),
            h("div", { style: "display:flex;gap:8px;justify-content:flex-end;margin-top:8px" },
              button({ label: "Cancel", onclick: () => this.toggleEdit(), kind: "subtle" }),
              button({ label: "Save", onclick: () => this.saveEdit(), kind: "primary" })
            )
          )
        : h("p", { style: "margin:10px 0 6px;white-space:pre-wrap" }, p.text),
      h("div", { style: "font-size:12px;opacity:.8" }, `${p.likes} likes`)
    );
  }
}

/* Post list */
class PostList extends Component {
  constructor(root) {
    super(root);
    store.dispatch({ type: "LOAD_POSTS" });
  }
  view(s) {
    const q = (s.search || "").toLowerCase();
    const list = s.posts.filter((p) =>
      !q || p.text.toLowerCase().includes(q) || p.user.toLowerCase().includes(q)
    );
    const container = h("div");
    if (s.loading && !s.posts.length) {
      container.appendChild(h("div", { style: "opacity:.7" }, "Loading posts..."));
    }
    if (!s.loading && list.length === 0) {
      container.appendChild(h("div", { style: "opacity:.7" }, "No posts found"));
    }
    for (const p of list) {
      const anchor = h("div");
      new PostItem(anchor, p).mount(anchor);
      container.appendChild(anchor.firstChild);
    }
    return container;
  }
}

/* Home page */
class HomePage extends Component {
  view() {
    return h("main", { style: "max-width:820px;margin:0 auto;padding:16px" },
      h("h2", { style: "color:#22c55e;margin:12px 0" }, "Welcome, AsSaini 👋"),
      h("p", { style: "opacity:.85;margin-bottom:12px" }, "You can create a post"),
      h("div", {}, h("div", { id: "composer" })),
      h("h3", { style: "margin:16px 0 8px;font-size:18px" }, "Your Posts"),
      h("div", { id: "search" }),
      h("div", { id: "list" })
    );
  }
  render() {
    super.render();
    // mount children after root tree is in DOM
    new Composer(this.root.querySelector("#composer")).render();
    new SearchBar(this.root.querySelector("#search")).render();
    new PostList(this.root.querySelector("#list")).render();
  }
}

/* About page */
class AboutPage extends Component {
  view() {
    return h("main", { style: "max-width:820px;margin:0 auto;padding:16px;color:var(--fg)" },
      h("h2", {}, "About"),
      h("p", { style: "opacity:.85" },
        "This is a single-file vanilla JavaScript SPA showcasing a tiny state store, router, and component system. ",
        "It uses a mocked API (toggle in Http constructor) and persists state to localStorage."
      ),
      h("ul", { style: "margin-top:8px;line-height:1.7" },
        h("li", {}, "Hash routing: Home (#/), About (#/about)"),
        h("li", {}, "Global store with actions/effects (async)"),
        h("li", {}, "Optimistic updates for like/edit/create"),
        h("li", {}, "Search + debounce, toast notifications"),
        h("li", {}, "Dark/Light themes using CSS variables")
      )
    );
  }
}

/* 404 page */
class NotFoundPage extends Component {
  view() {
    return h("main", { style: "max-width:820px;margin:0 auto;padding:16px" },
      h("h2", {}, "404"),
      h("p", {}, "The page you requested was not found."),
      button({ label: "Go Home", onclick: () => router.navigate("/"), kind: "primary" })
    );
  }
}

/* Root app */
class App extends Component {
  constructor(root) {
    super(root);
    this.page = "home";
    router
      .add("/", () => { this.page = "home"; this.render(); })
      .add("/about", () => { this.page = "about"; this.render(); })
      .add("/404", () => { this.page = "404"; this.render(); });
  }
  view() {
    const main = h("div", { id: "page" });
    let pageNode = h("div");
    if (this.page === "home") pageNode = new HomePage(main).view();
    else if (this.page === "about") pageNode = new AboutPage(main).view();
    else pageNode = new NotFoundPage(main).view();

    return h("div", {},
      // global styles & theme vars
      h("style", {}, `
        :root { --bg:#0b0b0f; --panel:#111119; --fg:#f1f5f9; }
        :root[data-theme="light"] { --bg:#f8fafc; --panel:#ffffff; --fg:#0b1324; }
        html, body { margin:0; padding:0; background:var(--bg); color:var(--fg); font-family: ui-sans-serif, system-ui, -apple-system, Segoe UI, Roboto, Helvetica, Arial, Apple Color Emoji, Segoe UI Emoji; }
        a { color:#60a5fa; text-decoration:none; }
        a:hover { text-decoration:underline; }
      `),
      h("div", { id: "navbar" }),
      pageNode,
      h("div", { id: "toast" }),
      h("footer", { style: "max-width:820px;margin:32px auto 24px;padding:0 16px;display:flex;justify-content:space-between;opacity:.7" },
        h("div", {}, "© ", new Date().getFullYear(), " Linkora Demo"),
        h("nav", { style: "display:flex;gap:12px" },
          h("a", { href: "#/" }, "Home"),
          h("a", { href: "#/about" }, "About")
        )
      )
    );
  }
  render() {
    super.render();
    new Navbar(this.root.querySelector("#navbar")).render();
    new Toast(this.root.querySelector("#toast")).render();
  }
}

/* ---------------------------------- bootstrap ------------------------------------- */

function mountApp() {
  const root = document.getElementById("app");
  if (!root) {
    const host = document.createElement("div");
    host.id = "app";
    document.body.appendChild(host);
  }
  new App(document.getElementById("app")).render();
}
document.addEventListener("DOMContentLoaded", mountApp);

/* ---------------------------------- usage notes -----------------------------------

To try this out quickly:

1) Create an `index.html` next to this file:

<!doctype html>
<html>
  <head><meta charset="utf-8"><title>Linkora Demo</title></head>
  <body>
    <div id="app"></div>
    <script src="./app.js"></script>
  </body>
</html>

2) Open `index.html` in your browser (or use a local server).

3) You can flip the Http client to real API by setting `new Http({ mock:false, baseURL:"..." })` and wiring endpoints.
------------------------------------------------------------------------------------ */
