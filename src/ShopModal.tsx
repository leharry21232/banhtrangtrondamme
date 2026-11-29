import { useEffect, useState } from 'react';
import { Check, Lock, Sparkles, Store, Wrench, X } from 'lucide-react';
import { DECORATIONS, STALL_UPGRADES, type DecorationId } from './game/progression';
import type { GameHudSnapshot, ShopItemId, StallStage } from './game/types';

export type ShopModalTab = 'STALL' | 'TOOLS' | 'DECORATIONS';

export interface ShopItemMeta {
  id: ShopItemId;
  key: keyof GameHudSnapshot['upgrades'];
  name: string;
  cost: number;
  desc: string;
  accent: string;
}

export const SHOP_ITEMS: ShopItemMeta[] = [
  {
    id: 'dep_to_ong',
    key: 'depToOng',
    name: 'Dép Tổ Ong Huyền Thoại',
    cost: 500,
    desc: 'Giảm 20% tốc độ chướng ngại vật khi đẩy xe né Trật Tự.',
    accent: '#FEF3C7',
  },
  {
    id: 'ghe_bat_tu',
    key: 'gheBatTu',
    name: 'Ghế Nhựa Bất Tử',
    cost: 800,
    desc: 'Tăng +1 Ghế Nhựa Đỏ (HP) và tặng Khiên đỡ đòn đầu mỗi pha chạy Trật Tự.',
    accent: '#FFE4E6',
  },
  {
    id: 'loa_keo_keo',
    key: 'loaKeoKeo',
    name: 'Loa Kẹo Kéo Siêu Thanh',
    cost: 1000,
    desc: 'Khách vào nhanh hơn 50%, nhưng cũng tăng 30% tỉ lệ bị Trật Tự chú ý.',
    accent: '#DBEAFE',
  },
  {
    id: 'led_rgb',
    key: 'ledRgb',
    name: 'Bảng Hiệu LED RGB',
    cost: 1500,
    desc: 'Mở khóa khách Gen Z (trả tiền gấp đôi với đơn Phô Mai + Trân Châu).',
    accent: '#F3E8FF',
  },
  {
    id: 'cursed_menu',
    key: 'cursedMenu',
    name: 'Nguyên Liệu Hắc Ám',
    cost: 600,
    desc: 'Mở khóa khách Gen Z và xu hướng món Hắc Ám. Khách trả gấp 3 (126k), nhưng 50% bị ngộ độc (-20% khách ngày hôm sau).',
    accent: '#F5F3FF',
  },
  {
    id: 'diy_mixer',
    key: 'diyMixer',
    name: 'Máy Trộn Tự Chế DIY',
    cost: 900,
    desc: 'Tự động trộn tốc độ x2! Có 15% tỉ lệ chập mạch bắn sa tế cần nối lại 3 dây màu.',
    accent: '#E0F2FE',
  },
];

interface ShopModalProps {
  open: boolean;
  onClose: () => void;
  hud: GameHudSnapshot;
  defaultTab?: ShopModalTab;
  title?: string;
  subtitle?: string;
  onUpgradeStall: (targetStage: StallStage) => void;
  onBuyTool: (id: ShopItemId, payWithVnd: boolean) => void;
  onBuyDecoration: (id: DecorationId) => void;
  onEquipDecoration: (id: DecorationId) => void;
}

export function ShopModal({
  open,
  onClose,
  hud,
  defaultTab = 'STALL',
  title = 'Tạp Hóa Dì Ba – Xưởng Nâng Cấp',
  subtitle = 'Nâng cấp quy mô sạp, mua dụng cụ nghề và trang trí thu hút khách.',
  onUpgradeStall,
  onBuyTool,
  onBuyDecoration,
  onEquipDecoration,
}: ShopModalProps) {
  const [activeTab, setActiveTab] = useState<ShopModalTab>(defaultTab);

  useEffect(() => {
    if (open) setActiveTab(defaultTab);
  }, [open, defaultTab]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-[92] flex items-end sm:items-center justify-center bg-[#111318]/80 sm:p-4 safe-inset-container"
      role="dialog"
      aria-modal="true"
      aria-labelledby="shop-modal-title"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="flex max-h-[90dvh] w-full sm:max-w-4xl flex-col rounded-t-2xl sm:rounded-2xl border-t-[3px] sm:border-[3px] border-[#111318] bg-[#FFFDF5] text-[#111318] shadow-2xl overflow-hidden"
      >
        {/* Pinned Header + 3 Tabs */}
        <div className="shrink-0 border-b-2 border-slate-200 bg-[#FEF9EC] px-4 pt-4 pb-3 sm:px-6">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <h2 id="shop-modal-title" className="font-display text-lg sm:text-2xl font-extrabold text-[#111318] truncate">
                {title}
              </h2>
              <p className="mt-0.5 text-xs sm:text-sm text-slate-600">{subtitle}</p>
            </div>
            <div className="flex items-center gap-2.5 shrink-0">
              <div className="text-right">
                <div className="font-mono-tabular text-sm sm:text-base font-extrabold text-emerald-700">
                  {hud.money.toLocaleString('vi-VN')}đ
                </div>
                <div className="font-mono-tabular text-xs font-bold text-amber-700">
                  {hud.xu.toLocaleString('vi-VN')} Xu · Cấp {hud.playerLevel}
                </div>
              </div>
              <button
                type="button"
                onClick={onClose}
                aria-label="Đóng cửa hàng"
                className="flex h-11 w-11 items-center justify-center rounded-xl border-2 border-[#111318] bg-white hover:bg-slate-100 text-[#111318] cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
          </div>

          <div role="tablist" aria-label="Danh mục cửa hàng" className="mt-3 grid grid-cols-3 gap-2">
            {(
              [
                { id: 'STALL', label: 'Nâng cấp sạp', icon: Store },
                { id: 'TOOLS', label: 'Dụng cụ', icon: Wrench },
                { id: 'DECORATIONS', label: 'Trang trí', icon: Sparkles },
              ] as const
            ).map((tab) => {
              const Icon = tab.icon;
              const isActive = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={isActive}
                  onClick={() => setActiveTab(tab.id)}
                  className={`flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl border-2 px-2 py-2 text-xs sm:text-sm font-extrabold transition-colors cursor-pointer ${
                    isActive
                      ? 'border-[#111318] bg-[#F59E0B] text-[#111318]'
                      : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-100'
                  }`}
                >
                  <Icon className="h-4 w-4 shrink-0" />
                  <span className="truncate">{tab.label}</span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Scrollable Content */}
        <div className="allow-touch-scroll flex-1 overflow-y-auto p-4 sm:p-6">
          {activeTab === 'STALL' && (
            <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 lg:grid-cols-3">
              {STALL_UPGRADES.map((spec) => {
                const owned = hud.stallStage >= spec.stage;
                const isCurrent = hud.stallStage === spec.stage;
                const isNextStep = spec.stage === hud.stallStage + 1;
                const levelLocked = hud.playerLevel < spec.unlockLevel;
                const canAfford = hud.money >= spec.price;
                const canBuy = !owned && isNextStep && !levelLocked && canAfford;

                return (
                  <article
                    key={spec.stage}
                    className={`flex flex-col justify-between gap-3 rounded-xl border-[2.5px] border-[#111318] p-4 ${
                      isCurrent ? 'bg-[#FEF3C7]' : owned ? 'bg-[#ECFDF5]' : 'bg-white'
                    }`}
                  >
                    <div className="space-y-2">
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <span className="text-[11px] font-extrabold uppercase tracking-wider text-amber-800">
                            {spec.subtitle}
                          </span>
                          <h3 className="font-display text-base font-extrabold text-[#111318]">
                            {spec.name}
                          </h3>
                        </div>
                        <span
                          className={`shrink-0 rounded-lg px-2 py-1 font-mono-tabular text-xs font-extrabold ${
                            owned
                              ? 'bg-emerald-100 text-emerald-800'
                              : !levelLocked && !canAfford
                                ? 'bg-rose-100 text-rose-700'
                                : 'bg-amber-100 text-amber-900'
                          }`}
                        >
                          {spec.price === 0 ? 'Khởi điểm' : `${spec.price.toLocaleString('vi-VN')}đ`}
                        </span>
                      </div>
                      <p className="text-xs leading-relaxed text-slate-700">{spec.description}</p>
                      <ul className="space-y-1 text-xs text-slate-800">
                        {spec.perks.map((perk) => (
                          <li key={perk} className="flex items-center gap-1.5 font-semibold">
                            <span className="text-emerald-600">•</span>
                            <span>{perk}</span>
                          </li>
                        ))}
                      </ul>
                    </div>

                    {owned ? (
                      <div className="flex min-h-[44px] w-full items-center justify-center gap-1.5 rounded-xl border-2 border-[#111318] bg-[#10B981] px-3 py-2 text-xs font-extrabold text-white">
                        <Check className="h-4 w-4" />
                        <span>{isCurrent ? 'Đang sử dụng' : 'Đã sở hữu'}</span>
                      </div>
                    ) : levelLocked ? (
                      <button
                        type="button"
                        disabled
                        className="flex min-h-[44px] w-full items-center justify-center gap-1.5 rounded-xl border-2 border-slate-300 bg-slate-200 px-3 py-2 text-xs font-extrabold text-slate-600 cursor-not-allowed"
                      >
                        <Lock className="h-3.5 w-3.5" />
                        <span>🔒 Cần Cấp {spec.unlockLevel}</span>
                      </button>
                    ) : !isNextStep ? (
                      <button
                        type="button"
                        disabled
                        className="flex min-h-[44px] w-full items-center justify-center gap-1.5 rounded-xl border-2 border-slate-300 bg-slate-200 px-3 py-2 text-xs font-extrabold text-slate-600 cursor-not-allowed"
                      >
                        <span>Nâng cấp Xe Đẩy trước</span>
                      </button>
                    ) : (
                      <button
                        type="button"
                        disabled={!canBuy}
                        onClick={() => onUpgradeStall(spec.stage)}
                        className={`flex min-h-[44px] w-full items-center justify-center gap-1.5 rounded-xl border-2 border-[#111318] px-3 py-2 text-xs font-extrabold transition-transform ${
                          canBuy
                            ? 'bg-[#F59E0B] hover:bg-[#FBBF24] text-[#111318] active:translate-y-0.5 cursor-pointer'
                            : 'bg-rose-50 text-rose-600 border-rose-300 cursor-not-allowed'
                        }`}
                      >
                        <span>
                          {canAfford
                            ? `Nâng cấp (${spec.price.toLocaleString('vi-VN')}đ)`
                            : `Thiếu tiền (${spec.price.toLocaleString('vi-VN')}đ)`}
                        </span>
                      </button>
                    )}
                  </article>
                );
              })}
            </div>
          )}

          {activeTab === 'TOOLS' && (
            <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 lg:grid-cols-3">
              {SHOP_ITEMS.map((item) => {
                const owned = hud.upgrades[item.key];
                const canAffordXu = hud.xu >= item.cost;
                const cashCost = item.cost * 20;
                const canAffordCash = hud.money >= cashCost;

                return (
                  <article
                    key={item.id}
                    style={{ backgroundColor: owned ? '#ECFDF5' : item.accent }}
                    className="flex flex-col justify-between gap-3 rounded-xl border-[2.5px] border-[#111318] p-4"
                  >
                    <div>
                      <div className="flex items-start justify-between gap-2">
                        <h3 className="font-display text-base font-extrabold text-[#111318]">
                          {item.name}
                        </h3>
                        <span
                          className={`shrink-0 font-mono-tabular text-xs font-extrabold whitespace-nowrap ${
                            !owned && !canAffordXu && !canAffordCash ? 'text-rose-600' : 'text-amber-800'
                          }`}
                        >
                          {item.cost.toLocaleString('vi-VN')} Xu
                        </span>
                      </div>
                      <p className="mt-1.5 text-xs leading-relaxed text-slate-700">{item.desc}</p>
                    </div>

                    {owned ? (
                      <div className="flex min-h-[44px] w-full items-center justify-center gap-1.5 rounded-xl border-2 border-[#111318] bg-[#10B981] px-3 py-2 text-xs font-extrabold text-white">
                        <Check className="h-4 w-4" />
                        <span>Đã Trang Bị</span>
                      </div>
                    ) : (
                      <div className="flex flex-col gap-1.5">
                        <button
                          type="button"
                          disabled={!canAffordXu}
                          onClick={() => onBuyTool(item.id, false)}
                          className={`flex min-h-[44px] w-full items-center justify-center gap-1.5 rounded-xl border-2 border-[#111318] px-3 py-2 text-xs font-extrabold whitespace-nowrap transition-transform ${
                            canAffordXu
                              ? 'bg-[#F59E0B] hover:bg-[#FBBF24] text-[#111318] active:translate-y-0.5 cursor-pointer'
                              : 'bg-slate-200 text-rose-600 cursor-not-allowed'
                          }`}
                        >
                          <span>Mua ({item.cost.toLocaleString('vi-VN')} Xu)</span>
                        </button>
                        <button
                          type="button"
                          disabled={!canAffordCash}
                          onClick={() => onBuyTool(item.id, true)}
                          className={`flex min-h-[44px] w-full items-center justify-center gap-1.5 rounded-xl border-2 border-[#111318] px-3 py-2 font-mono-tabular text-xs font-bold whitespace-nowrap transition-transform ${
                            canAffordCash
                              ? 'bg-white hover:bg-emerald-50 text-emerald-800 active:translate-y-0.5 cursor-pointer'
                              : 'bg-slate-100 text-rose-600 cursor-not-allowed'
                          }`}
                        >
                          <span>Tiền mặt ({cashCost.toLocaleString('vi-VN')}đ)</span>
                        </button>
                      </div>
                    )}
                  </article>
                );
              })}
            </div>
          )}

          {activeTab === 'DECORATIONS' && (
            <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 lg:grid-cols-3">
              {DECORATIONS.map((item) => {
                const owned = hud.ownedDecorations.includes(item.id);
                const equipped = hud.equippedDecorations.includes(item.id);
                const locked = hud.playerLevel < item.unlockLevel;
                const canAfford = hud.money >= item.price;

                return (
                  <article
                    key={item.id}
                    className={`flex flex-col justify-between gap-3 rounded-xl border-[2.5px] border-[#111318] p-4 ${
                      equipped ? 'bg-[#ECFDF5]' : 'bg-white'
                    }`}
                  >
                    <div className="space-y-1.5">
                      <div className="flex items-start justify-between gap-2">
                        <h3 className="font-display text-base font-extrabold text-[#111318]">
                          {item.name}
                        </h3>
                        <span className="shrink-0 rounded-md bg-amber-100 px-2 py-0.5 text-xs font-extrabold text-amber-900">
                          +{item.attraction} thu hút
                        </span>
                      </div>
                      <p className="text-xs leading-relaxed text-slate-700">{item.description}</p>
                      <p
                        className={`font-mono-tabular text-xs font-extrabold ${
                          !owned && !locked && !canAfford ? 'text-rose-600' : 'text-slate-600'
                        }`}
                      >
                        Mở ở Cấp {item.unlockLevel} · {item.price.toLocaleString('vi-VN')}đ
                      </p>
                    </div>

                    {equipped ? (
                      <div className="flex min-h-[44px] w-full items-center justify-center gap-1.5 rounded-xl border-2 border-[#111318] bg-[#10B981] px-3 py-2 text-xs font-extrabold text-white">
                        <Check className="h-4 w-4" />
                        <span>Đang trang bị</span>
                      </div>
                    ) : owned ? (
                      <button
                        type="button"
                        onClick={() => onEquipDecoration(item.id)}
                        className="flex min-h-[44px] w-full items-center justify-center rounded-xl border-2 border-[#111318] bg-emerald-600 hover:bg-emerald-500 px-3 py-2 text-xs font-extrabold text-white cursor-pointer"
                      >
                        Trang bị lên sạp
                      </button>
                    ) : locked ? (
                      <button
                        type="button"
                        disabled
                        className="flex min-h-[44px] w-full items-center justify-center gap-1.5 rounded-xl border-2 border-slate-300 bg-slate-200 px-3 py-2 text-xs font-extrabold text-slate-600 cursor-not-allowed"
                      >
                        <span>🔒 Cần Cấp {item.unlockLevel}</span>
                      </button>
                    ) : (
                      <button
                        type="button"
                        disabled={!canAfford}
                        onClick={() => onBuyDecoration(item.id)}
                        className={`flex min-h-[44px] w-full items-center justify-center rounded-xl border-2 border-[#111318] px-3 py-2 text-xs font-extrabold ${
                          canAfford
                            ? 'bg-[#F59E0B] hover:bg-[#FBBF24] text-[#111318] cursor-pointer'
                            : 'bg-rose-50 text-rose-600 border-rose-300 cursor-not-allowed'
                        }`}
                      >
                        {canAfford
                          ? `Mua (${item.price.toLocaleString('vi-VN')}đ)`
                          : `Thiếu tiền (${item.price.toLocaleString('vi-VN')}đ)`}
                      </button>
                    )}
                  </article>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
