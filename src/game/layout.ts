import type { ToppingId } from './types';
import { TOPPINGS } from './orders';

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

// Kích thước chuẩn tối thiểu cho thao tác chạm trên điện thoại (>= 44x44px)
export const MOBILE_MIN_TAP = 44;
export const MOBILE_TRAY_H = 56;
export const MOBILE_PRIMARY_H = 54;
export const MOBILE_UNDO_SIZE = 48;
export const MOBILE_STEP_BAR_H = 30;
export const MOBILE_SIDE_PAD = 12;

export interface PrepLayout {
  width: number;
  mobileHubBottom: number;
  isCompact: boolean;
  isPhonePortrait: boolean;
  isTablet: boolean;
  isHubLandscape: boolean;
  height: number;
  counterY: number;
  customerX: number;
  customerY: number;
  customerScale: number;
  bubbleRect: Rect;
  stepBarRect?: Rect;
  waitingZoneRect?: Rect;
  boardCenterX: number;
  boardCenterY: number;
  boardRadius: number;
  cuonCutBoardRect: Rect;
  matRect: Rect;
  rollRect: Rect;
  bowlCenterX: number;
  bowlCenterY: number;
  bowlRadius: number;
  trayRects: Record<ToppingId, Rect>;
  primaryBtn: Rect;
  secondaryBtn: Rect;
  limeHoldRect: Rect;
  chiliHoldRect: Rect;
  limeBarRect: Rect;
  chiliBarRect: Rect;
  shakeBtn: Rect;
  rollBtn: Rect;
}

export interface RaidLayout {
  width: number;
  height: number;
  roadX: number;
  roadW: number;
  laneCount: number;
  laneW: number;
  cartY: number;
  cartW: number;
  cartH: number;
  boostBtn: Rect;
}

export function pointInRect(px: number, py: number, r: Rect): boolean {
  return px >= r.x && px <= r.x + r.w && py >= r.y && py <= r.y + r.h;
}

export function getActiveCustomerRect(layout: PrepLayout): Rect {
  const s = layout.customerScale || 1;
  return {
    x: layout.customerX - 48 * s,
    y: layout.customerY - 115 * s,
    w: 96 * s,
    h: 118 * s,
  };
}

export function getWaitingCustomerRects(layout: PrepLayout, count: number): Rect[] {
  const rects: Rect[] = [];
  if (layout.waitingZoneRect) {
    const wz = layout.waitingZoneRect;
    for (let i = 0; i < count; i++) {
      rects.push({
        x: wz.x + i * 54,
        y: wz.y,
        w: 50,
        h: wz.h,
      });
    }
    return rects;
  }
  const maxSceneW = Math.max(1, Math.min(layout.width - (layout.isCompact ? 12 : 36), 1140));
  const sceneRight = (layout.width + maxSceneW) * 0.5;
  for (let i = 0; i < count; i++) {
    const wx = Math.min(sceneRight - 72, layout.bubbleRect.x + layout.bubbleRect.w + 46 + i * 72);
    rects.push({
      x: wx - 30,
      y: layout.counterY - 96,
      w: 60,
      h: 92,
    });
  }
  return rects;
}

export function getAppeaseActiveRect(layout: PrepLayout): Rect {
  return {
    x: Math.max(10, layout.customerX - 66),
    y: layout.counterY + 4,
    w: 132,
    h: layout.isCompact ? 44 : 30,
  };
}

export function getAppeaseWaitingRect(waitingRect: Rect): Rect {
  return {
    x: waitingRect.x - 12,
    y: waitingRect.y - 30,
    w: 84,
    h: 26,
  };
}

export function getLandladyRect(x: number, y: number): Rect {
  return {
    x: x - 44,
    y: y - 105,
    w: 88,
    h: 108,
  };
}

export function getLotterySellerRect(x: number, y: number): Rect {
  return {
    x: x - 42,
    y: y - 102,
    w: 84,
    h: 104,
  };
}

/**
 * Vị trí Cột Điện (nút Vay Nóng trên canvas):
 * - Điện thoại dọc: thu gọn sát mép trái (x: 4, w: 32) để KHÔNG đè lên mặt khách hàng.
 * - Tablet / Laptop: đặt gọn ở mép trái khung cảnh.
 */
export function getElectricPoleRect(layout: PrepLayout): Rect {
  if (layout.isPhonePortrait) {
    const poleW = layout.width < 320 ? 26 : 30;
    const topY = Math.max(layout.mobileHubBottom + 4, layout.counterY - 122);
    return {
      x: 4,
      y: topY,
      w: poleW,
      h: Math.max(76, layout.counterY - topY - 4),
    };
  }
  const maxSceneW = Math.max(1, Math.min(layout.width - (layout.isCompact ? 12 : 36), 1140));
  const sceneLeft = (layout.width - maxSceneW) * 0.5;
  const poleW = layout.width >= 900 ? 60 : 46;
  const topY = layout.isCompact
    ? Math.max(layout.mobileHubBottom + 4, layout.counterY - 132)
    : Math.max(layout.mobileHubBottom > 0 ? layout.mobileHubBottom + 6 : 64, layout.counterY - 190);
  return {
    x: Math.max(8, sceneLeft + 8),
    y: topY,
    w: poleW,
    h: Math.max(80, layout.counterY - topY - 4),
  };
}

export interface FlowRhythmLayout {
  container: Rect;
  trackerRect: Rect;
  lanes: Rect[];
  padRects: Rect[];
  hitY: number;
}

export function getFlowLaneRects(layout: PrepLayout): FlowRhythmLayout {
  const cw = Math.min(560, layout.width - 24);
  const topY = layout.counterY + 46;
  const ch = Math.max(230, layout.height - topY - 14);
  const cx = layout.width * 0.5 - cw * 0.5;
  const padH = 54;
  const hitY = topY + ch - padH - 16;
  const trackerRect: Rect = {
    x: cx + 16,
    y: topY + 38,
    w: cw - 32,
    h: 30,
  };
  const laneTopY = trackerRect.y + trackerRect.h + 10;
  const laneGap = 10;
  const laneW = (cw - 36 - laneGap * 3) / 4;
  const lanes: Rect[] = [];
  const padRects: Rect[] = [];
  for (let i = 0; i < 4; i++) {
    const lx = cx + 18 + i * (laneW + laneGap);
    lanes.push({ x: lx, y: laneTopY, w: laneW, h: topY + ch - laneTopY - 14 });
    padRects.push({ x: lx, y: hitY - 22, w: laneW, h: padH });
  }
  return {
    container: { x: cx, y: topY, w: cw, h: ch },
    trackerRect,
    lanes,
    padRects,
    hitY,
  };
}

export function readSafeAreaInsets(): { top: number; right: number; bottom: number; left: number } {
  if (typeof window === 'undefined' || typeof document === 'undefined') {
    return { top: 0, right: 0, bottom: 0, left: 0 };
  }
  const cs = getComputedStyle(document.documentElement);
  const parsePx = (v: string): number => {
    const n = parseFloat(v);
    return Number.isFinite(n) ? n : 0;
  };
  return {
    top: parsePx(cs.getPropertyValue('--sat')),
    right: parsePx(cs.getPropertyValue('--sar')),
    bottom: parsePx(cs.getPropertyValue('--sab')),
    left: parsePx(cs.getPropertyValue('--sal')),
  };
}

export function getQteArrowRects(w: number, h: number): Rect[] {
  const isNarrow = w < 420;
  const boxSize = isNarrow ? 48 : 54;
  const gap = isNarrow ? 10 : 14;
  const totalW = boxSize * 4 + gap * 3;
  const startX = w * 0.5 - totalW * 0.5;
  const y = h * 0.5 - 10;
  return [0, 1, 2, 3].map((i) => ({
    x: startX + i * (boxSize + gap),
    y,
    w: boxSize,
    h: boxSize,
  }));
}

/** Chiều cao cơ bản của Mobile HUD rút gọn (Hàng 1 ~48px + thanh phụ mỏng) */
export function getMobileHubBaseHeight(w: number, h: number): number {
  const width = Math.max(1, w);
  const height = Math.max(1, h);
  if (height < width && height <= 520) return 52;
  if (width <= 360) return 80;
  return 84;
}

/** Lấy biên dưới thực tế của HTML HUD đang hiển thị trên canvas. */
export function getReservedHubBottom(fallbackBottom: number, measuredBottom: number | null, gap = 8): number {
  if (measuredBottom === null || !Number.isFinite(measuredBottom) || measuredBottom <= 0) {
    return fallbackBottom;
  }
  return measuredBottom + Math.max(0, gap);
}

function readVisibleGameHubBottom(): number | null {
  if (typeof document === 'undefined') return null;
  const canvas = document.querySelector('canvas');
  const canvasTop = canvas?.getBoundingClientRect().top ?? 0;
  const overlays = document.querySelectorAll<HTMLElement>('[data-game-hud="true"], .mobile-game-hub');
  let bottom = 0;
  overlays.forEach((overlay) => {
    const style = window.getComputedStyle(overlay);
    if (style.display === 'none' || style.visibility === 'hidden') return;
    const rect = overlay.getBoundingClientRect();
    if (rect.width > 0 && rect.height > 0) {
      bottom = Math.max(bottom, rect.bottom - canvasTop);
    }
  });
  return bottom > 0 ? bottom : null;
}

/**
 * Tính toán bố cục màn hình chế biến theo 3 điểm ngắt chuẩn:
 * - Điện thoại dọc: width <= 600px (khu vực khách >= 35% chiều cao, nút >= 44x44px)
 * - Máy tính bảng: 601px - 1024px
 * - Laptop / Màn hình lớn: > 1024px (canh giữa khung làm việc tối đa 1140px)
 * - Điện thoại xoay ngang thấp: height <= 520px (chia 2 cột khay - tô)
 */
export function computePrepLayout(w: number, h: number): PrepLayout {
  const insets = readSafeAreaInsets();
  const width = Math.max(1, w);
  const height = Math.max(1, h);

  const isShortLandscape = height < width && height <= 520;
  const isPhonePortrait = width <= 600 && !isShortLandscape;
  const isTablet = width > 600 && width <= 1024 && !isShortLandscape;
  const isHubLandscape = width > height && !isShortLandscape && width <= 1024;
  const isCompact = isPhonePortrait || isShortLandscape;
  const isTinyPortrait = isPhonePortrait && height <= 540;

  const estimatedMobileHubBottom = isCompact
    ? getMobileHubBaseHeight(width, height) + Math.max(6, insets.top) + 4
    : 0;
  const measuredHubBottom = readVisibleGameHubBottom();
  const fallbackHubBottom = isCompact
    ? estimatedMobileHubBottom
    : isTablet || isHubLandscape
      ? Math.max(112, insets.top + 108)
      : Math.max(82, insets.top + 78);
  const safeTop = getReservedHubBottom(fallbackHubBottom, measuredHubBottom, 8);
  const mobileHubBottom = isCompact ? safeTop : 0;
  const safeBottom = Math.max(8, insets.bottom + 6);

  // Khu vực khách hàng trên điện thoại dọc luôn >= 35% chiều cao màn hình
  const counterY = isShortLandscape
    ? Math.min(height * 0.44, safeTop + 92)
    : isPhonePortrait
      ? Math.max(safeTop + Math.max(124, Math.round(height * 0.24)), Math.round(height * 0.37))
      : isTablet
        ? Math.max(safeTop + 150, Math.round(height * 0.36))
        : Math.max(safeTop + 155, Math.min(height * 0.37, 290));

  const maxSceneW = Math.max(1, Math.min(width - (isCompact ? 12 : 36), 1140));
  const sceneLeft = (width - maxSceneW) * 0.5;

  // Đặt khách cách biệt hoàn toàn với Cột Điện (pole bên trái) để không bị che mặt
  const customerScale = isPhonePortrait ? (width <= 375 ? 0.74 : 0.8) : isShortLandscape ? 0.72 : 1;
  const customerX = isPhonePortrait
    ? width < 320
      ? 68
      : Math.max(76, Math.min(88, Math.round(width * 0.2)))
    : isShortLandscape
      ? Math.max(62, Math.min(88, Math.round(width * 0.11)))
      : sceneLeft + Math.min(148, maxSceneW * 0.16);
  const customerY = isPhonePortrait ? counterY - 22 : counterY - 6;

  // Bong bóng đơn hàng nằm bên phải khách, tuyệt đối không che mặt khách
  const bubbleX = isPhonePortrait
    ? Math.round(customerX + Math.ceil(48 * customerScale) + 4)
    : isShortLandscape
      ? Math.round(customerX + 46)
      : Math.round(customerX + 92);
  const queueReserve = width >= 960 ? 220 : isCompact ? 8 : 130;
  const bubbleW = isPhonePortrait
    ? Math.max(1, width - bubbleX - 8 - insets.right)
    : isShortLandscape
      ? Math.max(160, Math.min(width - bubbleX - 10 - insets.right, width * 0.54))
      : Math.max(240, Math.min(540, sceneLeft + maxSceneW - bubbleX - queueReserve));
  const bubbleY = safeTop + 4;
  const availableBubbleH = Math.max(76, counterY - bubbleY - 8);
  const bubbleH = isCompact ? availableBubbleH : Math.min(188, availableBubbleH);

  const workTop = counterY + 12;
  const btnH = isShortLandscape ? 44 : isCompact ? MOBILE_PRIMARY_H : 50;
  const btnY = Math.max(workTop + 60, height - safeBottom - btnH - 6);
  const workH = Math.max(1, btnY - workTop);

  const boardTop = workTop + (isCompact ? 8 : 24);
  const boardBottom = btnY - (isCompact ? 10 : 22);
  const boardSlotH = Math.max(1, boardBottom - boardTop);
  const boardRadius = isCompact
    ? Math.max(1, Math.min(126, (width - 28) / 2.6, boardSlotH / 2.08))
    : Math.max(1, Math.min(146, boardSlotH / 2.08, maxSceneW * 0.18));
  const boardCenterX = width * 0.5;
  const boardCenterY = boardTop + boardSlotH * 0.5;

  const bowlCenterX = isShortLandscape ? Math.min(148, width * 0.22) : width * 0.5;
  const bowlRadius = isTinyPortrait
    ? Math.max(20, Math.min(44, Math.min(workH * 0.2, (width - 32) * 0.16)))
    : isShortLandscape
      ? Math.max(22, Math.min(42, Math.min(workH * 0.25, (width - 32) * 0.14)))
      : isCompact
        ? Math.max(42, Math.min(86, Math.min(workH * 0.2, (width - 32) * 0.22)))
        : Math.max(66, Math.min(126, Math.min(workH * 0.3, maxSceneW * 0.16)));
  const bowlCenterY = isTinyPortrait
    ? workTop + Math.min(18, workH * 0.14)
    : isShortLandscape
      ? workTop + workH * 0.48
      : isCompact
        ? Math.min(boardTop + bowlRadius + 12, workTop + Math.min(workH * 0.25, 118))
        : workTop + workH * 0.43;

  const matW = isShortLandscape
    ? Math.min(170, Math.max(120, bowlRadius * 3.2))
    : isCompact
      ? Math.max(1, Math.min(width - 24, 280))
      : Math.min(340, bowlRadius * 2.55);
  const matH = isShortLandscape
    ? Math.min(116, Math.max(58, workH * 0.78))
    : isCompact
      ? Math.min(132, workH * 0.28)
      : Math.min(230, workH * 0.56);
  const matRect: Rect = {
    x: bowlCenterX - matW * 0.5,
    y: bowlCenterY - matH * 0.5,
    w: matW,
    h: matH,
  };

  const rollW = isCompact ? Math.max(1, Math.min(width - 24, 300)) : Math.min(390, maxSceneW * 0.54);
  const rollH = isCompact ? 64 : 82;
  const rollRect: Rect = {
    x: boardCenterX - rollW * 0.5,
    y: boardCenterY - rollH * 0.5,
    w: rollW,
    h: rollH,
  };
  const cuonBoardW = isCompact
    ? Math.min(width - 24, Math.max(rollW + 84, boardRadius * 2.85))
    : Math.max(rollW + 84, boardRadius * 2.85);
  const cuonCutBoardRect: Rect = {
    x: (width - cuonBoardW) * 0.5,
    y: boardCenterY - (boardRadius * 2.05) * 0.5,
    w: cuonBoardW,
    h: boardRadius * 2.05,
  };

  // Sắp xếp khay topping: Laptop/Tablet đặt đối xứng 2 bên tô/mành tre; điện thoại ngang chia 2 cột
  const trayRects = {} as Record<ToppingId, Rect>;
  if (isShortLandscape) {
    const cols = 4;
    const gapX = 5;
    const gapY = 4;
    const sidePad = Math.max(bowlCenterX + bowlRadius + 14, matRect.x + matRect.w + 10, insets.left + 8);
    const rightPad = Math.max(8, insets.right + 6);
    const trayW = Math.max(1, Math.floor((width - sidePad - rightPad - gapX * (cols - 1)) / cols));
    const trayStartY = workTop + 2;
    const trayH = Math.max(28, Math.min(44, (btnY - trayStartY - gapY - 8) / 2));
    TOPPINGS.forEach((t, idx) => {
      const col = idx % cols;
      const row = Math.floor(idx / cols);
      trayRects[t.id] = {
        x: sidePad + col * (trayW + gapX),
        y: trayStartY + row * (trayH + gapY),
        w: trayW,
        h: trayH,
      };
    });
  } else if (!isPhonePortrait) {
    const trayW = Math.max(104, Math.min(188, (maxSceneW - Math.max(bowlRadius * 2, matW) - 80) * 0.48));
    const trayH = Math.max(46, Math.min(64, (workH - 80) / 4.4));
    const trayGapY = 8;
    const totalTrayH = trayH * 4 + trayGapY * 3;
    const trayStartY = Math.max(workTop + 36, bowlCenterY - totalTrayH * 0.5 - 6);
    const leftTrayX = Math.max(sceneLeft + 8, bowlCenterX - Math.max(bowlRadius, matW * 0.5) - 22 - trayW);
    const rightTrayX = Math.min(sceneLeft + maxSceneW - trayW - 8, bowlCenterX + Math.max(bowlRadius, matW * 0.5) + 22);
    TOPPINGS.forEach((t, idx) => {
      const isLeft = idx < 4;
      const row = idx % 4;
      trayRects[t.id] = {
        x: isLeft ? leftTrayX : rightTrayX,
        y: trayStartY + row * (trayH + trayGapY),
        w: trayW,
        h: trayH,
      };
    });
  }

  const gapBtns = isCompact ? 8 : 16;
  const availableBtnW = Math.max(1, width - (isCompact ? 24 : 48) - gapBtns);
  const secW = isCompact ? Math.min(116, availableBtnW * 0.34) : 136;
  const btnW = isCompact
    ? Math.max(1, Math.min(256, availableBtnW - secW))
    : Math.min(264, maxSceneW * 0.36);
  const totalBtnsW = secW + gapBtns + btnW;
  const secondaryBtn: Rect = {
    x: isCompact ? (width - totalBtnsW) * 0.5 : width * 0.5 - btnW * 0.5 + 72 - 152,
    y: btnY,
    w: secW,
    h: btnH,
  };
  const primaryBtn: Rect = {
    x: isCompact ? secondaryBtn.x + secW + gapBtns : width * 0.5 - btnW * 0.5 + 72,
    y: btnY,
    w: btnW,
    h: btnH,
  };

  const limeHoldW = isCompact ? Math.min(126, Math.floor(width * 0.34)) : 150;
  const gapHold = isCompact ? 8 : 18;
  const barW = isCompact ? Math.max(1, width - limeHoldW - gapHold - 24) : Math.min(350, maxSceneW * 0.48);
  const barH = isShortLandscape ? 16 : 26;
  const holdH = isShortLandscape ? 32 : 58;
  const seasonGap = isShortLandscape ? 6 : 16;
  const seasonStartY = isShortLandscape ? workTop + 4 : bowlCenterY - 56;
  const seasonLeftX = width * 0.5 - (limeHoldW + gapHold + barW) * 0.5;
  const limeHoldRect: Rect = { x: seasonLeftX, y: seasonStartY, w: limeHoldW, h: holdH };
  const limeBarRect: Rect = { x: seasonLeftX + limeHoldW + gapHold, y: seasonStartY + (holdH - barH) * 0.5, w: barW, h: barH };
  const chiliHoldRect: Rect = { x: seasonLeftX, y: seasonStartY + holdH + seasonGap, w: limeHoldW, h: holdH };
  const chiliBarRect: Rect = { x: seasonLeftX + limeHoldW + gapHold, y: seasonStartY + holdH + seasonGap + (holdH - barH) * 0.5, w: barW, h: barH };

  const shakeBtnW = isCompact ? Math.max(1, Math.min(264, width - 24)) : 276;
  const shakeBtn: Rect = { x: (width - shakeBtnW) * 0.5, y: btnY - 56, w: shakeBtnW, h: 48 };
  const rollBtnW = isCompact ? Math.max(1, Math.min(250, width - 24)) : 260;
  const rollBtn: Rect = { x: (width - rollBtnW) * 0.5, y: btnY, w: rollBtnW, h: 48 };

  // Bố cục riêng cho Điện thoại dọc (<= 600px):
  // - Thanh bước 1/4 gọn bên dưới quầy
  // - Khay topping >= 48x48px bấm bằng ngón tay cái
  // - Nút chính & hoàn tác luôn hiển thị rõ dưới cùng, không bao giờ cắt chữ
  if (isPhonePortrait) {
    const portraitBtnH = MOBILE_PRIMARY_H;
    const portraitBtnY = Math.max(counterY + MOBILE_STEP_BAR_H + 14, height - safeBottom - portraitBtnH - 6);
    const stepBarRect: Rect = {
      x: MOBILE_SIDE_PAD,
      y: counterY + 6,
      w: Math.max(1, width - MOBILE_SIDE_PAD * 2),
      h: MOBILE_STEP_BAR_H,
    };

    const portraitBubbleW = Math.max(1, width - bubbleX - 8 - insets.right);
    const portraitBubbleH = Math.max(82, counterY - bubbleY - 26);
    const waitingZoneRect: Rect = {
      x: bubbleX,
      y: bubbleY + portraitBubbleH + 2,
      w: portraitBubbleW,
      h: Math.max(20, counterY - (bubbleY + portraitBubbleH) - 2),
    };

    const portraitSecSize = MOBILE_UNDO_SIZE;
    const portraitSecBtn: Rect = {
      x: MOBILE_SIDE_PAD,
      y: portraitBtnY + (portraitBtnH - portraitSecSize) * 0.5,
      w: portraitSecSize,
      h: portraitSecSize,
    };
    const portraitPrimBtn: Rect = {
      x: MOBILE_SIDE_PAD + portraitSecSize + 8,
      y: portraitBtnY,
      w: Math.max(1, width - 2 * MOBILE_SIDE_PAD - portraitSecSize - 8),
      h: portraitBtnH,
    };

    const portraitTrayRects = {} as Record<ToppingId, Rect>;
    const cols = 4;
    const gapX = 6;
    const gapY = height <= 660 ? 5 : 6;
    const sidePad = Math.max(MOBILE_SIDE_PAD, insets.left + 6);
    const portraitTrayW = Math.max(44, Math.floor((width - sidePad * 2 - gapX * (cols - 1)) / cols));
    const maxAvailTrayH = Math.floor((portraitBtnY - (stepBarRect.y + stepBarRect.h + 18) - gapY - 8) / 2);
    const portraitTrayH = Math.max(46, Math.min(MOBILE_TRAY_H, maxAvailTrayH));
    const gridStartY = portraitBtnY - 8 - (portraitTrayH * 2 + gapY);
    TOPPINGS.forEach((t, idx) => {
      const col = idx % cols;
      const row = Math.floor(idx / cols);
      portraitTrayRects[t.id] = {
        x: sidePad + col * (portraitTrayW + gapX),
        y: gridStartY + row * (portraitTrayH + gapY),
        w: portraitTrayW,
        h: portraitTrayH,
      };
    });

    const pBoardTop = stepBarRect.y + stepBarRect.h + 6;
    const pBoardBottom = Math.max(pBoardTop + 24, gridStartY - 8);
    const pBoardSlotH = Math.max(24, pBoardBottom - pBoardTop);
    const pBoardRadius = Math.max(1, Math.min(126, (width - 28) / 2.6, pBoardSlotH / 2.08));
    const pBoardCenterX = width * 0.5;
    const pBoardCenterY = pBoardTop + pBoardSlotH * 0.5;
    const pBowlCenterX = width * 0.5;
    const pBowlCenterY = pBoardCenterY;
    const pBowlRadius = Math.max(22, Math.min(86, pBoardSlotH * 0.44, (width - 32) * 0.22));

    const pMatW = Math.max(1, Math.min(width - 24, 280));
    const pMatH = Math.max(40, Math.min(136, pBoardSlotH - 4));
    const pMatRect: Rect = {
      x: pBowlCenterX - pMatW * 0.5,
      y: pBowlCenterY - pMatH * 0.5,
      w: pMatW,
      h: pMatH,
    };

    const pRollW = Math.max(1, Math.min(width - 36, 300));
    const pRollH = Math.max(36, Math.min(64, pBoardSlotH - 10));
    const pRollRect: Rect = {
      x: pBoardCenterX - pRollW * 0.5,
      y: pBoardCenterY - pRollH * 0.5,
      w: pRollW,
      h: pRollH,
    };
    const pCuonBoardW = Math.min(width - 24, Math.max(pRollW + 32, pBoardRadius * 2.85));
    const pCuonCutBoardRect: Rect = {
      x: (width - pCuonBoardW) * 0.5,
      y: pBoardCenterY - (pBoardRadius * 2.05) * 0.5,
      w: pCuonBoardW,
      h: pBoardRadius * 2.05,
    };

    const seasonStartY2 = stepBarRect.y + stepBarRect.h + 8;
    const availSeasonH = Math.max(60, portraitBtnY - 8 - seasonStartY2);
    const seasonHoldW = Math.max(1, width - MOBILE_SIDE_PAD * 2);
    const canFullSeason = availSeasonH >= 188;
    const sBarGap = canFullSeason ? 5 : 3;
    const sGroupGap = canFullSeason ? 10 : 6;
    const sBarH = canFullSeason
      ? 24
      : Math.max(16, Math.floor((availSeasonH - sBarGap * 2 - sGroupGap) * 0.24));
    const sHoldH = canFullSeason
      ? 56
      : Math.max(44, Math.floor((availSeasonH - sBarGap * 2 - sGroupGap - sBarH * 2) * 0.5));

    const pLimeHoldRect: Rect = { x: MOBILE_SIDE_PAD, y: seasonStartY2, w: seasonHoldW, h: sHoldH };
    const pLimeBarRect: Rect = { x: MOBILE_SIDE_PAD, y: seasonStartY2 + sHoldH + sBarGap, w: seasonHoldW, h: sBarH };
    const pChiliHoldY = pLimeBarRect.y + sBarH + sGroupGap;
    const pChiliHoldRect: Rect = { x: MOBILE_SIDE_PAD, y: pChiliHoldY, w: seasonHoldW, h: sHoldH };
    const pChiliBarRect: Rect = { x: MOBILE_SIDE_PAD, y: pChiliHoldY + sHoldH + sBarGap, w: seasonHoldW, h: sBarH };

    const pShakeBtnW = Math.max(1, width - MOBILE_SIDE_PAD * 2);
    const pShakeBtn: Rect = { x: MOBILE_SIDE_PAD, y: portraitBtnY - 56, w: pShakeBtnW, h: 48 };
    const pRollBtn: Rect = { x: MOBILE_SIDE_PAD, y: portraitBtnY, w: Math.max(1, width - MOBILE_SIDE_PAD * 2), h: MOBILE_PRIMARY_H };

    return {
      width,
      height,
      mobileHubBottom,
      isCompact,
      isPhonePortrait,
      isTablet,
      isHubLandscape,
      counterY,
      customerX,
      customerY,
      customerScale,
      bubbleRect: { x: bubbleX, y: bubbleY, w: portraitBubbleW, h: portraitBubbleH },
      stepBarRect,
      waitingZoneRect,
      boardCenterX: pBoardCenterX,
      boardCenterY: pBoardCenterY,
      boardRadius: pBoardRadius,
      cuonCutBoardRect: pCuonCutBoardRect,
      matRect: pMatRect,
      rollRect: pRollRect,
      bowlCenterX: pBowlCenterX,
      bowlCenterY: pBowlCenterY,
      bowlRadius: pBowlRadius,
      trayRects: portraitTrayRects,
      primaryBtn: portraitPrimBtn,
      secondaryBtn: portraitSecBtn,
      limeHoldRect: pLimeHoldRect,
      chiliHoldRect: pChiliHoldRect,
      limeBarRect: pLimeBarRect,
      chiliBarRect: pChiliBarRect,
      shakeBtn: pShakeBtn,
      rollBtn: pRollBtn,
    };
  }

  return {
    width,
    height,
    mobileHubBottom,
    isCompact,
    isPhonePortrait,
    isTablet,
    isHubLandscape,
    counterY,
    customerX,
    customerY,
    customerScale,
    bubbleRect: { x: bubbleX, y: bubbleY, w: bubbleW, h: bubbleH },
    boardCenterX,
    boardCenterY,
    boardRadius,
    cuonCutBoardRect,
    matRect,
    rollRect,
    bowlCenterX,
    bowlCenterY,
    bowlRadius,
    trayRects,
    primaryBtn,
    secondaryBtn,
    limeHoldRect,
    chiliHoldRect,
    limeBarRect,
    chiliBarRect,
    shakeBtn,
    rollBtn,
  };
}

export function getToppingRemoveRect(layout: PrepLayout, id: ToppingId): Rect {
  const tray = layout.trayRects[id];
  if (layout.isCompact && tray.h >= MOBILE_MIN_TAP) {
    const size = 28;
    return {
      x: tray.x + tray.w - size - 2,
      y: tray.y + 2,
      w: size,
      h: size,
    };
  }
  const size = Math.min(28, Math.max(22, tray.w * 0.2));
  return {
    x: tray.x + tray.w - size - 5,
    y: tray.y + 5,
    w: size,
    h: size,
  };
}

export function getToppingUndoRect(layout: PrepLayout): Rect {
  const centeredPrimaryX = layout.width * 0.5 - layout.primaryBtn.w * 0.5;
  if (layout.isCompact) {
    return { ...layout.secondaryBtn };
  }
  return {
    ...layout.secondaryBtn,
    x: Math.max(12, centeredPrimaryX - layout.secondaryBtn.w - 12),
    y: layout.primaryBtn.y,
  };
}

export function computeRaidLayout(w: number, h: number): RaidLayout {
  const insets = readSafeAreaInsets();
  const isPortrait = w <= 600;
  const safeBottom = Math.max(14, insets.bottom + 10);
  const laneCount = 4;
  const roadW = isPortrait ? Math.min(400, w - 24) : Math.min(560, Math.max(320, w * 0.54));
  const roadX = (w - roadW) * 0.5;
  const laneW = roadW / laneCount;
  const cartW = Math.min(88, laneW * 0.68);
  const cartH = cartW * 1.3;
  const cartY = h - cartH - safeBottom - (isPortrait ? 74 : 82);

  const boostBtn: Rect = isPortrait
    ? {
        x: w - 154 - Math.max(12, insets.right + 10),
        y: h - safeBottom - 54,
        w: 146,
        h: 50,
      }
    : {
        x: Math.min(w - 178, roadX + roadW + 24),
        y: h - safeBottom - 64,
        w: 158,
        h: 54,
      };

  return {
    width: w,
    height: h,
    roadX,
    roadW,
    laneCount,
    laneW,
    cartY,
    cartW,
    cartH,
    boostBtn,
  };
}
