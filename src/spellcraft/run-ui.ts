/** 远征 DOM HUD 与 Canvas 法典卡面；卡牌纹样全部程序绘制，无外部图片。 */
import { CARDS, type CardDef } from './deck';
import { RUN_STAGES, type RoguelikeRun } from './run';

const INK = '#0b1026';
const GOLD = '#f0ce8c';
const CYAN = '#7fd4ff';

function rgba(hex: string, alpha: number): string {
  const value = parseInt(hex.slice(1), 16);
  return `rgba(${value >> 16},${(value >> 8) & 255},${value & 255},${alpha})`;
}

function wrapped(ctx: CanvasRenderingContext2D, text: string, x: number, y: number, maxWidth: number, lineHeight: number): void {
  let line = '';
  let row = 0;
  for (const char of text) {
    const next = line + char;
    if (ctx.measureText(next).width > maxWidth && line) {
      ctx.fillText(line, x, y + row++ * lineHeight);
      line = char;
    } else line = next;
  }
  if (line) ctx.fillText(line, x, y + row * lineHeight);
}

function sigil(ctx: CanvasRenderingContext2D, kind: string, color: string): void {
  ctx.save();
  ctx.translate(160, 211);
  ctx.strokeStyle = color;
  ctx.fillStyle = color;
  ctx.lineWidth = 5;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.shadowColor = color;
  ctx.shadowBlur = 18;
  const line = (points: [number, number][]) => {
    ctx.beginPath(); points.forEach(([x, y], i) => i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)); ctx.stroke();
  };
  if (kind === 'frost') {
    for (let i = 0; i < 6; i++) {
      ctx.save(); ctx.rotate(i * Math.PI / 3); line([[0, 0], [0, -65]]); line([[0, -39], [-13, -52]]); line([[0, -39], [13, -52]]); ctx.restore();
    }
  } else if (kind === 'fire') {
    ctx.beginPath(); ctx.moveTo(2, 65); ctx.bezierCurveTo(-66, 37, -45, -13, -9, -39); ctx.bezierCurveTo(-13, -4, 14, -16, 24, -70); ctx.bezierCurveTo(69, -16, 63, 42, 2, 65); ctx.fill();
    ctx.fillStyle = INK; ctx.beginPath(); ctx.moveTo(5, 46); ctx.bezierCurveTo(-18, 24, 4, 1, 17, -19); ctx.bezierCurveTo(38, 15, 30, 38, 5, 46); ctx.fill();
  } else if (kind === 'life' || kind === 'bloom') {
    const petals = kind === 'bloom' ? 8 : 4;
    for (let i = 0; i < petals; i++) {
      ctx.save(); ctx.rotate(i * Math.PI * 2 / petals); ctx.globalAlpha = 0.72;
      ctx.beginPath(); ctx.moveTo(0, 3); ctx.bezierCurveTo(-37, -19, -31, -61, 0, -70); ctx.bezierCurveTo(31, -61, 37, -19, 0, 3); ctx.fill(); ctx.restore();
    }
    ctx.fillStyle = GOLD; ctx.beginPath(); ctx.arc(0, 0, 13, 0, Math.PI * 2); ctx.fill();
  } else if (kind === 'thunder' || kind === 'chain') {
    line([[18, -76], [-35, 4], [1, 1], [-20, 74], [51, -22], [11, -17], [43, -70]]);
    if (kind === 'chain') { ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(-48, 39, 14, 0, Math.PI * 2); ctx.stroke(); ctx.beginPath(); ctx.arc(48, -43, 14, 0, Math.PI * 2); ctx.stroke(); }
  } else if (kind === 'whirl' || kind === 'wind' || kind === 'echo') {
    ctx.lineWidth = 4;
    for (let arm = 0; arm < 3; arm++) {
      ctx.beginPath();
      for (let i = 0; i <= 55; i++) {
        const a = arm * Math.PI * 2 / 3 + i * 0.105, r = 5 + i * 1.18;
        const x = Math.cos(a) * r, y = Math.sin(a) * r;
        if (!i) ctx.moveTo(x, y); else ctx.lineTo(x, y);
      }
      ctx.stroke();
    }
    if (kind === 'echo') { ctx.globalAlpha = 0.35; ctx.beginPath(); ctx.arc(0, 0, 79, 0, Math.PI * 2); ctx.stroke(); }
  } else if (kind === 'rockridge' || kind === 'wall') {
    if (kind === 'wall') {
      for (let row = 0; row < 4; row++) for (let col = 0; col < 3; col++) {
        const x = -69 + col * 47 + (row % 2) * 18, y = -58 + row * 31;
        ctx.strokeRect(x, y, 43, 25);
      }
    } else line([[-76, 57], [-38, -23], [-13, 8], [20, -72], [48, -7], [72, 57]]);
  } else if (kind === 'focus') {
    ctx.beginPath(); ctx.ellipse(0, 0, 72, 42, 0, 0, Math.PI * 2); ctx.stroke();
    ctx.beginPath(); ctx.arc(0, 0, 22, 0, Math.PI * 2); ctx.stroke(); ctx.beginPath(); ctx.arc(0, 0, 7, 0, Math.PI * 2); ctx.fill();
    line([[-88, 0], [-72, 0]]); line([[72, 0], [88, 0]]);
  } else {
    line([[0, -72], [62, 46], [-62, 46], [0, -72]]);
    line([[0, -40], [34, 28], [-34, 28], [0, -40]]);
    ctx.beginPath(); ctx.arc(0, 0, 10, 0, Math.PI * 2); ctx.fill();
  }
  ctx.restore();
}

/** 一张完整的 320×440 法典卡：边框、纹样、图标、名称、费用和规则文本。 */
export function paintCard(canvas: HTMLCanvasElement, def: CardDef, disabled = false): void {
  canvas.width = 320; canvas.height = 440;
  const ctx = canvas.getContext('2d')!;
  const bg = ctx.createLinearGradient(0, 0, 320, 440);
  bg.addColorStop(0, '#17213d'); bg.addColorStop(0.52, INK); bg.addColorStop(1, '#070b18');
  ctx.fillStyle = bg; ctx.fillRect(0, 0, 320, 440);
  const aura = ctx.createRadialGradient(160, 205, 8, 160, 205, 150);
  aura.addColorStop(0, rgba(def.color, 0.21)); aura.addColorStop(1, rgba(def.color, 0));
  ctx.fillStyle = aura; ctx.fillRect(18, 68, 284, 282);
  ctx.strokeStyle = rgba(GOLD, 0.78); ctx.lineWidth = 3; ctx.strokeRect(7, 7, 306, 426);
  ctx.strokeStyle = rgba(def.color, 0.42); ctx.lineWidth = 1; ctx.strokeRect(14, 14, 292, 412);
  for (const [x, y, sx, sy] of [[20, 20, 1, 1], [300, 20, -1, 1], [20, 420, 1, -1], [300, 420, -1, -1]] as const) {
    ctx.save(); ctx.translate(x, y); ctx.scale(sx, sy); ctx.strokeStyle = GOLD; ctx.beginPath(); ctx.moveTo(0, 24); ctx.lineTo(0, 0); ctx.lineTo(24, 0); ctx.stroke(); ctx.restore();
  }
  ctx.save(); ctx.translate(160, 211); ctx.strokeStyle = rgba(def.color, 0.25); ctx.lineWidth = 1.5;
  for (const r of [86, 96]) { ctx.beginPath(); ctx.arc(0, 0, r, 0, Math.PI * 2); ctx.stroke(); }
  for (let i = 0; i < 12; i++) { ctx.rotate(Math.PI / 6); ctx.beginPath(); ctx.moveTo(0, -96); ctx.lineTo(0, -103); ctx.stroke(); }
  ctx.restore();
  sigil(ctx, def.sigil, def.color);
  ctx.textAlign = 'center'; ctx.fillStyle = rgba(def.color, 0.9); ctx.font = '600 15px system-ui, sans-serif'; ctx.fillText(def.school, 160, 45);
  ctx.fillStyle = '#fff3d5'; ctx.font = '700 34px "Microsoft YaHei", system-ui, sans-serif'; ctx.fillText(def.name, 160, 91);
  ctx.strokeStyle = rgba(GOLD, 0.35); ctx.beginPath(); ctx.moveTo(55, 111); ctx.lineTo(265, 111); ctx.stroke();
  ctx.textAlign = 'left'; ctx.fillStyle = '#d3deed'; ctx.font = '19px "Microsoft YaHei", system-ui, sans-serif'; wrapped(ctx, def.description, 35, 337, 250, 28);
  if (def.perfect) { ctx.fillStyle = GOLD; ctx.font = '14px "Microsoft YaHei", system-ui, sans-serif'; ctx.fillText('结印强化  ×1.5', 35, 407); }
  else { ctx.fillStyle = '#8294b5'; ctx.font = '14px system-ui, sans-serif'; ctx.fillText('修正牌 · 立即生效', 35, 407); }
  ctx.fillStyle = '#101a30'; ctx.strokeStyle = GOLD; ctx.lineWidth = 3; ctx.beginPath(); ctx.arc(38, 42, 26, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
  ctx.fillStyle = '#fff1c9'; ctx.textAlign = 'center'; ctx.font = '700 29px Georgia, serif'; ctx.fillText(String(def.cost), 38, 52);
  if (disabled) { ctx.fillStyle = 'rgba(3,6,14,.6)'; ctx.fillRect(0, 0, 320, 440); }
}

interface RunUICallbacks {
  onPlay: (index: number) => void;
  onReward: (index: number) => void;
  onRestart: () => void;
}

export class RunUI {
  private handSignature = '';
  private rewardSignature = '';
  private noticeUntil = 0;
  private journey: HTMLElement[] = [];
  private el(id: string): HTMLElement {
    const node = document.getElementById(id);
    if (!node) throw new Error('远征 UI 缺少 #' + id);
    return node;
  }

  constructor(private callbacks: RunUICallbacks) {
    const journey = this.el('run-journey');
    RUN_STAGES.forEach((stage, index) => {
      const node = document.createElement('span');
      node.className = 'run-node'; node.title = stage.name; node.textContent = index === 3 ? '精' : index === 4 ? '王' : String(index + 1);
      journey.appendChild(node); this.journey.push(node);
    });
    this.el('run-restart').addEventListener('click', callbacks.onRestart);
  }

  private cardButton(def: CardDef, index: number, disabled: boolean, reward: boolean): HTMLButtonElement {
    const button = document.createElement('button');
    button.type = 'button'; button.className = `run-card${def.element ? ' elemental' : ''}${disabled ? ' disabled' : ''}`;
    button.setAttribute('aria-label', `${def.name}，消耗 ${def.cost} 能量。${def.description}`);
    const canvas = document.createElement('canvas'); paintCard(canvas, def, disabled); button.appendChild(canvas);
    if (!reward) { const key = document.createElement('span'); key.className = 'run-hotkey'; key.textContent = String(index + 1); button.appendChild(key); }
    if (def.element && !reward) { const mark = document.createElement('span'); mark.className = 'run-perfect-mark'; mark.textContent = '可结印'; button.appendChild(mark); }
    button.addEventListener('click', () => reward ? this.callbacks.onReward(index) : this.callbacks.onPlay(index));
    return button;
  }

  notice(text: string, perfect = false, duration = 1500): void {
    const el = this.el('run-notice'); el.textContent = text; el.classList.toggle('perfect', perfect); el.classList.add('show');
    this.noticeUntil = performance.now() + duration;
  }

  render(run: RoguelikeRun, player: { x: number; z: number }): void {
    const hp = this.el('run-hp-fill'); hp.style.width = `${run.hp / run.maxHp * 100}%`;
    this.el('run-hp-text').textContent = `${Math.ceil(run.hp)} / ${run.maxHp}`;
    this.el('run-shield').textContent = run.shield > 0 ? `护盾 ${Math.ceil(run.shield)}` : '';
    this.el('run-stage-name').textContent = run.stage.name;
    this.el('run-stage-subtitle').textContent = run.stage.subtitle;
    this.journey.forEach((node, index) => {
      node.classList.toggle('done', index < run.stageIndex || run.phase === 'won');
      node.classList.toggle('current', index === run.stageIndex && run.phase !== 'won');
    });
    const pips = this.el('run-energy-pips');
    if (!pips.children.length) for (let i = 0; i < run.deck.maxEnergy; i++) pips.appendChild(document.createElement('i'));
    [...pips.children].forEach((pip, i) => (pip as HTMLElement).style.setProperty('--fill', `${Math.max(0, Math.min(1, run.deck.energy - i)) * 100}%`));
    this.el('run-energy-text').textContent = run.deck.energy.toFixed(1);
    this.el('run-piles').textContent = `牌库 ${run.deck.drawPile.length} · 弃牌 ${run.deck.discardPile.length}`;
    this.el('run-charge').textContent = run.deck.charge > 1 ? '蓄力 ×2' : run.echo > 0 ? `回响 ${run.echo}` : run.chainBonus ? '雷鸣已连锁' : '';

    const target = run.enemies.find((enemy) => enemy.kind === 'boss' && enemy.hp > 0) ?? run.nearestEnemy(player.x, player.z, 46);
    const targetBox = this.el('run-target');
    targetBox.classList.toggle('show', !!target && run.phase === 'battle');
    targetBox.classList.toggle('boss', target?.tier === 'boss');
    if (target) {
      this.el('run-target-name').textContent = target.name;
      this.el('run-target-hp').style.width = `${target.hp / target.maxHp * 100}%`;
      this.el('run-target-text').textContent = `${Math.ceil(target.hp)} / ${target.maxHp}`;
    }

    const handSig = `${run.deck.hand.join(',')}|${Math.floor(run.deck.energy * 4)}|${run.deck.charge}|${run.phase}`;
    if (handSig !== this.handSignature) {
      this.handSignature = handSig;
      const hand = this.el('run-hand'); hand.replaceChildren();
      run.deck.hand.forEach((id, index) => hand.appendChild(this.cardButton(CARDS[id], index, !run.deck.canPlay(index) || run.phase !== 'battle', false)));
    }
    const rewardOpen = run.phase === 'reward';
    this.el('run-reward').classList.toggle('open', rewardOpen);
    if (rewardOpen) {
      const signature = run.rewardOptions.join(',');
      if (signature !== this.rewardSignature) {
        this.rewardSignature = signature;
        const cards = this.el('run-reward-cards'); cards.replaceChildren();
        run.rewardOptions.forEach((id, index) => cards.appendChild(this.cardButton(CARDS[id], index, false, true)));
      }
    } else this.rewardSignature = '';
    const ended = run.phase === 'won' || run.phase === 'lost';
    this.el('run-end').classList.toggle('open', ended);
    if (ended) {
      this.el('run-end-kicker').textContent = run.phase === 'won' ? '五印归一 · 城市重见星野' : `远征止步 · ${run.stage.name}`;
      this.el('run-end-title').textContent = run.phase === 'won' ? '破晓之前，你完成了结印' : '印阵熄灭了';
      this.el('run-end-stats').textContent = `抵达 ${run.stageIndex + 1} / ${RUN_STAGES.length} · 出牌 ${run.totalCasts} · 完美结印 ${run.perfectCasts} · 牌组 ${run.deck.master.length}`;
    }
    if (this.noticeUntil && performance.now() >= this.noticeUntil) { this.el('run-notice').classList.remove('show'); this.noticeUntil = 0; }
  }
}
