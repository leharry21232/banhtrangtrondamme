import { useEffect, useState } from 'react';
import {
  BookOpen,
  ChevronDown,
  LayoutGrid,
  Pause,
  Play,
  Scissors,
  Sparkles,
  Store,
  Volume2,
  VolumeX,
  X,
  Zap,
} from 'lucide-react';
import type { GameHudSnapshot } from './game/types';

interface MobileGameHubProps {
  hud: GameHudSnapshot;
  onFortune: () => void;
  onFlow: () => void;
  onLoan: () => void;
  onShop: () => void;
  onMute: () => void;
  onPause: () => void;
  onCloseShift: () => void;
  onAppease: () => void;
}

function formatMobileClock(seconds: number): string {
  const safe = Math.max(0, Math.floor(seconds));
  return `${Math.floor(safe / 60)}:${String(safe % 60).padStart(2, '0')}`;
}

/**
 * HUD dành riêng cho điện thoại (<= 600px hoặc màn hình ngang thấp):
 * - Hàng 1 (tối đa ~48px): Cấp + thanh XP nhỏ, Tiền, Ngày/Giờ, nút Loa & Tạm dừng (>= 44x44px).
 * - Hàng 2 (thanh phụ mỏng): Xu, Đơn, Combo, Heat, Ghế + nút mở Nhiệm vụ & Menu 4 tiện ích nổi.
 * Giữ 100% chỉ số và hành động nhưng giải phóng diện tích cho khu vực khách hàng & chế biến.
 */
export function MobileGameHub({
  hud,
  onFortune,
  onFlow,
  onLoan,
  onShop,
  onMute,
  onPause,
  onCloseShift,
  onAppease,
}: MobileGameHubProps) {
  const [actionsOpen, setActionsOpen] = useState(false);
  const [missionOpen, setMissionOpen] = useState(false);

  const xpPercent = Math.min(100, Math.max(0, (hud.playerXp / Math.max(1, hud.playerXpToNext)) * 100));
  const isPlaying = hud.screen === 'PLAYING';
  const isCooking = isPlaying && hud.phase === 'COOKING' && !hud.checkout.active;
  const showHeat = isPlaying && hud.phase === 'COOKING';

  // Tự đóng ngăn kéo khi chuyển trạng thái (ví dụ mở Shop hoặc tạm dừng)
  useEffect(() => {
    if (!isCooking) {
      setActionsOpen(false);
    }
  }, [isCooking]);

  const runActionAndClose = (cb: () => void) => {
    setActionsOpen(false);
    cb();
  };

  return (
    <div className="mobile-game-hub absolute left-0 right-0 top-0 z-20 px-1.5 pointer-events-none">
      <section className="mobile-game-hub__card pointer-events-auto">
        {/* Hàng 1: Rút gọn tối đa ~48px (Cấp + XP nhỏ, Tiền, Ngày/Giờ, Âm thanh, Tạm dừng) */}
        <div className="mobile-game-hub__topline">
          <div className="mobile-game-hub__level">
            <span className="mobile-game-hub__level-label">⭐ C{hud.playerLevel}</span>
            <div className="mobile-game-hub__xp-track" title={`${hud.playerXp}/${hud.playerXpToNext} XP`}>
              <div className="mobile-game-hub__xp-fill" style={{ width: `${xpPercent}%` }} />
            </div>
          </div>

          <div className="mobile-game-hub__money" title="Tiền mặt hiện có">
            {hud.money.toLocaleString('vi-VN')}đ
          </div>

          <div className="mobile-game-hub__utility">
            <span className="mobile-game-hub__day">N{hud.day}</span>
            <span className={`mobile-game-hub__clock ${hud.dayDuration > 0 && hud.dayTimeLeft <= 20 ? 'is-urgent' : ''}`}>
              {hud.dayDuration === 0 ? '∞' : formatMobileClock(hud.dayTimeLeft)}
            </span>
            <button
              type="button"
              className="mobile-hub-icon-button"
              onClick={onMute}
              aria-label={hud.muted ? 'Bật âm thanh' : 'Tắt âm thanh'}
            >
              {hud.muted ? <VolumeX /> : <Volume2 />}
            </button>
            {(isPlaying || hud.screen === 'PAUSED') && (
              <button
                type="button"
                className="mobile-hub-icon-button mobile-hub-icon-button--pause"
                onClick={onPause}
                aria-label={hud.screen === 'PAUSED' ? 'Tiếp tục' : 'Tạm dừng'}
              >
                {hud.screen === 'PAUSED' ? <Play /> : <Pause />}
              </button>
            )}
          </div>
        </div>

        {/* Hàng 2: Thanh phụ mỏng (Xu, Đơn, Combo, Heat, Ghế + Nút mở Nhiệm vụ & Menu Tiện ích) */}
        <div className="mobile-game-hub__subbar">
          <div className="mobile-game-hub__mini-stats">
            <span className="mobile-mini-chip mobile-mini-chip--xu" title="Xu">
              🪙 <b>{hud.xu.toLocaleString('vi-VN')}</b>
            </span>
            <span className="mobile-mini-chip" title="Đơn đã phục vụ">
              📦 <b>{hud.ordersServed}</b>
            </span>
            {hud.combo > 1 && (
              <span className="mobile-mini-chip mobile-mini-chip--combo" title="Combo liên hoàn">
                🔥 <b>x{hud.combo}</b>
              </span>
            )}
            {showHeat && (
              <span
                className={`mobile-mini-chip ${hud.policeHeat >= 75 ? 'is-danger' : 'mobile-mini-chip--heat'}`}
                title="Độ nóng Trật Tự"
              >
                🚨 <b>{Math.round(hud.policeHeat)}%</b>
              </span>
            )}
            <span className="mobile-mini-chip mobile-mini-chip--chair" title="Ghế Nhựa Đỏ">
              🪑 <b>{hud.redChairs}/{hud.maxRedChairs}</b>
            </span>
          </div>

          <div className="mobile-game-hub__drawer-triggers">
            <button
              type="button"
              onClick={() => {
                setMissionOpen((prev) => !prev);
                setActionsOpen(false);
              }}
              aria-expanded={missionOpen}
              className={`mobile-mini-trigger ${missionOpen ? 'is-open' : ''}`}
              title={hud.storyMission.title}
            >
              <BookOpen className="w-3.5 h-3.5" />
              <span>{hud.storyMission.progress}/{hud.storyMission.target}</span>
              <ChevronDown className={`w-3 h-3 transition-transform ${missionOpen ? 'rotate-180' : ''}`} />
            </button>

            {isCooking && (
              <button
                type="button"
                onClick={() => {
                  setActionsOpen((prev) => !prev);
                  setMissionOpen(false);
                }}
                aria-expanded={actionsOpen}
                className={`mobile-mini-trigger mobile-mini-trigger--menu ${actionsOpen ? 'is-open' : ''}`}
                aria-label="Mở menu tiện ích quầy hàng"
              >
                {actionsOpen ? <X className="w-3.5 h-3.5" /> : <LayoutGrid className="w-3.5 h-3.5" />}
                <span>Quầy</span>
                {hud.hasAngryCustomer && !actionsOpen && (
                  <span className="mobile-mini-badge" aria-label="Có khách đang giận">!</span>
                )}
              </button>
            )}
          </div>
        </div>

        {hud.phase === 'RAID_CHASE' && (
          <div className="mobile-game-hub__raid">
            🚨 ĐANG TRỐN TRẬT TỰ · {hud.raidTimeLeft.toFixed(1)}s
            {hud.freeDodgesLeft > 0 && <span> · Né x{hud.freeDodgesLeft}</span>}
          </div>
        )}
      </section>

      {/* Ngăn kéo Nhiệm vụ nổi (không đẩy canvas xuống dưới) */}
      {missionOpen && (
        <div className="mobile-hub-popover pointer-events-auto" role="region" aria-label="Nhiệm vụ vỉa hè">
          <div className="flex items-start justify-between gap-2">
            <div>
              <p className="text-[11px] font-extrabold tracking-wide text-amber-300">
                📖 {hud.storyMission.chapter}
              </p>
              <p className="text-sm font-extrabold text-white mt-0.5">{hud.storyMission.title}</p>
            </div>
            <button
              type="button"
              onClick={() => setMissionOpen(false)}
              className="min-w-[44px] min-h-[44px] -my-2 -mr-2 flex items-center justify-center text-slate-300"
              aria-label="Đóng nhiệm vụ"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
          <p className="mt-1 text-xs leading-relaxed text-slate-200">{hud.storyMission.description}</p>
          <div className="mt-2 flex items-center justify-between text-xs font-bold">
            <span className="text-amber-300">
              Tiến độ: {hud.storyMission.progress}/{hud.storyMission.target}
            </span>
            <span className="text-emerald-300">
              Thưởng: {hud.storyMission.reward.toLocaleString('vi-VN')}đ
            </span>
          </div>
        </div>
      )}

      {/* Ngăn kéo 4+ nút hành động (Bói, Nhịp Kéo, Cột Điện, Cửa Hàng...) đạt chuẩn chạm >= 44x44px */}
      {isCooking && actionsOpen && (
        <div className="mobile-hub-popover pointer-events-auto" role="menu" aria-label="Tiện ích quầy bánh tráng">
          <div className="grid grid-cols-2 gap-2">
            {hud.hasAngryCustomer && (
              <button
                type="button"
                disabled={hud.money < 2000}
                onClick={() => runActionAndClose(onAppease)}
                className="mobile-hub-drawer-btn mobile-hub-action--rose col-span-2"
              >
                <span aria-hidden="true">🥚</span>
                <span>Dỗ khách (-2.000đ)</span>
              </button>
            )}
            {!hud.flowRhythmActive && (
              <>
                <button
                  type="button"
                  onClick={() => runActionAndClose(onFortune)}
                  className="mobile-hub-drawer-btn mobile-hub-action--violet"
                >
                  <Sparkles className="w-4 h-4 shrink-0" />
                  <span>Bói Vỉa Hè</span>
                </button>
                <button
                  type="button"
                  onClick={() => runActionAndClose(onFlow)}
                  className="mobile-hub-drawer-btn mobile-hub-action--purple"
                >
                  <Scissors className="w-4 h-4 shrink-0" />
                  <span>Nhịp Kéo</span>
                </button>
              </>
            )}
            <button
              type="button"
              onClick={() => runActionAndClose(onLoan)}
              className="mobile-hub-drawer-btn mobile-hub-action--yellow"
            >
              <Zap className="w-4 h-4 shrink-0" />
              <span>Cột Điện</span>
            </button>
            <button
              type="button"
              onClick={() => runActionAndClose(onShop)}
              className="mobile-hub-drawer-btn mobile-hub-action--green"
            >
              <Store className="w-4 h-4 shrink-0" />
              <span>Cửa Hàng</span>
            </button>
            {hud.dayDuration === 0 && !hud.flowRhythmActive && (
              <button
                type="button"
                onClick={() => runActionAndClose(onCloseShift)}
                className="mobile-hub-drawer-btn mobile-hub-action--rose col-span-2"
              >
                <span aria-hidden="true">⏹</span>
                <span>Đóng Ca Bán Hàng</span>
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
