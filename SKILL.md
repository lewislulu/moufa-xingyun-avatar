---
name: moufa-xingyun-avatar
description: 给任意 Agent 接上一个魔珐星云(Xmov)实时 3D 数字人前端——网页里 new 一个数字人,把 Agent 的文字输出喂给 speak(),它就实时说话、配口型、做动作。当用户想"给 Agent / 聊天机器人 / LLM 加一个会说话的虚拟形象、数字人、虚拟主播、3D avatar 前台",或要接入魔珐星云 / 星云 / Xmov / XmovAvatar SDK 时使用本技能。
---

# 魔珐星云数字人前端接入(开发指南)

把一个**只会回文字的 Agent**,升级成一个**会说话、有口型表情动作的 3D 数字人前台**。
核心闭环:`用户提问 → Agent 生成文字 → 数字人 speak() 实时表达`。你只负责给文字,SDK 负责语音/口型/表情/动作。

## 何时用本技能
- 用户要给 Agent / LLM / 客服 / 导览 / 讲解场景加一个**可实时交互的虚拟形象**。
- 用户提到:魔珐星云 / 星云 / Xmov / XmovAvatar / 具身驱动 / 数字人 SDK。
- 用户已有一个返回文本的 Agent 后端,想把输出"说"出来并配上形象。

---

## STEP 0 —— 先问凭证(没有就跑不起来,务必第一步问清)

在写任何代码前,**先向用户索取以下两项**,缺一不可:

1. **`appId`**(应用 ID)
2. **`appSecret`**(应用密钥)

获取方式(可一并告诉用户):登录**魔珐星云官网 → 应用中心 → 创建「具身驱动应用」**,创建后即可看到该应用的 `appId` 与 `appSecret`。数字人的**形象 / 音色 / 表演风格在后台按 appId 配好**,所以 SDK 默认**不需要**你在代码里再传形象配置。

拿到后**不要硬编码进前端文件或公开仓库**,放进服务端环境变量(见 STEP 1)。

> ⚠️ 安全提醒,主动告知用户:该 SDK 的设计是 `appSecret` 在**浏览器侧**初始化时传入(见下),因此 secret 会出现在客户端。务必:
> - 只用服务端注入(`/config.js`),不写进 git;
> - 一旦通过公网/隧道/录屏暴露过,**到后台轮换 appSecret**。

---

## 关键事实 / 踩坑(务必遵守,都是实测血泪)

1. **构造后必须 `await avatar.init()`** —— 漏了它只建实例、**不下载、不连接、不渲染**,你会对着空屏发懵。**这是最常见的坑。**
2. **默认不要下发 `config`** —— 形象配置在后台按 appId 自动拉取。若把别的账号的 `look_name`/`figure_name` 等塞进 `config`,生产网关会直接拒:`Error 1: ttsa request error: 不支持的配置`。**只有当你确知是本账号的真实资源时**才传 config(见「多形象切换」)。
3. **`appSecret` 走客户端**(浏览器侧 new 时就要传)。见 STEP 0 的安全处理。
4. **`speak(text, isStart, isEnd)`** 三参数:内容、是否本轮开始、是否本轮结束。
   - 一次说完:`speak(t, true, true)`
   - 流式:首块 `speak(t, true, false)`、中间 `speak(t, false, false)`、收尾 `speak('', false, true)`
5. **状态机**:`idle / listen / think / speak / interactive_idle / offlineMode`。
   用户说话→`listen()`,处理中→`think()`,回答→`speak()`,答完回 `interactive_idle`。
   真 SDK 上 idle 叫 `interactiveidle()`,**补个 `idle` 别名**对齐接口。
6. **流式解码**用 `decoder.decode(value, { stream: true })`,否则多字节 UTF-8 跨 chunk 会乱码;**首块先攒一小段再开口**,节奏更像真人。
7. **SSML / KA 动作**:
   `<speak><ue4event><type>ka</type><data><action_semantic>Hello</action_semantic></data></ue4event>正文</speak>`
   让回答带手势/情绪。`action_semantic` 用后台支持的动作名(如 `Hello`)。
8. **缓存**:开发期对静态资源用 `Cache-Control: no-store` + 文件名加 `?v=N`,否则改了加载不到(App 内置浏览器尤其顽固)。

## 固定端点(默认值)
- SDK:`https://media.xingyun3d.com/xingyun3d/general/litesdk/xmovAvatar@latest.js`
- 生产网关:`https://nebula-agent.xingyun3d.com/user/v1/ttsa/session`

---

## 实施步骤

### STEP 1 —— 服务端注入凭证(别把 secret 写进前端文件)
```js
// server.js (Express, Node 20.6+ 内置 process.loadEnvFile)
// .env 里放 XINGYUN_APP_ID / XINGYUN_APP_SECRET(.env 必须 gitignore)
import express from 'express';
const app = express();

app.get('/config.js', (_req, res) => {
  res.type('application/javascript').send(`window.XY_CONFIG=${JSON.stringify({
    appId: process.env.XINGYUN_APP_ID,
    appSecret: process.env.XINGYUN_APP_SECRET,
    gatewayServer: 'https://nebula-agent.xingyun3d.com/user/v1/ttsa/session',
    sdkUrl: 'https://media.xingyun3d.com/xingyun3d/general/litesdk/xmovAvatar@latest.js',
    avatarMode: (process.env.XINGYUN_APP_ID && process.env.XINGYUN_APP_SECRET) ? 'real' : 'stub',
  })};`);
});
```
页面里:`<script src="/config.js"></script>` 必须**先于**业务脚本加载。

### STEP 2 —— 前端:创建并初始化数字人(注意 init!)
```js
const CFG = window.XY_CONFIG;
function loadScript(src){return new Promise((ok,no)=>{const s=document.createElement('script');s.src=src;s.onload=ok;s.onerror=()=>no(new Error('SDK load fail'));document.head.appendChild(s);});}

async function createAvatar(personaConfig = null){
  await loadScript(CFG.sdkUrl);
  const av = new XmovAvatar({
    containerId:'#avatar', appId:CFG.appId, appSecret:CFG.appSecret,
    gatewayServer:CFG.gatewayServer, hardwareAcceleration:'prefer-hardware', enableLogger:false,
    ...(personaConfig ? { config: personaConfig } : {}),   // ⚠️ 默认不传 config
    onStateChange(s){ /* idle/listen/think/speak/... */ },
    onProxyWidgetEvent(ev){ if(ev?.type==='subtitle_on') showCaption(ev.text); },
    onMessage(m){ console.error('[sdk]', m); },   // 鉴权/网关错误在这里冒出来
  });
  await av.init({ onDownloadProgress:p=>showLoading(p), onClose:()=>{/* 连接关闭 */} });
  if(typeof av.idle!=='function' && typeof av.interactiveidle==='function') av.idle=()=>av.interactiveidle();
  for(const m of ['listen','think','idle']) if(typeof av[m]!=='function') av[m]=()=>{};
  return av;
}
```

### STEP 3 —— 接 Agent:文字 → 说出来
```js
// 非流式
async function ask(q){
  avatar.listen();
  const r = await fetch('/api/agent',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({question:q})});
  avatar.think();
  const {answer} = await r.json();
  avatar.speak(`<speak>${answer}</speak>`, true, true);
}

// 流式(更像真人:边生成边说)
async function askStream(q){
  avatar.think();
  const r = await fetch('/api/agent-stream',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({question:q})});
  const reader=r.body.getReader(), dec=new TextDecoder();
  let first=true, pending='';
  for(;;){
    const {value,done}=await reader.read(); if(done) break;
    pending += dec.decode(value,{stream:true});   // stream:true 防跨 chunk 乱码
    if(first && pending.length<8) continue;        // 首块攒一小段再开口
    avatar.speak(pending, first, false); first=false; pending='';
  }
  if(pending) avatar.speak(pending, first, false);
  avatar.speak('', false, true);                   // 收尾
}
```

### STEP 4 —— 带动作/情绪(可选)
```js
const ssml = (t,action) =>
  `<speak>${action?`<ue4event><type>ka</type><data><action_semantic>${action}</action_semantic></data></ue4event>`:''}${t}</speak>`;
avatar.speak(ssml('欢迎光临,我是数字人讲解员~','Hello'), true, true);
```

### STEP 5(可选)—— 多形象切换
**仅当你确知这些是本账号后台的真实资源**时才传各形象的完整 `config`(否则网关回「不支持的配置」)。
切换 = **销毁重连换人**:`await avatar.destroy()` → 用新形象的 config 重新 `createAvatar(config)`。
切回账号默认形象用 `config: null`(由网关按 appId 拉取)。一个形象的完整 config 字段是耦合的:
`look_name` / `figure_name` / `tts_vcn_id` / `sta_face_id` / `mp_service_id` / `render_preset` /
`init_events` / `emotion_version` / `lite_drive_style` / `resolution` 等,需从魔珐后台整套复制。

---

## 验收
- 页面打开 → 看到 loading 进度 → 3D 数字人渲染出来(**不是空屏 = init 成功**)。
- 输入一句话 → 数字人开口、口型对得上 → 说完回到 `interactive_idle`。
- 控制台 `onMessage` 无 `不支持的配置` / 鉴权错误。

## 完整可跑示例
仓库内 `demo/`:Express + 前端,含 mock Agent(无 LLM key 也能排练)、流式、状态机、多形象切换骨架。
无凭证时自动降级为 `stub` 占位数字人(同样的 `speak/listen/think/idle` 接口),录 UI/流程演示够用。
