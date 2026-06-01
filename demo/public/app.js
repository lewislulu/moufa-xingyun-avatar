// 魔珐星云 Agent demo —— 前端
// avatarMode='real' 用真 SDK；='stub' 用占位实现（同样的 speak/listen/think/idle 接口）。

const CFG = window.XY_CONFIG ?? {};
const badge = document.getElementById('badge');
const logEl = document.getElementById('log');

function setBadge(state) {
  badge.textContent = `state: ${state}`;
  badge.dataset.state = state;
}
function log(role, text) {
  const div = document.createElement('div');
  div.className = `log-line ${role}`;
  div.textContent = `${role === 'user' ? '🙋 用户' : '🤖 数字人'}：${text}`;
  logEl.prepend(div);
}

// ---------- stub 数字人：无凭证时也能演 listen/think/speak/idle 全流程 ----------
class StubAvatar {
  constructor(reason) {
    this.box = document.getElementById('stub');
    this.box.hidden = false;
    this.orb = this.box.querySelector('.stub-orb');
    this.stateEl = document.getElementById('stubState');
    this.cap = document.getElementById('stubCaption');
    const tag = this.box.querySelector('.stub-tag');
    if (reason) { tag.textContent = reason; tag.style.color = '#ff8a8a'; tag.style.opacity = '1'; }
    this._buf = '';
    this._setState('interactive_idle');
  }
  _setState(s) {
    this.orb.dataset.state = s;
    this.stateEl.textContent = s;
    setBadge(s);
  }
  listen() { this._setState('listen'); this.cap.textContent = '在听…'; }
  think()  { this._setState('think');  this.cap.textContent = '思考中…'; }
  idle()   { this._setState('interactive_idle'); this.cap.textContent = '待机互动中…'; }
  // 接口与真 SDK 对齐：speak(text, isStart, isEnd)
  speak(text, isStart = true, isEnd = true) {
    if (isStart) { this._buf = ''; this._setState('speak'); }
    this._buf += stripSSML(text);
    this.cap.textContent = this._buf || '…';
    if (isEnd) {
      if (this._buf) log('avatar', this._buf);
      setTimeout(() => this.idle(), 400);
    }
  }
}

// SSML/KA 指令在占位层里只展示文本部分
function stripSSML(s) {
  return String(s).replace(/<[^>]+>/g, '').trim();
}

// 数字人外观（形象/音色/风格）在魔珐星云【后台】按 appId 配好，SDK 默认不传 config，
// 由生产网关按 appId 自动拉取。test 网关 demo 那套 look_name/figure_name 是【别的账号
// 专属资源 ID】，传过来会被生产网关判为「不支持的配置」。
// 仅当服务端显式注入 XY_CONFIG.avatarConfig（本账号实际资源）时才下发 config 覆盖。
const AVATAR_CONFIG = CFG.avatarConfig ?? null;

// ---------- 形象列表 ----------
// 服务端可注入 XY_CONFIG.avatars=[{id,name,emoji,accent,config,greeting}]（本账号真资源）。
// 没注入时用下面这套演示形象：stub 模式纯靠视觉（颜色/表情/名字）区分，录视频够用；
// 真机模式若各形象带了自己的 config，切换会销毁重连换人；都没 config 时即同一形象重新问候。
const PERSONAS = (Array.isArray(CFG.avatars) && CFG.avatars.length) ? CFG.avatars : [
  { id: 'gov',  name: '政务讲解员', emoji: '🏛️', accent: '#5a96ff', config: null,
    greeting: '您好，我是政务大厅的数字人讲解员，办事流程、所需材料都可以问我。' },
  { id: 'expo', name: '展厅导览',   emoji: '🖼️', accent: '#7ef0c0', config: null,
    greeting: '欢迎来到展厅，我是你的数字人导览员，想先看哪个展区？' },
  { id: 'cs',   name: '客服助手',   emoji: '🎧', accent: '#ffd479', config: null,
    greeting: '你好，我是 7×24 在线的数字人客服，有什么可以帮你？' },
];
let personaIdx = 0;
let switching = false;

function applyPersonaVisual(p) {
  document.documentElement.style.setProperty('--accent', p.accent || '#6aa6ff');
  const emoji = document.getElementById('orbEmoji');
  const nameEl = document.getElementById('personaName');
  if (emoji) emoji.textContent = p.emoji || '🤖';
  if (nameEl) nameEl.textContent = p.name || '';
}

function renderPersonaBar() {
  const bar = document.getElementById('personaBar');
  if (!bar) return;
  bar.innerHTML = '';
  PERSONAS.forEach((p, i) => {
    const el = document.createElement('button');
    el.className = 'persona' + (i === personaIdx ? ' active' : '');
    el.innerHTML = `<span class="p-emoji">${p.emoji || '🤖'}</span><span>${p.name || '形象' + (i + 1)}</span>`;
    el.addEventListener('click', () => selectPersona(i));
    bar.appendChild(el);
  });
}

async function selectPersona(i) {
  if (switching || i === personaIdx || !PERSONAS[i]) return;
  switching = true;
  const prev = PERSONAS[personaIdx];
  personaIdx = i;
  const p = PERSONAS[i];
  applyPersonaVisual(p);
  document.querySelectorAll('.persona').forEach((el, idx) => el.classList.toggle('active', idx === i));

  // 真机：目标形象 config 与当前不同就销毁重连换人（含切回默认形象 config:null）
  if (CFG.avatarMode === 'real' && avatar && p.config !== prev?.config) {
    try {
      setBadge('switching');
      if (typeof avatar.destroy === 'function') await avatar.destroy();
      avatar = await createRealAvatar(p.config);
    } catch (e) {
      console.error(e);
      avatar = new StubAvatar('切换形象失败 → ' + (e?.message || e));
      applyPersonaVisual(p);
    }
  }
  greet(p);
  switching = false;
}

function greet(p) {
  const text = p.greeting || `你好，我是${p.name || '数字人助手'}。`;
  const welcome =
    `<speak><ue4event><type>ka</type><data><action_semantic>Hello</action_semantic></data></ue4event>` +
    `${text}</speak>`;
  avatar.speak(welcome, true, true);
}

// ---------- 真 SDK 包装 ----------
async function createRealAvatar(personaConfig) {
  await loadScript(CFG.sdkUrl);
  const cap = document.getElementById('stubCaption');
  const cfg = personaConfig ?? AVATAR_CONFIG;
  // eslint-disable-next-line no-undef
  const opts = {
    containerId: '#sdk',
    appId: CFG.appId,
    appSecret: CFG.appSecret,
    gatewayServer: CFG.gatewayServer,
    hardwareAcceleration: 'prefer-hardware',
    enableLogger: false,
    onStateChange(state) { setBadge(typeof state === 'string' ? state : (state?.state ?? 'state')); },
    onProxyWidgetEvent(ev) {
      console.log('[widget]', ev);
      if (ev?.type === 'subtitle_on' && cap) cap.textContent = ev.text ?? '';
    },
    onWidgetEvent(data) { console.log('[widget]', data); },
    onMessage(m) { console.error('[sdk]', m); showErr('SDK: ' + (m?.message ?? JSON.stringify(m))); },
  };
  if (cfg) opts.config = cfg; // 仅在显式注入时下发
  // eslint-disable-next-line no-undef
  const avatar = new XmovAvatar(opts);
  // 关键：构造后必须 init()，否则只建实例、不下载/连接/渲染（官方 demo 用法）
  await avatar.init({
    onDownloadProgress: (p) => { if (cap) cap.textContent = `数字人加载中… ${p}%`; },
    onClose: () => { setBadge('offline'); showErr('SDK 连接已关闭'); },
  });
  // idle 在真 SDK 上叫 interactiveidle；补个 idle 别名对齐 stub 接口
  if (typeof avatar.idle !== 'function' && typeof avatar.interactiveidle === 'function') {
    avatar.idle = () => avatar.interactiveidle();
  }
  for (const m of ['listen', 'think', 'idle']) {
    if (typeof avatar[m] !== 'function') avatar[m] = () => {};
  }
  return avatar;
}

function loadScript(src) {
  return new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = src;
    s.onload = resolve;
    s.onerror = () => reject(new Error('SDK 加载失败：' + src));
    document.head.appendChild(s);
  });
}

// ---------- 初始化 ----------
let avatar;
// 捕获 SDK 异步报错（鉴权/连接失败常常不在构造器同步抛出），显示到页面
window.addEventListener('unhandledrejection', (ev) => showErr('未捕获 Promise: ' + (ev.reason?.message || ev.reason)));
window.addEventListener('error', (ev) => { if (ev.message) showErr('JS 错误: ' + ev.message); });
function showErr(msg) {
  console.error(msg);
  const cap = document.getElementById('stubCaption');
  if (cap) { cap.textContent = msg; cap.style.color = '#ff8a8a'; }
}

(async () => {
  renderPersonaBar();
  applyPersonaVisual(PERSONAS[personaIdx]);

  if (CFG.avatarMode === 'real') {
    try {
      avatar = await createRealAvatar(PERSONAS[personaIdx].config);
    } catch (e) {
      console.error(e);
      avatar = new StubAvatar('真 SDK 初始化失败 → ' + (e?.message || e));
      applyPersonaVisual(PERSONAS[personaIdx]);
    }
  } else {
    avatar = new StubAvatar('stub 占位 · 未配 appId/appSecret');
    applyPersonaVisual(PERSONAS[personaIdx]);
  }

  // 开场欢迎（带 KA「Hello」动作）。stub 模式会自动剥掉标签只显示文本。
  greet(PERSONAS[personaIdx]);
})();

// ---------- 交互：非流式 ----------
async function askAgent(question) {
  log('user', question);
  avatar.listen();
  const res = await fetch('/api/agent', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ question }),
  });
  avatar.think();
  const data = await res.json();
  avatar.speak(data.answer, true, true);
}

// ---------- 交互：流式（Agent 边生成，数字人边说）----------
async function askAgentStream(question) {
  log('user', question);
  avatar.think();
  const res = await fetch('/api/agent-stream', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ question }),
  });

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let isFirst = true;
  let pending = '';
  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    // stream:true 防止多字节 UTF-8 跨 chunk 被截断（脚本原版漏了这个，会乱码）
    pending += decoder.decode(value, { stream: true });
    // 首块攒一小段再开口，节奏更像真人（脚本里的开发细节）
    if (isFirst && pending.length < 8) continue;
    avatar.speak(pending, isFirst, false);
    isFirst = false;
    pending = '';
  }
  if (pending) avatar.speak(pending, isFirst, false);
  avatar.speak('', false, true); // 收尾
}

// ---------- 事件绑定 ----------
const qEl = document.getElementById('question');
const streamEl = document.getElementById('streamMode');
function run() {
  const q = qEl.value.trim();
  if (!q) return;
  qEl.value = '';
  (streamEl.checked ? askAgentStream : askAgent)(q).catch((e) => {
    console.error(e);
    log('avatar', '（出错了：' + e.message + '）');
  });
}
document.getElementById('send').addEventListener('click', run);
qEl.addEventListener('keydown', (e) => { if (e.key === 'Enter') run(); });
document.querySelectorAll('.preset').forEach((b) =>
  b.addEventListener('click', () => { qEl.value = b.textContent; run(); })
);
