// 用法：node tools/verify-easter-egg.mjs [图片路径 ...]
// 不传参数时验证 test-gestures/1000020286.jpg 与 1000020288.jpg。
import { readFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';
import { chromium } from 'playwright';
import { analyzeTwoFingers, CEREMONY_GESTURE, matchesTwoHandCeremony } from '../src/spellcraft/two-fingers.ts';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const images = process.argv.slice(2).length > 0 ? process.argv.slice(2) : [
  path.join(ROOT, 'test-gestures', '1000020286.jpg'),
  path.join(ROOT, 'test-gestures', '1000020288.jpg'),
];

function chromiumPath() {
  return [
    process.env.CHROMIUM_PATH,
    'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
    'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
  ].find((candidate) => candidate && existsSync(candidate));
}

function handCenter(landmarks) {
  const ids = [0, 5, 9, 13, 17];
  return {
    x: ids.reduce((sum, id) => sum + landmarks[id].x, 0) / ids.length,
    y: ids.reduce((sum, id) => sum + landmarks[id].y, 0) / ids.length,
  };
}

const server = await createServer({ root: ROOT, logLevel: 'error', server: { host: '127.0.0.1', port: 0 } });
let browser;
let allPassed = true;
try {
  await server.listen();
  const address = server.httpServer.address();
  if (!address || typeof address === 'string') throw new Error('无法取得验证服务器端口');
  browser = await chromium.launch({ headless: true, executablePath: chromiumPath(), args: ['--enable-unsafe-swiftshader'] });
  const page = await browser.newPage();
  await page.goto(`http://127.0.0.1:${address.port}/`);

  for (const filename of images) {
    const absolute = path.resolve(filename);
    const bytes = await readFile(absolute);
    const mime = /\.png$/i.test(absolute) ? 'image/png' : 'image/jpeg';
    const rawVariants = await page.evaluate(async ({ dataUrl }) => {
      const vision = await import('/node_modules/@mediapipe/tasks-vision/vision_bundle.mjs');
      if (!window.__easterEggLandmarker) {
        const fileset = await vision.FilesetResolver.forVisionTasks('/wasm');
        const options = {
          baseOptions: { modelAssetPath: '/models/hand_landmarker.task', delegate: 'GPU' },
          runningMode: 'IMAGE', numHands: 2,
          minHandDetectionConfidence: 0.35, minHandPresenceConfidence: 0.35, minTrackingConfidence: 0.35,
        };
        try {
          window.__easterEggLandmarker = await vision.HandLandmarker.createFromOptions(fileset, options);
        } catch {
          options.baseOptions.delegate = 'CPU';
          window.__easterEggLandmarker = await vision.HandLandmarker.createFromOptions(fileset, options);
        }
      }
      const image = new Image();
      image.src = dataUrl;
      await image.decode();
      async function detect(rect) {
        const region = rect ?? { x: 0, y: 0, w: 1, h: 1 };
        const cropWidth = Math.round(image.naturalWidth * region.w);
        const cropHeight = Math.round(image.naturalHeight * region.h);
        const padding = Math.round(Math.max(cropWidth, cropHeight) * 0.2);
        const canvas = document.createElement('canvas');
        canvas.width = cropWidth + padding * 2;
        canvas.height = cropHeight + padding * 2;
        const context = canvas.getContext('2d');
        context.fillStyle = '#202020';
        context.fillRect(0, 0, canvas.width, canvas.height);
        context.drawImage(image, image.naturalWidth * region.x, image.naturalHeight * region.y, cropWidth, cropHeight, padding, padding, cropWidth, cropHeight);
        const result = window.__easterEggLandmarker.detect(canvas);
        return result.landmarks.map((landmarks, index) => ({
          rawLabel: result.handedness[index]?.[0]?.categoryName ?? 'Unknown',
          score: result.handedness[index]?.[0]?.score ?? 0,
          landmarks: landmarks.map((point) => ({
            x: region.x + (point.x * canvas.width - padding) / cropWidth * region.w,
            y: region.y + (point.y * canvas.height - padding) / cropHeight * region.h, z: point.z,
          })),
        }));
      }
      return {
        full: await detect(null),
        left: await detect({ x: 0.12, y: 0.2, w: 0.58, h: 0.68 }),
        right: await detect({ x: 0.45, y: 0, w: 0.53, h: 0.72 }),
      };
    }, { dataUrl: `data:${mime};base64,${bytes.toString('base64')}` });

    // 与 kit/fromMediaPipe 一致：原始相机帧 → mirrored selfie 空间 + 真实左右手标签。
    const convert = (rawHands) => rawHands.map((hand) => ({
      rawLabel: hand.rawLabel,
      handedness: hand.rawLabel === 'Left' ? 'Right' : 'Left',
      landmarks: hand.landmarks.map((point) => ({ ...point, x: 1 - point.x })),
    })).map((hand) => ({ ...hand, features: { center: handCenter(hand.landmarks) } }));
    const pairScore = (hands) => {
      if (hands.length !== 2) return -1;
      const ordered = [...hands].sort((a, b) => a.features.center.y - b.features.center.y);
      const upper = ordered[0], lower = ordered[1];
      const up = analyzeTwoFingers(upper.landmarks), down = analyzeTwoFingers(lower.landmarks);
      return (matchesTwoHandCeremony(hands) ? 100 : 0) + (up.passed ? 10 : 0) + (down.passed ? 10 : 0)
        + (up.direction === 'up' && down.direction === 'down' ? 5 : 0)
        + (lower.features.center.y > upper.features.center.y ? 2 : 0);
    };
    let hands = convert(rawVariants.full);
    let preprocessing = '全图';
    const left = convert(rawVariants.left), right = convert(rawVariants.right);
    let bestPair = hands;
    for (const upper of right) {
      for (const lower of left) {
        const pair = [upper, lower];
        if (pairScore(pair) > pairScore(bestPair)) bestPair = pair;
      }
    }
    if (pairScore(bestPair) > pairScore(hands)) { hands = bestPair; preprocessing = '左右区域裁剪回退'; }

    console.log(`\n图片：${path.basename(absolute)}`);
    console.log(`识别手数：${hands.length}；检测预处理：${preprocessing}；按 center.y 决定上下手（不再限制左右手）`);
    for (const hand of hands) {
      const analysis = analyzeTwoFingers(hand.landmarks);
      console.log(`手 ${hand.handedness}（MediaPipe 原始标签 ${hand.rawLabel}）`);
      console.log(`  指尖归一化距离 [拇指, 食指, 中指, 无名指, 小指] = [${analysis.distances.map((value) => value.toFixed(4)).join(', ')}]`);
      console.log(`  base = ${analysis.base.toFixed(5)}；方向值 = ${analysis.directionValue.toFixed(5)}（${analysis.direction}）；center.y = ${hand.features.center.y.toFixed(5)}`);
      console.log(`  isTwoFingers = ${analysis.passed}`);
      if (process.env.EASTER_DEBUG) console.log('  关键点 = ' + [0, 4, 5, 8, 9, 12, 13, 16, 17, 20].map((id) => `${id}:(${hand.landmarks[id].x.toFixed(3)},${hand.landmarks[id].y.toFixed(3)},${hand.landmarks[id].z.toFixed(3)})`).join(' '));
      if (!analysis.passed) console.log(`  未通过项：${analysis.failures.join('；')}`);
      if (analysis.direction === 'neutral') console.log(`  方向未通过：|方向值| <= ${CEREMONY_GESTURE.DIRECTION_THRESHOLD}`);
    }
    const matched = matchesTwoHandCeremony(hands);
    console.log(`彩蛋条件 = ${matched}`);
    if (!matched && hands.length === 2) {
      const ordered = [...hands].sort((a, b) => a.features.center.y - b.features.center.y);
      const upper = ordered[0], lower = ordered[1];
      if (Math.abs(lower.features.center.y - upper.features.center.y) < CEREMONY_GESTURE.MIN_VERTICAL_GAP) console.log('  双手未通过：center.y 垂直间距不足');
      if (analyzeTwoFingers(upper.landmarks).direction === 'down') console.log('  双手未通过：上方手朝下');
      if (analyzeTwoFingers(lower.landmarks).direction === 'up') console.log('  双手未通过：下方手朝上');
    }
    allPassed &&= matched;
  }
} finally {
  await browser?.close();
  await server.close();
}

if (!allPassed) {
  console.error('\n验证失败：并非所有图片都满足彩蛋条件。');
  process.exitCode = 1;
} else {
  console.log('\n全部图片验证通过。');
}
