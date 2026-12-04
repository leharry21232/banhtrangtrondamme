import type { RawIngredientId, StallStage, ToppingId } from './types';

export type GameDifficulty = 'EASY' | 'NORMAL' | 'HARD';

export type DecorationId =
  | 'neon_sign'
  | 'colorful_awning'
  | 'string_lights'
  | 'sticker_pack'
  | 'stainless_counter'
  | 'premium_menu';

export interface DecorationDefinition {
  id: DecorationId;
  name: string;
  description: string;
  price: number;
  attraction: number;
  unlockLevel: number;
  slot: 'SIGN' | 'ROOF' | 'LIGHTING' | 'BODY' | 'COUNTER' | 'MENU';
}

export interface StallUpgradeDefinition {
  stage: StallStage;
  name: string;
  subtitle: string;
  description: string;
  price: number;
  unlockLevel: number;
  maxConcurrentCustomers: number;
  waitingLimit: number;
  hasHelperStaff: boolean;
  unlockedToppingSummary: string;
  perks: string[];
}

export const STALL_UPGRADES: readonly StallUpgradeDefinition[] = [
  {
    stage: 1,
    name: 'Gánh Bánh Tráng',
    subtitle: 'Sạp khởi nghiệp · Cấp 1',
    description: 'Đôi quang gánh nhỏ gọn đầu ngõ, phục vụ từng vị khách một với 4 topping truyền thống.',
    price: 0,
    unlockLevel: 1,
    maxConcurrentCustomers: 1,
    waitingLimit: 0,
    hasHelperStaff: false,
    unlockedToppingSummary: 'Khô bò, Trứng cút, Xoài, Rau răm',
    perks: ['Phục vụ 1 khách cùng lúc', '4 loại topping truyền thống'],
  },
  {
    stage: 2,
    name: 'Xe Đẩy Bánh Tráng',
    subtitle: 'Xe đẩy vỉa hè · Cấp 3',
    description: 'Xe đẩy có mái bạt và tủ kính gọn gàng, tăng sức phục vụ lên 2 khách và mở thêm topping mới.',
    price: 150000,
    unlockLevel: 3,
    maxConcurrentCustomers: 2,
    waitingLimit: 1,
    hasHelperStaff: false,
    unlockedToppingSummary: 'Mở thêm Phô mai & Trân châu',
    perks: ['Phục vụ 2 khách cùng lúc', 'Mở khóa Phô mai & Trân châu', 'Tủ kính giữ topping tươi hơn'],
  },
  {
    stage: 3,
    name: 'Quán Bánh Tráng',
    subtitle: 'Quán cóc khang trang · Cấp 6',
    description: 'Mở rộng thành quán ngồi 4 chỗ có mái hiên rộng, thêm 1 nhân viên phụ giúp và đủ bộ topping cao cấp.',
    price: 380000,
    unlockLevel: 6,
    maxConcurrentCustomers: 4,
    waitingLimit: 3,
    hasHelperStaff: true,
    unlockedToppingSummary: 'Mở thêm Sầu riêng & Cốt dừa',
    perks: ['4 chỗ ngồi phục vụ đông khách', '1 nhân viên phụ (+10% tiền đơn)', 'Mở khóa Sầu riêng & Nước cốt dừa'],
  },
] as const;

export interface PlayerProgress {
  version: 1;
  level: number;
  xp: number;
  lifetimeEarnings: number;
  completedOrders: number;
  wallet: number;
  ownedDecorations: DecorationId[];
  equippedDecorations: DecorationId[];
  difficulty: GameDifficulty;
  stallStage?: StallStage;
}

export const DIFFICULTY_SETTINGS: Record<GameDifficulty, {
  label: string;
  customerSpawnMultiplier: number;
  customerPatienceMultiplier: number;
  policeChanceMultiplier: number;
  rewardMultiplier: number;
}> = {
  EASY: { label: 'Thư thả', customerSpawnMultiplier: 0.8, customerPatienceMultiplier: 1.3, policeChanceMultiplier: 0.65, rewardMultiplier: 0.85 },
  NORMAL: { label: 'Vỉa hè Sài Gòn', customerSpawnMultiplier: 1, customerPatienceMultiplier: 1, policeChanceMultiplier: 1, rewardMultiplier: 1 },
  HARD: { label: 'Căng thẳng', customerSpawnMultiplier: 1.25, customerPatienceMultiplier: 0.8, policeChanceMultiplier: 1.5, rewardMultiplier: 1.3 },
};

export interface PlayerSkillBonus {
  id: 'FAST_LEARNER' | 'CUSTOMER_CARE' | 'STREET_REPUTATION';
  level: number;
  name: string;
  description: string;
}

export function getIngredientUnlockLevel(id: RawIngredientId): number {
  const unlockLevels: Partial<Record<RawIngredientId, number>> = {
    pho_mai: 2,
    tran_chau: 3,
    sau_rieng: 5,
    nuoc_cot_dua: 6,
  };
  return unlockLevels[id] ?? 1;
}

export function getToppingRequiredStallStage(id: ToppingId | RawIngredientId): StallStage {
  if (id === 'pho_mai' || id === 'tran_chau') return 2;
  if (id === 'sau_rieng' || id === 'nuoc_cot_dua') return 3;
  return 1;
}

export function isToppingUnlockedForPlayer(
  id: ToppingId | RawIngredientId,
  level: number,
  stallStage: StallStage = 1,
): boolean {
  return level >= getIngredientUnlockLevel(id as RawIngredientId) && stallStage >= getToppingRequiredStallStage(id);
}

export function getToppingLockReason(
  id: ToppingId | RawIngredientId,
  level: number,
  stallStage: StallStage = 1,
): string | null {
  const reqLevel = getIngredientUnlockLevel(id as RawIngredientId);
  const reqStage = getToppingRequiredStallStage(id);
  if (level < reqLevel) return `Cần Cấp ${reqLevel}`;
  if (stallStage < reqStage) return reqStage === 2 ? 'Cần Xe Đẩy' : 'Cần Quán';
  return null;
}

export function getStallStageMeta(stage: StallStage): StallUpgradeDefinition {
  return STALL_UPGRADES.find((s) => s.stage === stage) ?? STALL_UPGRADES[0];
}

export function getUnlockedSkills(level: number): PlayerSkillBonus[] {
  const skills: PlayerSkillBonus[] = [
    { id: 'FAST_LEARNER', level: 3, name: 'Học việc nhanh', description: '+10% XP nhận được từ đơn hàng.' },
    { id: 'CUSTOMER_CARE', level: 5, name: 'Giữ chân khách', description: '+5% thời gian chờ của khách.' },
    { id: 'STREET_REPUTATION', level: 8, name: 'Danh tiếng vỉa hè', description: '+5% tiền thưởng từ đơn hàng.' },
  ];
  return skills.filter((skill) => level >= skill.level);
}

export const DECORATIONS: DecorationDefinition[] = [
  { id: 'neon_sign', name: 'Bảng hiệu đèn neon', description: 'Bảng hiệu nổi bật, thu hút ánh nhìn từ xa.', price: 120000, attraction: 5, unlockLevel: 2, slot: 'SIGN' },
  { id: 'colorful_awning', name: 'Mái che sắc màu', description: 'Tạo điểm nhấn riêng cho xe bánh tráng.', price: 180000, attraction: 4, unlockLevel: 3, slot: 'ROOF' },
  { id: 'string_lights', name: 'Dây đèn trang trí', description: 'Không gian lung linh khi bán buổi tối.', price: 90000, attraction: 4, unlockLevel: 2, slot: 'LIGHTING' },
  { id: 'sticker_pack', name: 'Bộ sticker cá tính', description: 'Trang trí thân xe theo phong cách riêng.', price: 50000, attraction: 2, unlockLevel: 1, slot: 'BODY' },
  { id: 'stainless_counter', name: 'Quầy inox sạch sẽ', description: 'Quầy chế biến gọn gàng, chuyên nghiệp.', price: 250000, attraction: 6, unlockLevel: 4, slot: 'COUNTER' },
  { id: 'premium_menu', name: 'Bảng menu cao cấp', description: 'Menu bắt mắt giúp khách dễ chọn món.', price: 150000, attraction: 5, unlockLevel: 3, slot: 'MENU' },
];

export const INITIAL_PLAYER_PROGRESS: PlayerProgress = {
  version: 1,
  level: 1,
  xp: 0,
  lifetimeEarnings: 0,
  completedOrders: 0,
  wallet: 120000,
  ownedDecorations: [],
  equippedDecorations: [],
  difficulty: 'NORMAL',
  stallStage: 1,
};

export function resetWalletForNewGame(progress: PlayerProgress): PlayerProgress {
  return { ...progress, wallet: INITIAL_PLAYER_PROGRESS.wallet };
}

export function xpRequiredForLevel(level: number): number {
  return 100 + Math.max(0, level - 1) * 50;
}

export function addProgress(
  current: PlayerProgress,
  earnedXp: number,
  earnings = 0,
  completedOrders = 0,
): PlayerProgress {
  let level = current.level;
  let xp = current.xp + Math.max(0, Math.floor(earnedXp));

  while (xp >= xpRequiredForLevel(level)) {
    xp -= xpRequiredForLevel(level);
    level += 1;
  }

  return {
    ...current,
    level,
    xp,
    lifetimeEarnings: current.lifetimeEarnings + Math.max(0, Math.floor(earnings)),
    completedOrders: current.completedOrders + Math.max(0, Math.floor(completedOrders)),
  };
}

export function buyStallUpgrade(
  progress: PlayerProgress,
  targetStage: StallStage,
  money: number,
): { progress: PlayerProgress; remainingMoney: number } | null {
  const currentStage: StallStage = progress.stallStage === 2 || progress.stallStage === 3 ? progress.stallStage : 1;
  const spec = STALL_UPGRADES.find((s) => s.stage === targetStage);
  if (
    !spec ||
    targetStage <= currentStage ||
    targetStage !== currentStage + 1 ||
    progress.level < spec.unlockLevel ||
    money < spec.price
  ) {
    return null;
  }
  return {
    progress: {
      ...progress,
      stallStage: targetStage,
      wallet: money - spec.price,
    },
    remainingMoney: money - spec.price,
  };
}

export function buyDecoration(
  progress: PlayerProgress,
  decorationId: DecorationId,
  money: number,
): { progress: PlayerProgress; remainingMoney: number } | null {
  const item = DECORATIONS.find((decoration) => decoration.id === decorationId);
  if (
    !item ||
    progress.ownedDecorations.includes(decorationId) ||
    progress.level < item.unlockLevel ||
    money < item.price
  ) return null;

  return {
    progress: {
      ...progress,
      ownedDecorations: [...progress.ownedDecorations, decorationId],
    },
    remainingMoney: money - item.price,
  };
}

export function equipDecoration(
  progress: PlayerProgress,
  decorationId: DecorationId,
): PlayerProgress {
  if (!progress.ownedDecorations.includes(decorationId)) return progress;
  const item = DECORATIONS.find((decoration) => decoration.id === decorationId);
  if (!item) return progress;

  const equippedDecorations = progress.equippedDecorations.filter((id) =>
    DECORATIONS.find((decoration) => decoration.id === id)?.slot !== item.slot
  );
  return { ...progress, equippedDecorations: [...equippedDecorations, decorationId] };
}

export function getDecorationAttraction(progress: PlayerProgress): number {
  return progress.equippedDecorations.reduce(
    (total, id) => total + (DECORATIONS.find((item) => item.id === id)?.attraction ?? 0),
    0,
  );
}

export function loadPlayerProgress(storage?: Pick<Storage, 'getItem'>): PlayerProgress {
  if (!storage) return INITIAL_PLAYER_PROGRESS;

  try {
    const raw = storage.getItem('banh_trang_player_progress_v1');
    if (!raw) return INITIAL_PLAYER_PROGRESS;
    const parsed = JSON.parse(raw) as Partial<PlayerProgress> | null;
    if (
      !parsed ||
      typeof parsed !== 'object' ||
      parsed.version !== 1 ||
      !Number.isInteger(parsed.level) ||
      (parsed.level ?? 0) < 1 ||
      !Number.isFinite(parsed.xp) ||
      (parsed.xp ?? -1) < 0 ||
      (parsed.xp ?? 0) >= xpRequiredForLevel(parsed.level ?? 1)
    ) {
      return INITIAL_PLAYER_PROGRESS;
    }

    const validIds = (value: unknown): DecorationId[] => Array.isArray(value)
      ? [...new Set(value.filter((id): id is DecorationId => DECORATIONS.some((item) => item.id === id)))]
      : [];
    const ownedDecorations = validIds(parsed.ownedDecorations);
    const equippedDecorations: DecorationId[] = [];
    const occupiedSlots = new Set<DecorationDefinition['slot']>();
    for (const id of validIds(parsed.equippedDecorations)) {
      const item = DECORATIONS.find((decoration) => decoration.id === id);
      if (item && ownedDecorations.includes(id) && !occupiedSlots.has(item.slot)) {
        equippedDecorations.push(id);
        occupiedSlots.add(item.slot);
      }
    }

    const lifetimeEarnings = Number.isFinite(parsed.lifetimeEarnings)
      ? Math.max(0, Math.floor(parsed.lifetimeEarnings ?? 0))
      : 0;
    const completedOrders = Number.isFinite(parsed.completedOrders)
      ? Math.max(0, Math.floor(parsed.completedOrders ?? 0))
      : 0;

    return {
      version: 1,
      level: parsed.level as number,
      xp: Math.floor(parsed.xp as number),
      lifetimeEarnings,
      completedOrders,
      wallet: Number.isFinite(parsed.wallet)
        ? (
          Math.floor(parsed.wallet ?? 120000) === 0 &&
          lifetimeEarnings === 0 &&
          completedOrders === 0
            ? INITIAL_PLAYER_PROGRESS.wallet
            : Math.max(0, Math.floor(parsed.wallet ?? 120000))
        )
        : INITIAL_PLAYER_PROGRESS.wallet,
      ownedDecorations,
      equippedDecorations,
      difficulty: parsed.difficulty === 'EASY' || parsed.difficulty === 'HARD'
        ? parsed.difficulty
        : 'NORMAL',
      stallStage: parsed.stallStage === 2 || parsed.stallStage === 3 ? parsed.stallStage : 1,
    };
  } catch {
    return INITIAL_PLAYER_PROGRESS;
  }
}

export function savePlayerProgress(
  progress: PlayerProgress,
  storage?: Pick<Storage, 'setItem'>,
): void {
  if (!storage) return;
  try {
    storage.setItem('banh_trang_player_progress_v1', JSON.stringify(progress));
  } catch {
    // Browser storage may be unavailable.
  }
}
