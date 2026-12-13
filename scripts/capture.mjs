// Playwright capture: npm run build then vite preview, drive the page and screenshot.
//   npm run capture            -> PC 首屏 (bot) + PC 新手引导截图
//   npm run capture -- mobile  -> 移动端：模式入口 / 支架引导 / 触屏引导（含摇杆与按钮布局）
import { spawn } from 'node:child_process';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DIST = path.join(ROOT, 'dist');
const SHOTS = path.join(ROOT, '.screenshots');
fs.mkdirSync(SHOTS, { recursive: true });

const isMobile = process.argv.includes('mobile');

function findPort(start) {
  return new Promise((resolve, reject) => {
    const tryPort = (p) => {
      const s = http.createServer();
      s.on('error', () => tryPort(p + 1));
      s.listen(p, () => s.close(() => resolve(p)));
    };
    tryPort(start);
  });
}

function sleep(ms) { return new Promise((r) => setTimeout(r, ms)); }

function run(cmd, args, opts = {}) {
  return new Promise((resolve, reject) => {
    const p = spawn(cmd, args, { stdio: opts.stdio || 'ignore', cwd: ROOT, shell: process.platform === 'win32', ...opts });
    p.on('error', reject);
    p.on('exit', (code) => (code === 0 ? resolve() : reject(new Error(`${cmd} exited ${code}`))));
  });
}

function detectChromium() {
  const candidates = [
    process.env.CHROMIUM_PATH,
    'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
    'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
  ];
  return candidates.find((c) => c && fs.existsSync(c));
}

let server;
function killServer() {
  if (!server) return;
  try {
    if (process.platform === 'win32' && server.pid) {
      spawn('taskkill', ['/PID', String(server.pid), '/T', '/F'], { stdio: 'ignore', shell: true });
    } else {
      server.kill();
    }
  } catch { /* ignore */ }
}
function pollReady(port, timeoutMs = 15000) {
  return new Promise((resolve, reject) => {
    const start = Date.now();
    const tryOnce = () => {
      http.get('http://localhost:' + port + '/', (res) => { res.resume(); resolve(); })
        .on('error', () => {
          if (Date.now() - start > timeoutMs) reject(new Error('preview server not ready'));
          else setTimeout(tryOnce, 300);
        });
    };
    tryOnce();
  });
}
async function startServer() {
  let port = await findPort(5173);
  for (let attempt = 0; attempt < 10; attempt++) {
    let crashed = false;
    server = spawn('npx', ['vite', 'preview', '--port', String(port), '--strictPort'], {
      cwd: ROOT, shell: process.platform === 'win32', stdio: ['ignore', 'pipe', 'pipe'],
    });
    server.stdout.on('data', (d) => process.stdout.write('[preview] ' + d.toString()));
    server.stderr.on('data', (d) => {
      const s = d.toString();
      process.stderr.write('[preview] ' + s);
      if (s.includes('already in use') || s.includes('Port ') && s.includes(' is already in use')) crashed = true;
    });
    server.on('exit', () => { crashed = true; });
    try {
      await pollReady(port, 9000);
      if (!crashed) return port;
    } catch { /* fall through to retry */ }
    killServer(); server = null;
    port = await findPort(port + 1);
  }
  throw new Error('preview server failed to start');
}

/** 记录所有响应的 URL，最后汇总非本地域名（验证不请求外部资源）。 */
function trackExternal(page, external) {
  page.on('pageerror', (e) => console.error('[pageerror]', e && e.message ? e.message : e, e && e.stack ? '\n' + e.stack : ''));
  page.on('response', (r) => {
    try {
      const u = new URL(r.url());
      if (!['localhost', '127.0.0.1'].includes(u.hostname)) external.add(r.url());
    } catch { /* ignore */ }
  });
}

async function shot(page, file, ms = 1400) {
  await sleep(ms);
  await page.screenshot({ path: path.join(SHOTS, file) });
  console.log('  -> saved', file);
}

async function capturePc({ chromium }) {
  const { chromium: pw } = await import('playwright');
  const browser = await pw.launch({ executablePath: chromium });
  const external = new Set();

  // 1) PC bot 首屏（保持原有行为）
  const ctx1 = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page1 = await ctx1.newPage();
  trackExternal(page1, external);
  await page1.goto('http://localhost:' + PORT + '/spellcraft.html?bot=1', { waitUntil: 'networkidle' });
  const t1 = await page1.title();
  if (!t1.includes('结印之城')) throw new Error('title mismatch: ' + t1);
  await page1.waitForTimeout(2200);
  await page1.screenshot({ path: path.join(SHOTS, 'spellcraft.png') });
  console.log('  -> saved spellcraft.png');
  await ctx1.close();

  // 2) PC 新手引导（?tutorial=1 强制显示，fresh context 不写已读标记）
  const ctx2 = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page2 = await ctx2.newPage();
  trackExternal(page2, external);
  await page2.goto('http://localhost:' + PORT + '/spellcraft.html?tutorial=1', { waitUntil: 'networkidle' });
  await page2.waitForTimeout(1400);
  await page2.click('.tut-next');
  await page2.click('.tut-next');
  await page2.screenshot({ path: path.join(SHOTS, 'spellcraft-tutorial.png') });
  console.log('  -> saved spellcraft-tutorial.png');
  await ctx2.close();

  // 3) 实际入口：教程不锁指针；跳跃 / 腾空强化；合成双掌拍合与双拳拉开
  const ctx3 = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page3 = await ctx3.newPage();
  trackExternal(page3, external);
  await page3.goto('http://localhost:' + PORT + '/spellcraft.html?test=1&tutorial=1', { waitUntil: 'networkidle' });
  await page3.waitForFunction(() => !!window.__spellcraft);
  await page3.click('.tut-skip'); // 尚未进入时关闭预展示引导
  await page3.screenshot({ path: path.join(SHOTS, 'spellcraft-main-menu.png') });
  await page3.click('#menu .settings-open');
  await page3.selectOption('#setting-language', 'en');
  await page3.selectOption('#setting-quality', 'low');
  await page3.selectOption('#setting-fps', '45');
  await page3.selectOption('#setting-renderscale', '2');
  if ((await page3.locator('#enter-btn').textContent()) !== 'New game') throw new Error('language setting did not translate the main menu');
  await page3.screenshot({ path: path.join(SHOTS, 'spellcraft-settings-en.png') });
  await page3.selectOption('#setting-language', 'zh');
  await page3.selectOption('#setting-quality', 'high');
  await page3.selectOption('#setting-fps', '60');
  await page3.selectOption('#setting-renderscale', 'auto');
  await page3.click('#settings-done');
  await page3.click('#enter-btn');
  await page3.waitForFunction(() => document.getElementById('tutorial').style.display === 'flex');
  const tutorialLock = await page3.evaluate(() => document.pointerLockElement !== null);
  if (tutorialLock) throw new Error('tutorial captured the pointer before completion');
  await page3.mouse.move(1120, 720);
  const welcomeTitle = await page3.locator('.tut-title').textContent();
  if (!welcomeTitle || !welcomeTitle.includes('守印人')) throw new Error('tutorial did not introduce the player as 守印人: ' + welcomeTitle);
  await page3.click('.tut-next');
  const step2 = await page3.locator('.tut-title').textContent();
  if (!step2 || !step2.includes('第 1 步')) throw new Error('tutorial button was not clickable with a free cursor');
  await page3.click('.tut-skip');

  const jumpStart = await page3.evaluate(() => {
    const g = window.__spellcraft;
    g.scene.camera.rotation.set(-0.65, 0, 0, 'YXZ');
    return { ok: g.scene.jump(), y: g.scene.camera.position.y };
  });
  await page3.waitForTimeout(180);
  const airCast = await page3.evaluate(() => {
    const g = window.__spellcraft;
    const y = g.scene.camera.position.y;
    g.doCast('frost');
    const zone = g.world.zones[g.world.zones.length - 1];
    return { y, airborne: g.scene.isAirborne(), element: zone?.element, radius: zone?.radius };
  });
  if (!jumpStart.ok || !airCast.airborne || airCast.y < jumpStart.y + 0.15) throw new Error('jump did not raise the camera');
  if (airCast.element !== 'frost' || !(airCast.radius > 15)) throw new Error('airborne cast was not enhanced');
  await page3.waitForTimeout(900);
  const landed = await page3.evaluate(() => !window.__spellcraft.scene.isAirborne());
  if (!landed) throw new Error('jump did not land');

  const clap = await page3.evaluate(() => {
    const g = window.__spellcraft;
    const clip = [];
    const add = (xl, xr) => clip.push([
      g.syntheticHand(xl, 0.5, g.poses.open, { handedness: 'Left' }),
      g.syntheticHand(xr, 0.5, g.poses.open, { handedness: 'Right' }),
    ]);
    for (let i = 0; i < 6; i++) add(0.15, 0.85);
    for (let i = 1; i <= 4; i++) { const d = 0.7 - i * 0.16; add(0.5 - d / 2, 0.5 + d / 2); }
    const frames = g.hands.feed(clip, 50);
    return {
      events: frames.flatMap((f) => f.events.filter((e) => e.kind === 'two-hand').map((e) => e.name)),
      cast: g.world.zones.some((z) => z.element === 'shockwave'),
    };
  });
  if (!clap.events.includes('clap') || !clap.cast) throw new Error('two-hand clap did not cast shockwave: ' + clap.events.join(','));
  await page3.waitForTimeout(800);

  const expand = await page3.evaluate(() => {
    const g = window.__spellcraft;
    const clip = [];
    const add = (d) => clip.push([
      g.syntheticHand(0.5 - d / 2, 0.5, g.poses.fist, { handedness: 'Left' }),
      g.syntheticHand(0.5 + d / 2, 0.5, g.poses.fist, { handedness: 'Right' }),
    ]);
    for (let i = 0; i < 7; i++) add(0.2);
    for (let i = 1; i <= 6; i++) add(0.2 + i * 0.06);
    const frames = g.hands.feed(clip, 50);
    return {
      events: frames.flatMap((f) => f.events.filter((e) => e.kind === 'two-hand').map((e) => e.name)),
      cast: g.world.zones.some((z) => z.element === 'skyward'),
      airborne: g.scene.isAirborne(),
    };
  });
  if (!expand.events.includes('zoom-in') || !expand.cast || !expand.airborne) {
    throw new Error('two-fist expansion did not cast skyward: ' + expand.events.join(','));
  }
  await page3.evaluate(() => {
    document.getElementById('enter-error').style.display = 'none';
    window.__spellcraft.scene.camera.rotation.set(-0.18, 0.6, 0, 'YXZ');
  });
  await page3.waitForTimeout(100);
  await page3.screenshot({ path: path.join(SHOTS, 'spellcraft-jump-two-hand.png') });
  console.log('  -> saved spellcraft-jump-two-hand.png');

  // 3b) 城市生活：车流 / 职业 NPC / 怪物造成的火灾与冰封 / 时间天气 HUD
  const cityState = await page3.evaluate(() => {
    const g = window.__spellcraft;
    return {
      vehicles: g.traffic.vehicles.length,
      responders: g.emergency.responders.length,
      clock: document.getElementById('clock').textContent,
      weather: document.getElementById('weather').textContent,
    };
  });
  if (cityState.vehicles < 10 || cityState.responders !== 6) throw new Error('city life did not initialise: ' + JSON.stringify(cityState));
  await page3.evaluate(() => {
    const g = window.__spellcraft;
    g.hazards.monsterAttack('fire', 0, -14, performance.now());
    g.hazards.monsterAttack('frost', 7, -11, performance.now());
    g.scene.setHazards(g.hazards.hazards);
    g.scene.camera.rotation.set(-0.05, 0.42, 0, 'YXZ');
  });
  await page3.waitForTimeout(1600);
  await page3.evaluate(() => {
    const g = window.__spellcraft;
    g.scene.camera.position.set(0, 1.7, 26);
    g.scene.camera.rotation.set(-0.06, 0.1, 0, 'YXZ');
  });
  await page3.waitForTimeout(700);
  await page3.screenshot({ path: path.join(SHOTS, 'spellcraft-city-life.png') });
  console.log('  -> saved spellcraft-city-life.png');

  // 3c) 暂停菜单（ESC）
  await page3.keyboard.press('Escape');
  await page3.waitForTimeout(320);
  const paused = await page3.evaluate(() => document.getElementById('pause-panel').classList.contains('open'));
  if (!paused) throw new Error('pause panel did not open on Escape');
  await page3.screenshot({ path: path.join(SHOTS, 'spellcraft-pause.png') });
  console.log('  -> saved spellcraft-pause.png');
  await page3.click('#pause-resume');

  // 3d) 设置扩展：240/不设限、界面缩放、天气/时间、人数、按键绑定
  const settingsExtras = await page3.evaluate(() => {
    const fps = document.getElementById('setting-fps');
    return {
      fpsOptions: [...fps.options].map((o) => o.value),
      uiScale: !!document.getElementById('setting-uiscale'),
      weather: !!document.getElementById('setting-weather'),
      time: !!document.getElementById('setting-time'),
      enemies: !!document.getElementById('setting-enemies'),
      citizens: !!document.getElementById('setting-citizens'),
      keySlots: document.querySelectorAll('[data-key-action]').length,
    };
  });
  if (!settingsExtras.fpsOptions.includes('0') || !settingsExtras.fpsOptions.includes('240')) {
    throw new Error('fps options missing unlimited/240: ' + settingsExtras.fpsOptions.join(','));
  }
  if (!settingsExtras.uiScale || !settingsExtras.weather || !settingsExtras.time
    || !settingsExtras.enemies || !settingsExtras.citizens || settingsExtras.keySlots !== 6) {
    throw new Error('settings rows missing: ' + JSON.stringify(settingsExtras));
  }

  // 3e) 小地图 + 全城地图
  const lifeState = await page3.evaluate(() => {
    const g = window.__spellcraft;
    return {
      minimap: !!document.getElementById('minimap'),
      actors: g.activities ? g.activities.actors.length : 0,
      kinds: g.activities ? g.activities.counts() : null,
    };
  });
  if (!lifeState.minimap || lifeState.actors < 4) throw new Error('minimap/activities missing: ' + JSON.stringify(lifeState));
  if (!(lifeState.kinds.boat > 0) || !(lifeState.kinds.camp > 0) || !(lifeState.kinds.shop > 0)) {
    throw new Error('npc daily life missing lake/camp/shop: ' + JSON.stringify(lifeState.kinds));
  }
  await page3.keyboard.press('m');
  await page3.waitForTimeout(420);
  if (!(await page3.evaluate(() => document.getElementById('map-panel').classList.contains('open')))) {
    throw new Error('full map did not open from the minimap hotkey');
  }
  await page3.screenshot({ path: path.join(SHOTS, 'spellcraft-map.png') });
  console.log('  -> saved spellcraft-map.png');
  await page3.click('#map-close');
  await page3.waitForTimeout(200);

  // 3e2) 分区规划：HUD / 地图定位 / 分区判定
  const districtState = await page3.evaluate(() => {
    const g = window.__spellcraft;
    const c = g.world.city;
    return {
      at: [g.districtAt(0, 0), g.districtAt(-72, -72), g.districtAt(72, 72), g.districtAt(120, 120), g.districtAt(c.lake.x, c.lake.z)],
      hud: (document.getElementById('district') || {}).textContent || '',
      here: g.districtName(),
      loc: (document.getElementById('map-location') || {}).textContent || '',
    };
  });
  if (districtState.at.join(',') !== 'cbd,office,residential,park,lake') {
    throw new Error('district layout wrong: ' + JSON.stringify(districtState.at));
  }
  if (!districtState.hud || districtState.hud !== districtState.here || !districtState.loc.includes('当前')) {
    throw new Error('district HUD / map location missing: ' + JSON.stringify(districtState));
  }

  // 3e3) 240Hz + 2K：进入速度模式，动态分辨率可下探（保帧率优先）
  await page3.evaluate(() => {
    const fps = document.getElementById('setting-fps');
    fps.value = '240'; fps.dispatchEvent(new Event('change', { bubbles: true }));
    const rs = document.getElementById('setting-renderscale');
    rs.value = '2'; rs.dispatchEvent(new Event('change', { bubbles: true }));
  });
  await page3.waitForTimeout(1500);
  const perf = await page3.evaluate(() => window.__spellcraft.getPerf());
  if (perf.fpsTarget !== 240 || !perf.speedMode) throw new Error('240Hz speed mode not enabled: ' + JSON.stringify(perf));
  if (!(perf.dpr > 0.4 && perf.dpr <= 2)) throw new Error('dynamic resolution out of range: ' + JSON.stringify(perf));
  await page3.screenshot({ path: path.join(SHOTS, 'spellcraft-240hz.png') });
  console.log('  -> saved spellcraft-240hz.png');
  await page3.evaluate(() => {
    const fps = document.getElementById('setting-fps');
    fps.value = '60'; fps.dispatchEvent(new Event('change', { bubbles: true }));
    const rs = document.getElementById('setting-renderscale');
    rs.value = 'auto'; rs.dispatchEvent(new Event('change', { bubbles: true }));
  });
  await page3.waitForTimeout(320);

  // 3f) 第三人称：角色模型 + 相机后退
  const third = await page3.evaluate(() => {
    const g = window.__spellcraft;
    g.toggleThirdPerson();
    return g.scene.isThirdPerson();
  });
  if (!third) throw new Error('third person toggle did not enable');
  await page3.waitForTimeout(600);
  const thirdCam = await page3.evaluate(() => {
    const g = window.__spellcraft;
    const p = g.scene.getPlayerPosition();
    return Math.hypot(g.scene.camera.position.x - p.x, g.scene.camera.position.z - p.z);
  });
  if (!(thirdCam > 1.2)) throw new Error('third person camera did not pull back: ' + thirdCam);
  await page3.screenshot({ path: path.join(SHOTS, 'spellcraft-third-person.png') });
  console.log('  -> saved spellcraft-third-person.png');
  await page3.evaluate(() => { if (window.__spellcraft.scene.isThirdPerson()) window.__spellcraft.toggleThirdPerson(); });

  // 3g) 天气切换是渐变而不是瞬切
  await page3.evaluate(() => {
    const sel = document.getElementById('setting-weather');
    sel.value = 'snow';
    sel.dispatchEvent(new Event('change', { bubbles: true }));
  });
  const weatherNow = await page3.evaluate(() => ({
    kind: window.__spellcraft.daylight.weather,
    settled: window.__spellcraft.daylight.weatherSettled,
  }));
  if (weatherNow.kind !== 'snow' || weatherNow.settled) throw new Error('weather switch was instant: ' + JSON.stringify(weatherNow));
  await page3.waitForTimeout(4200);
  const weatherAfter = await page3.evaluate(() => window.__spellcraft.daylight.weatherSettled);
  if (!weatherAfter) throw new Error('weather did not finish its transition');
  await page3.evaluate(() => {
    const sel = document.getElementById('setting-time');
    sel.value = 'night';
    sel.dispatchEvent(new Event('change', { bubbles: true }));
  });
  await page3.waitForTimeout(3200);
  await page3.screenshot({ path: path.join(SHOTS, 'spellcraft-night-snow.png') });
  console.log('  -> saved spellcraft-night-snow.png');
  await page3.evaluate(() => {
    for (const [id, value] of [['setting-weather', 'auto'], ['setting-time', 'auto']]) {
      const sel = document.getElementById(id);
      sel.value = value;
      sel.dispatchEvent(new Event('change', { bubbles: true }));
    }
  });

  // 3h) 改键：点按键格 → 按新键 → 立即生效并可恢复
  await page3.keyboard.press('Escape');
  await page3.waitForTimeout(300);
  await page3.click('#pause-settings');
  await page3.waitForTimeout(300);
  await page3.click('[data-key-action="forward"]');
  await page3.keyboard.press('ArrowUp');
  const rebound = await page3.evaluate(() => window.__spellcraft.settings.keys.forward);
  if (rebound !== 'ArrowUp') throw new Error('key rebinding did not apply: ' + rebound);
  await page3.screenshot({ path: path.join(SHOTS, 'spellcraft-keybinds.png') });
  console.log('  -> saved spellcraft-keybinds.png');
  await page3.click('[data-key-action="forward"]');
  await page3.keyboard.press('w');
  const restoredKey = await page3.evaluate(() => window.__spellcraft.settings.keys.forward);
  if (restoredKey !== 'KeyW') throw new Error('key rebinding did not restore: ' + restoredKey);
  await page3.click('#settings-done');
  await page3.waitForTimeout(200);
  await page3.keyboard.press('Escape');
  await page3.waitForTimeout(300);

  // 3i) 击败怪物后附近市民致敬（把一位市民请到主干道上，避开楼体遮挡）
  const salute = await page3.evaluate(() => {
    const g = window.__spellcraft;
    const npc = g.combat.npcs.find((n) => n.kind === 'citizen' && n.state !== 'down');
    if (!npc) return { ok: false, count: 0 };
    npc.x = 0; npc.z = 8; npc.tx = 0; npc.tz = 8; npc.state = 'idle';
    g.scene.camera.position.set(0, 1.7, 16);
    g.scene.camera.rotation.set(-0.05, 0, 0, 'YXZ');
    g.scene.saluteAround(0, 8);
    return { ok: true, count: g.scene.saluteCount(), x: npc.x, z: npc.z };
  });
  if (!salute.ok || salute.count < 1) throw new Error('citizens did not salute after a defeat: ' + JSON.stringify(salute));
  await page3.waitForTimeout(220);
  await page3.screenshot({ path: path.join(SHOTS, 'spellcraft-salute.png') });
  console.log('  -> saved spellcraft-salute.png');
  await ctx3.close();

  // 4) 教学关卡 → 通关 → 存档解锁
  const ctx4 = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page4 = await ctx4.newPage();
  trackExternal(page4, external);
  await page4.goto('http://localhost:' + PORT + '/spellcraft.html?test=1&tutorial=1', { waitUntil: 'networkidle' });
  await page4.waitForFunction(() => !!window.__spellcraft);
  await page4.click('.tut-skip');
  await page4.click('#tutorial-btn');
  await page4.waitForFunction(() => document.getElementById('tutorial').style.display === 'flex');
  await page4.click('.tut-skip');
  await page4.waitForFunction(() => document.getElementById('tutorial-objective').style.display === 'grid');
  await page4.evaluate(() => { window.__spellcraft.scene.camera.position.set(0, 1.7, 12); });
  await page4.waitForTimeout(300);
  await page4.evaluate(() => {
    const g = window.__spellcraft;
    g.scene.camera.rotation.set(-0.6, 0, 0, 'YXZ');
    g.doCast('frost');
  });
  await page4.waitForTimeout(900);
  await page4.evaluate(() => {
    const g = window.__spellcraft;
    g.scene.camera.rotation.set(-0.6, 0.5, 0, 'YXZ');
    g.doCast('fire');
  });
  await page4.waitForTimeout(900);
  await page4.evaluate(() => { window.__spellcraft.combat.defeats = 2; });
  await page4.waitForTimeout(800);
  const saved = await page4.evaluate(() => ({
    save: localStorage.getItem('spellcraft_save_v1') !== null,
    tutorial: window.__spellcraft.tutorialLevel,
    objectiveHidden: document.getElementById('tutorial-objective').style.display !== 'grid',
    continueEnabled: !(document.getElementById('continue-btn')).disabled,
  }));
  if (!saved.save || saved.tutorial || !saved.objectiveHidden || !saved.continueEnabled) {
    throw new Error('tutorial level did not unlock the save: ' + JSON.stringify(saved));
  }
  await page4.screenshot({ path: path.join(SHOTS, 'spellcraft-tutorial-level.png') });
  console.log('  -> saved spellcraft-tutorial-level.png');
  await ctx4.close();

  await browser.close();
  return external;
}

async function captureMobile({ chromium }) {
  const { chromium: pw } = await import('playwright');
  const browser = await pw.launch({ executablePath: chromium });
  const external = new Set();
  const viewport = { width: 414, height: 896 };

  const makeContext = () => browser.newContext({
    viewport, hasTouch: true, isMobile: true,
    deviceScaleFactor: 2,
  });

  // 入口页：两种模式按钮
  const ctx0 = await makeContext();
  await ctx0.addInitScript(() => {
    Object.defineProperty(navigator, 'maxTouchPoints', { get: () => 5 });
    window.ontouchstart = null; // 'ontouchstart' in window === true
  });
  const p0 = await ctx0.newPage();
  trackExternal(p0, external);
  await p0.goto('http://localhost:' + PORT + '/spellcraft.html', { waitUntil: 'networkidle' });
  await p0.waitForTimeout(1200);
  await p0.screenshot({ path: path.join(SHOTS, 'spellcraft-mobile-menu.png') });
  await p0.click('#enter-btn');
  await p0.waitForTimeout(250);
  await p0.screenshot({ path: path.join(SHOTS, 'spellcraft-mobile-entry.png') });
  console.log('  -> saved spellcraft-mobile-entry.png');
  await ctx0.close();

  // 支架模式引导
  const ctx1 = await makeContext();
  await ctx1.addInitScript(() => {
    Object.defineProperty(navigator, 'maxTouchPoints', { get: () => 5 });
    window.ontouchstart = null;
  });
  const p1 = await ctx1.newPage();
  trackExternal(p1, external);
  await p1.goto('http://localhost:' + PORT + '/spellcraft.html?tutorial=1', { waitUntil: 'networkidle' });
  await p1.waitForTimeout(1000);
  await p1.click('#enter-btn');
  await p1.click('#mode-stand');
  await p1.waitForTimeout(1600);
  await p1.screenshot({ path: path.join(SHOTS, 'spellcraft-mobile-stand.png') });
  console.log('  -> saved spellcraft-mobile-stand.png');
  await ctx1.close();

  // 触屏模式引导：触发一次左侧 pointerdown 让摇杆可视化，再截图
  const ctx2 = await makeContext();
  await ctx2.addInitScript(() => {
    Object.defineProperty(navigator, 'maxTouchPoints', { get: () => 5 });
    window.ontouchstart = null;
  });
  const p2 = await ctx2.newPage();
  trackExternal(p2, external);
  await p2.goto('http://localhost:' + PORT + '/spellcraft.html?tutorial=1&test=1', { waitUntil: 'networkidle' });
  await p2.waitForTimeout(1000);
  await p2.click('#enter-btn');
  await p2.click('#mode-touch');
  await p2.waitForTimeout(1200);
  await p2.click('.tut-skip');
  const touchHud = await p2.evaluate(() => ({
    minimap: getComputedStyle(document.getElementById('minimap-wrap')).display !== 'none',
    third: getComputedStyle(document.getElementById('third-btn')).display !== 'none',
  }));
  if (!touchHud.minimap || !touchHud.third) throw new Error('mobile hud missing minimap/third-person button: ' + JSON.stringify(touchHud));
  await p2.tap('#minimap-wrap');
  await p2.waitForTimeout(420);
  if (!(await p2.evaluate(() => document.getElementById('map-panel').classList.contains('open')))) {
    throw new Error('mobile minimap tap did not open the city map');
  }
  await p2.screenshot({ path: path.join(SHOTS, 'spellcraft-mobile-map.png') });
  console.log('  -> saved spellcraft-mobile-map.png');
  await p2.tap('#map-close');
  await p2.waitForTimeout(300);
  // 移动端手势：摄像头分辨率提升 + 检测阈值放宽（修「识别不出来」）
  const mobileGesture = await p2.evaluate(() => {
    const g = window.__spellcraft;
    return {
      width: (g.mobileCamera && g.mobileCamera.video && g.mobileCamera.video.width && g.mobileCamera.video.width.ideal) || 0,
      height: (g.mobileCamera && g.mobileCamera.video && g.mobileCamera.video.height && g.mobileCamera.video.height.ideal) || 0,
      detection: g.hands.tracker.options.detection || null,
      hud: (document.getElementById('district') || {}).textContent || '',
    };
  });
  if (!(mobileGesture.width >= 960) || !mobileGesture.detection) {
    throw new Error('mobile camera / gesture tuning missing: ' + JSON.stringify(mobileGesture));
  }
  await p2.tap('#touch-settings');
  if (!(await p2.locator('#settings-panel').isVisible())) throw new Error('touch settings did not open');
  await p2.click('#settings-done');
  await p2.waitForTimeout(200);
  // 虚拟摇杆演示放在最后：模拟指针按下会被摇杆捕获，之后不要再点击其它控件
  await p2.evaluate(() => {
    const layer = document.getElementById('touch-layer');
    const x = Math.round(window.innerWidth * 0.26);
    const y = Math.round(window.innerHeight * 0.62);
    layer.dispatchEvent(new PointerEvent('pointerdown', {
      clientX: x, clientY: y, pointerId: 5, pointerType: 'touch', isPrimary: true, bubbles: true, cancelable: true,
    }));
  });
  await p2.waitForTimeout(500);
  await p2.screenshot({ path: path.join(SHOTS, 'spellcraft-mobile-touch.png') });
  console.log('  -> saved spellcraft-mobile-touch.png');
  const ceremonyMobile = await p2.evaluate(() => {
    const g = window.__spellcraft;
    g.sessionStats.casts = 9; g.sessionStats.cleared = 3; g.sessionStats.maxChain = 3;
    const started = g.startCeremony();
    return { started, mobile: g.ceremony.options.mobile, confetti: g.ceremony.confetti.length, controls: g.scene.controls.enabled };
  });
  if (!ceremonyMobile.started || !ceremonyMobile.mobile || ceremonyMobile.confetti > 45 || ceremonyMobile.controls) throw new Error('mobile ceremony did not start with reduced budget: ' + JSON.stringify(ceremonyMobile));
  await p2.evaluate(() => { window.__spellcraft.ceremony.startedAt = performance.now() - 7500; });
  await p2.waitForTimeout(250);
  await p2.screenshot({ path: path.join(SHOTS, 'spellcraft-mobile-ceremony.png') });
  const awardDownload = p2.waitForEvent('download', { timeout: 8000 });
  await p2.evaluate(() => { window.__spellcraft.ceremony.startedAt = performance.now() - 10000; });
  const award = await awardDownload;
  await award.saveAs(path.join(SHOTS, 'spellcraft-mobile-award.png'));
  await p2.waitForTimeout(700);
  const resumed = await p2.evaluate(() => !window.__spellcraft.ceremony.active && window.__spellcraft.scene.controls.enabled);
  if (!resumed) throw new Error('mobile ceremony did not restore controls');
  console.log('  -> saved spellcraft-mobile-ceremony.png / spellcraft-mobile-award.png');
  await ctx2.close();

  await browser.close();
  return external;
}

let PORT = 0;
try {
  console.log('building...');
  await run('npm.cmd', ['run', 'build'], { stdio: 'inherit' });
  PORT = await startServer();
  console.log('preview on', PORT);
  const chromium = detectChromium();
  if (!chromium) { console.error('Chromium not found; set CHROMIUM_PATH'); process.exit(1); }
  const external = isMobile ? await captureMobile({ chromium }) : await capturePc({ chromium });
  if (external.size) {
    console.log('\n[warning] 检测到非本地域名请求:');
    for (const u of external) console.log('   ', u);
  } else {
    console.log('\n[ok] 未检测到任何外部域名请求（资源全部同源）');
  }
} catch (e) {
  console.error(e);
  process.exit(1);
} finally {
  killServer();
}
