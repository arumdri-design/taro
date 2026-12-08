import { useCallback, useEffect, useRef, useState } from 'react';

interface UseRewardedAdGateOptions {
  /** 테스트 시뮬레이션 대기 시간(ms). 실제 SDK 연동 시 SDK 콜백으로 대체 */
  simulatedDurationMs?: number;
  /** 연속 광고 노출 최소 간격(ms). 0이면 제한 없음 */
  cooldownMs?: number;
}

interface StartAdOptions {
  onRewarded: () => void;
  onDismissedOrFailed?: (reason: 'dismissed' | 'failed' | 'cooldown') => void;
}

/**
 * 웹 테스트 단계에서는 광고 재생 흐름을 시뮬레이션하고,
 * 추후 모바일(Capacitor + AdMob 등) 패키징 시 실제 광고 SDK 호출로 교체할 수 있도록 분리한 훅입니다.
 */
export function useRewardedAdGate(options: UseRewardedAdGateOptions = {}) {
  const { simulatedDurationMs = 3000, cooldownMs = 0 } = options;

  const [isAdPlaying, setIsAdPlaying] = useState(false);
  const [elapsedSec, setElapsedSec] = useState(0);

  const timerRef = useRef<number | null>(null);
  const lastCompletedAtRef = useRef<number>(0);

  const clearTimers = useCallback(() => {
    if (timerRef.current !== null) {
      window.clearInterval(timerRef.current);
      timerRef.current = null;
    }
  }, []);

  useEffect(() => {
    return () => {
      clearTimers();
    };
  }, [clearTimers]);

  const cancelAd = useCallback(() => {
    clearTimers();
    setIsAdPlaying(false);
    setElapsedSec(0);
  }, [clearTimers]);

  const startAd = useCallback(
    ({ onRewarded, onDismissedOrFailed }: StartAdOptions) => {
      if (isAdPlaying) return;

      if (cooldownMs > 0) {
        const now = Date.now();
        if (now - lastCompletedAtRef.current < cooldownMs) {
          onDismissedOrFailed?.('cooldown');
          return;
        }
      }

      clearTimers();
      setIsAdPlaying(true);
      setElapsedSec(0);

      const startedAt = Date.now();

      // TODO: 모바일 앱 패키징 시 이 구간을 실제 AdMob 광고 로드/표시 및
      // 보상 지급(onAdRewarded) / 닫힘(onAdDismissed) 이벤트 리스너로 교체하세요.
      timerRef.current = window.setInterval(() => {
        const currentElapsed = Date.now() - startedAt;
        setElapsedSec(Math.floor(currentElapsed / 1000));

        if (currentElapsed >= simulatedDurationMs) {
          clearTimers();
          lastCompletedAtRef.current = Date.now();
          setIsAdPlaying(false);
          setElapsedSec(0);
          onRewarded();
        }
      }, 250);
    },
    [isAdPlaying, cooldownMs, clearTimers, simulatedDurationMs]
  );

  return {
    isAdPlaying,
    elapsedSec,
    startAd,
    cancelAd,
  };
}
