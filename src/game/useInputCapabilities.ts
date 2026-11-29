import { useEffect, useState } from 'react';

export interface InputCapabilities {
  /** Thiết bị có màn hình cảm ứng / con trỏ thô (pointer: coarse) */
  isTouchCapable: boolean;
  /** Thiết bị có chuột / trackpad chính xác hoặc bàn phím vật lý */
  hasFinePointerOrKeyboard: boolean;
}

/**
 * Phát hiện khả năng nhập liệu thực tế của thiết bị bằng matchMedia("(pointer: coarse)")
 * kết hợp theo dõi thiết bị lai (vừa có cảm ứng vừa có chuột/bàn phím).
 */
export function useInputCapabilities(): InputCapabilities {
  const [caps, setCaps] = useState<InputCapabilities>(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
      return { isTouchCapable: false, hasFinePointerOrKeyboard: true };
    }
    const coarse = window.matchMedia('(pointer: coarse)').matches || window.matchMedia('(any-pointer: coarse)').matches;
    const fine = window.matchMedia('(pointer: fine)').matches || window.matchMedia('(any-pointer: fine)').matches;
    return {
      isTouchCapable: coarse,
      hasFinePointerOrKeyboard: fine || !coarse,
    };
  });

  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;

    const coarseMq = window.matchMedia('(pointer: coarse)');
    const anyCoarseMq = window.matchMedia('(any-pointer: coarse)');
    const fineMq = window.matchMedia('(any-pointer: fine)');

    let sawTouchInput = false;
    let sawKeyboardInput = false;

    const syncFromMedia = () => {
      const coarse = coarseMq.matches || anyCoarseMq.matches || sawTouchInput;
      const fine = fineMq.matches || sawKeyboardInput || !coarse;
      setCaps((prev) =>
        prev.isTouchCapable === coarse && prev.hasFinePointerOrKeyboard === fine
          ? prev
          : { isTouchCapable: coarse, hasFinePointerOrKeyboard: fine }
      );
    };

    const handlePointerDown = (event: PointerEvent) => {
      if (event.pointerType === 'touch') {
        sawTouchInput = true;
        syncFromMedia();
      } else if (event.pointerType === 'mouse') {
        syncFromMedia();
      }
    };

    const handleKeyDown = (event: KeyboardEvent) => {
      if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'KeyW', 'KeyA', 'KeyS', 'KeyD', 'KeyE'].includes(event.code)) {
        sawKeyboardInput = true;
        syncFromMedia();
      }
    };

    syncFromMedia();

    coarseMq.addEventListener?.('change', syncFromMedia);
    anyCoarseMq.addEventListener?.('change', syncFromMedia);
    fineMq.addEventListener?.('change', syncFromMedia);
    window.addEventListener('pointerdown', handlePointerDown, { passive: true });
    window.addEventListener('keydown', handleKeyDown, { passive: true });

    return () => {
      coarseMq.removeEventListener?.('change', syncFromMedia);
      anyCoarseMq.removeEventListener?.('change', syncFromMedia);
      fineMq.removeEventListener?.('change', syncFromMedia);
      window.removeEventListener('pointerdown', handlePointerDown);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, []);

  return caps;
}
