/**
 * spellcraft：新手引导用的示意图（全部内联 SVG，无外部图片文件）。
 * 统一 viewBox，由 CSS 控制 max-width:100% 缩放，小屏不裁切。
 */

/** 摄像头摆放：正对摄像头、手掌朝屏幕、距离 40–80cm、避免逆光。 */
export function cameraPlacementSVG(): string {
  return `<svg viewBox="0 0 320 170" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
    <!-- 摄像头/手机 -->
    <rect x="120" y="14" width="80" height="54" rx="7"/>
    <circle cx="160" cy="30" r="4" fill="currentColor" stroke="none"/>
    <line x1="160" y1="68" x2="160" y2="82"/>
    <!-- 手掌朝屏幕（正面） -->
    <g transform="translate(160 118)">
      <path d="M-26 22 V-6 q-3 -20 6 -22 q5 12 0 22"/>
      <path d="M-12 20 V-18 q0 -14 8 -14 q8 0 8 14 V20"/>
      <path d="M4 20 V-16 q0 -13 7 -13 q7 0 7 13 V20"/>
      <path d="M18 20 V-10 q0 -11 6 -11 q6 0 6 11 V22"/>
      <path d="M-26 22 q26 14 50 0"/>
    </g>
    <!-- 距离标注 -->
    <path d="M44 120 h-18" stroke-dasharray="3 3"/>
    <path d="M276 120 h18" stroke-dasharray="3 3"/>
    <text x="28" y="124" font-size="11" fill="currentColor" stroke="none">40</text>
    <text x="282" y="124" font-size="11" fill="currentColor" stroke="none">80cm</text>
    <!-- 逆光：左侧太阳被划掉 -->
    <circle cx="34" cy="56" r="12"/>
    <line x1="22" y1="44" x2="46" y2="68"/>
    <text x="20" y="86" font-size="10" fill="currentColor" stroke="none">避免逆光</text>
    <text x="120" y="10" font-size="10" fill="currentColor" stroke="none">前置摄像头</text>
  </svg>`;
}

/** PC 操作：WASD 键盘区 + 鼠标 + 摄像头小窗位置。 */
export function pcControlsSVG(): string {
  return `<svg viewBox="0 0 320 170" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
    <!-- 键盘 WASD 区块 -->
    <rect x="26" y="56" width="120" height="84" rx="8"/>
    <g font-size="11" fill="currentColor" stroke="none" text-anchor="middle">
      <rect x="62" y="66" width="24" height="20" rx="3" stroke="currentColor"/><text x="74" y="80">W</text>
      <rect x="34" y="92" width="24" height="20" rx="3" stroke="currentColor"/><text x="46" y="106">A</text>
      <rect x="62" y="92" width="24" height="20" rx="3" stroke="currentColor"/><text x="74" y="106">S</text>
      <rect x="90" y="92" width="24" height="20" rx="3" stroke="currentColor"/><text x="102" y="106">D</text>
      <rect x="118" y="92" width="22" height="40" rx="3" stroke="currentColor"/><text x="129" y="116" font-size="9">Shift</text>
    </g>
    <!-- 鼠标 -->
    <path d="M210 70 q0 -26 20 -26 q20 0 20 26 v24 q0 18 -20 18 q-20 0 -20 -18 z"/>
    <line x1="230" y1="56" x2="230" y2="86"/>
    <path d="M230 62 q4 4 10 2"/>
    <!-- 摄像头小窗（右上角） -->
    <rect x="252" y="14" width="54" height="40" rx="4" stroke-dasharray="3 3"/>
    <circle cx="279" cy="34" r="9"/>
    <path d="M279 25 v4 M279 39 v4 M270 34 h4 M284 34 h4" stroke-width="1.2"/>
    <text x="238" y="148" font-size="10" fill="currentColor" stroke="none">鼠标转头 · 点击锁定</text>
    <text x="40" y="152" font-size="10" fill="currentColor" stroke="none">WASD 移动 / Shift 加速</text>
  </svg>`;
}

/** 支架模式：手机横放支架 + 键盘 + 屏幕拖动转头。 */
export function standControlsSVG(): string {
  return `<svg viewBox="0 0 320 170" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
    <!-- 支架上的手机（横放） -->
    <path d="M108 30 h104 a6 6 0 0 1 6 6 v40 a6 6 0 0 1 -6 6 h-104 a6 6 0 0 1 -6 -6 v-40 a6 6 0 0 1 6 -6 z"/>
    <line x1="108" y1="82" x2="96" y2="110"/>
    <line x1="212" y1="82" x2="224" y2="110"/>
    <line x1="92" y1="112" x2="228" y2="112"/>
    <circle cx="160" cy="53" r="6"/>
    <!-- 屏幕上拖动转头的箭头 -->
    <path d="M124 64 q20 -10 40 0" marker-end="url(#arr)"/>
    <defs><marker id="arr" markerWidth="6" markerHeight="6" refX="5" refY="3" orient="auto"><path d="M0 0 L6 3 L0 6 z" fill="currentColor"/></marker></defs>
    <!-- 键盘 -->
    <rect x="36" y="124" width="92" height="30" rx="4"/>
    <g stroke-width="1">
      <line x1="50" y1="124" x2="50" y2="154"/><line x1="66" y1="124" x2="66" y2="154"/>
      <line x1="82" y1="124" x2="82" y2="154"/><line x1="98" y1="124" x2="98" y2="154"/>
      <line x1="114" y1="124" x2="114" y2="154"/>
    </g>
    <text x="82" y="143" font-size="9" fill="currentColor" stroke="none" text-anchor="middle">WASD</text>
    <text x="210" y="134" font-size="10" fill="currentColor" stroke="none">单指拖动转头</text>
    <text x="36" y="120" font-size="10" fill="currentColor" stroke="none">OTG / 蓝牙键盘</text>
  </svg>`;
}

/** 触屏模式：左半屏摇杆 + 右半屏拖动 + 底部咒式按钮栏。 */
export function touchControlsSVG(): string {
  return `<svg viewBox="0 0 320 170" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
    <!-- 手机外框 -->
    <rect x="110" y="10" width="100" height="150" rx="10"/>
    <!-- 左半屏摇杆区 -->
    <line x1="160" y1="14" x2="160" y2="156" stroke-dasharray="3 3" opacity="0.5"/>
    <circle cx="135" cy="95" r="22"/>
    <circle cx="135" cy="95" r="9" fill="currentColor" stroke="none"/>
    <path d="M135 78 v-10 M118 95 h-10 M152 95 h10 M135 112 v10" stroke-width="1.2"/>
    <!-- 右半屏拖动箭头 -->
    <path d="M178 72 q14 -8 28 0" stroke-width="1.4"/>
    <path d="M178 112 q14 8 28 0" stroke-width="1.4"/>
    <!-- 底部咒式按钮栏 -->
    <g transform="translate(118 138)">
      <rect x="0" y="0" width="14" height="12" rx="2"/><rect x="18" y="0" width="14" height="12" rx="2"/>
      <rect x="36" y="0" width="14" height="12" rx="2"/><rect x="54" y="0" width="14" height="12" rx="2"/>
      <rect x="72" y="0" width="14" height="12" rx="2"/><rect x="90" y="0" width="14" height="12" rx="2"/>
    </g>
    <text x="60" y="92" font-size="10" fill="currentColor" stroke="none">左摇杆移动</text>
    <text x="226" y="60" font-size="10" fill="currentColor" stroke="none">右拖动转头</text>
    <text x="160" y="172" font-size="10" fill="currentColor" stroke="none" text-anchor="middle">底部咒式按钮</text>
  </svg>`;
}
