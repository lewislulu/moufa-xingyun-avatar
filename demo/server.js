import express from 'express';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { existsSync } from 'node:fs';

const __dirname = dirname(fileURLToPath(import.meta.url));

// 凭证放本目录 .env（gitignored）。Node 20.6+ 内置 loadEnvFile，无需 dotenv。
// .env 示例见 .env.example —— 填入魔珐星云后台拿到的 appId / appSecret。
const ENV_FILE = join(__dirname, '.env');
if (existsSync(ENV_FILE)) process.loadEnvFile(ENV_FILE);

const {
  XINGYUN_APP_ID = '',
  XINGYUN_APP_SECRET = '',
  XINGYUN_GATEWAY = 'https://nebula-agent.xingyun3d.com/user/v1/ttsa/session',
  XINGYUN_SDK_URL = 'https://media.xingyun3d.com/xingyun3d/general/litesdk/xmovAvatar@latest.js',
  ANTHROPIC_API_KEY = '',
  ANTHROPIC_MODEL = 'claude-sonnet-4-6',
  FORCE_MOCK = 'false',
  PORT = '5173',
} = process.env;

const useMock = FORCE_MOCK === 'true' || !ANTHROPIC_API_KEY;
const avatarMode = XINGYUN_APP_ID && XINGYUN_APP_SECRET ? 'real' : 'stub';

// 形象列表（多形象切换演示）。第一个 config:null = 账号默认形象（由网关按 appId 自动拉取）。
// 下面 jiangyan / Suyuan 两套完整 config 取自魔珐官方 demo，仅作「完整 config 长什么样」的示例；
// 若你的账号没有这些资源，生产网关会回「不支持的配置」——届时从你自己的后台复制各形象完整 config 替换。
const AVATARS = [
  {
    id: 'default', name: '账号默认形象', emoji: '🌸', accent: '#ec4899', config: null,
    greeting: '嗨~ 我是这个账号的默认数字人形象，先由我来跟大家打个招呼！',
  },
  {
    id: 'jiangyan', name: '示例形象 A', emoji: '🎀', accent: '#8b5cf6',
    greeting: '你好，我是示例形象 A，现在切换到我啦~',
    config: {
      auto_ka: true, cleaning_text: true, emotion_version: 'v1_version',
      figure_name: 'SCF25_001', framedata_proto_version: 1,
      init_events: [
        { axis_id: 100, height: 1.5763546798029555, image: 'https://media.xingyun3d.com/avatar_sdk_material/F_MX01_show__1080x1920_fullbody__jiangyan_14019_new.png', type: 'SetCharacterCanvasAnchor', width: 1.5743440233236152, x_location: -0.2857142857142857, y_location: -0.016420361247947456 },
        { data: { axis_id: 1, height: 1, image: 'https://media.xingyun3d.com/xingyun3d/general/litehuman/background_2D/jushen_v1_gradientstarsky_01.png', width: 1, x_location: 0, y_location: 0 }, type: 'widget_pic' },
      ],
      is_large_model: true, is_vertical: true, language: 'chinese',
      lite_drive_style: 'general', llm_name: 'Doubao', look_name: 'jiangyan_14019_new',
      mp_service_id: 'F_MX01_show', optional_emotion: 'smile,confused', pitch: 1, raw_audio: true,
      render_preset: '1080x1920_fullbody', resolution: { height: 1920, width: 1080 },
      sta_face_id: 'F_CN06_liuyicen', tts_emotion: 'happy,neutral,surprised,sad,angry',
      tts_speed: 1, tts_split_length: 16, tts_split_row: 1, tts_vcn_id: 'XMOV_HN_TTS__50', volume: 1,
    },
  },
  {
    id: 'suyuan', name: '示例形象 B', emoji: '🧑‍💼', accent: '#06b6d4',
    greeting: '你好，我是示例形象 B，现在换我上场~',
    config: {
      auto_ka: true, cleaning_text: true, emotion_version: 'v2_version',
      figure_name: 'SCM20_001', framedata_proto_version: 1,
      init_events: [
        { data: { axis_id: 1, height: 1, image: 'https://media.xingyun3d.com/xingyun3d/general/litehuman/background_2D/jushen_v1_dark_luxury_lounge_01.jpg', width: 1, x_location: 0, y_location: 0 }, type: 'widget_pic' },
        { axis_id: 100, height: 1.7520525451559934, image: 'https://media.xingyun3d.com/avatar_sdk_material/M_MX01_show__1080x1920_fullbody__Suyuan_13389_new.png', type: 'SetCharacterCanvasAnchor', width: 1.7520525451559934, x_location: -0.37317784256559766, y_location: -0.07717569786535304 },
      ],
      is_large_model: false, is_vertical: true, language: 'chinese',
      lite_drive_style: 'lively', llm_name: 'Doubao', look_name: 'Suyuan_13389_new',
      mp_service_id: 'M_MX01_show', optional_emotion: 'surprise,sad,smile,angry', pitch: 1, raw_audio: true,
      render_preset: '1080x1920_fullbody', resolution: { height: 1920, width: 1080 },
      sta_face_id: 'M_MX01_naigou', tts_emotion: 'happy,neutral,surprised,sad',
      tts_speed: 1, tts_split_length: 16, tts_split_row: 1, tts_vcn_id: 'XMOV_HN_TTS__47', volume: 1,
    },
  },
];

const app = express();
app.use(express.json());
// 开发期彻底禁缓存：内置浏览器对 JS 缓存极顽固，否则改了也加载不到新代码
app.use((_req, res, next) => { res.setHeader('Cache-Control', 'no-store, must-revalidate'); next(); });
app.use(express.static(join(__dirname, 'public'), { etag: false, lastModified: false }));

// 把前端需要的配置注入页面（appSecret 走客户端是该 SDK 的既定用法，见 README 安全说明）
app.get('/config.js', (_req, res) => {
  res.type('application/javascript').send(
    `window.XY_CONFIG = ${JSON.stringify({
      appId: XINGYUN_APP_ID,
      appSecret: XINGYUN_APP_SECRET,
      gatewayServer: XINGYUN_GATEWAY,
      sdkUrl: XINGYUN_SDK_URL,
      avatarMode,
      avatars: AVATARS,
    })};`
  );
});

const SYSTEM_PROMPT =
  '你是部署在政务大厅/企业展厅的 3D 数字人前台讲解员，由魔珐星云驱动。回答简洁、口语化、像真人服务员，2-4 句话，先回应再引导用户下一步。';

// ---- LLM 调用（非流式）----
async function runAgent(question) {
  if (useMock) return mockAnswer(question);
  const r = await fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'x-api-key': ANTHROPIC_API_KEY,
      'anthropic-version': '2023-06-01',
    },
    body: JSON.stringify({
      model: ANTHROPIC_MODEL,
      max_tokens: 512,
      system: SYSTEM_PROMPT,
      messages: [{ role: 'user', content: question }],
    }),
  });
  const data = await r.json();
  return data?.content?.[0]?.text ?? '（Agent 无返回）';
}

// ---- LLM 调用（流式，逐块回调）----
async function runAgentStream(question, onChunk) {
  if (useMock) return mockStream(question, onChunk);
  const r = await fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'x-api-key': ANTHROPIC_API_KEY,
      'anthropic-version': '2023-06-01',
    },
    body: JSON.stringify({
      model: ANTHROPIC_MODEL,
      max_tokens: 512,
      system: SYSTEM_PROMPT,
      stream: true,
      messages: [{ role: 'user', content: question }],
    }),
  });
  const reader = r.body.getReader();
  const decoder = new TextDecoder();
  let buf = '';
  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    buf += decoder.decode(value, { stream: true });
    const lines = buf.split('\n');
    buf = lines.pop();
    for (const line of lines) {
      if (!line.startsWith('data:')) continue;
      try {
        const evt = JSON.parse(line.slice(5).trim());
        if (evt.type === 'content_block_delta' && evt.delta?.text) {
          onChunk(evt.delta.text);
        }
      } catch { /* 心跳/非 JSON 行，忽略 */ }
    }
  }
}

// 非流式：用户问 → Agent 处理 → 返回完整答案
app.post('/api/agent', async (req, res) => {
  try {
    const answer = await runAgent(req.body.question ?? '');
    res.json({ answer });
  } catch (e) {
    res.status(500).json({ error: String(e) });
  }
});

// 流式：Agent 一边生成，前端一边喂给数字人 speak()
app.post('/api/agent-stream', async (req, res) => {
  res.setHeader('Content-Type', 'text/plain; charset=utf-8');
  res.setHeader('Cache-Control', 'no-cache');
  try {
    await runAgentStream(req.body.question ?? '', (chunk) => res.write(chunk));
    res.end();
  } catch (e) {
    res.write(`（出错：${e}）`);
    res.end();
  }
});

// ---- mock 话术（无 LLM key 时排练用）----
function mockAnswer(q) {
  return `您好，您问的是「${q}」。这边为您说明一下：魔珐星云负责把 Agent 的回答实时变成数字人的语音、表情和动作。需要的话，我可以带您看下一步的办理流程。`;
}
async function mockStream(q, onChunk) {
  const text = mockAnswer(q);
  const chunks = text.match(/[^，。；]+[，。；]?/g) ?? [text];
  for (const c of chunks) {
    onChunk(c);
    await new Promise((r) => setTimeout(r, 160));
  }
}

app.listen(Number(PORT), () => {
  console.log(`\n  魔珐星云 demo 已启动  →  http://localhost:${PORT}\n`);
  console.log(`  数字人模式: ${avatarMode === 'real' ? '真机 (已配 appId/appSecret)' : 'stub 占位 (未配凭证，可排练 UI/流程)'}`);
  console.log(`  Agent 后端: ${useMock ? 'mock 话术 (未配 LLM key)' : `Claude (${ANTHROPIC_MODEL})`}\n`);
});
