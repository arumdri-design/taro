import React, { useEffect, useRef, useState } from 'react';
import { FortuneReadingData } from '../services/fortuneClient';

interface CardItem {
  id: string;
  nameKo: string;
  reversed?: boolean;
  flipped: boolean;
}

interface FortuneFlipReadingViewProps {
  readingData: FortuneReadingData | null;
  isLoadingReading: boolean;
  initialCards: CardItem[];
  /** 실제 AdMob/AdSense/앱 광고 SDK 연결 시 콜백으로 대체 */
  onRequestAd?: () => Promise<boolean>;
}

const AD_DURATION_SEC = 15;

export const FortuneFlipReadingView: React.FC<FortuneFlipReadingViewProps> = ({
  readingData,
  isLoadingReading,
  initialCards,
  onRequestAd,
}) => {
  const [cards, setCards] = useState<CardItem[]>(initialCards);
  const [isHookRevealed, setIsHookRevealed] = useState(false);
  const [isAdPlaying, setIsAdPlaying] = useState(false);
  const [adSecondsLeft, setAdSecondsLeft] = useState(AD_DURATION_SEC);
  const [isFullReadingUnlocked, setIsFullReadingUnlocked] = useState(false);
  const timerRef = useRef<number | null>(null);

  useEffect(() => {
    setCards(initialCards);
    setIsHookRevealed(false);
    setIsAdPlaying(false);
    setAdSecondsLeft(AD_DURATION_SEC);
    setIsFullReadingUnlocked(false);
  }, [initialCards, readingData]);

  useEffect(() => {
    return () => {
      if (timerRef.current) {
        window.clearInterval(timerRef.current);
      }
    };
  }, []);

  // 1) 카드 뒤집기: API를 다시 호출하지 않고 즉시 카드 뒤집기 + hook_text 노출
  const handleFlipCard = (cardId: string) => {
    setCards((prev) => {
      const next = prev.map((c) => (c.id === cardId ? { ...c, flipped: true } : c));
      const anyFlipped = next.some((c) => c.flipped);
      if (anyFlipped && readingData?.hook_text) {
        setIsHookRevealed(true);
      }
      return next;
    });
  };

  // 모든 카드를 한 번에 뒤집는 편의 버튼
  const handleFlipAllCards = () => {
    setCards((prev) => prev.map((c) => ({ ...c, flipped: true })));
    if (readingData?.hook_text) {
      setIsHookRevealed(true);
    }
  };

  // 2 & 3) 15초 광고 시청 후 미리 받아둔 full_reading 노출
  const handleStartAdForFullReading = async () => {
    if (!readingData?.full_reading || isAdPlaying || isFullReadingUnlocked) return;

    // 외부 광고 SDK 핸들러가 주입된 경우 우선 실행
    if (onRequestAd) {
      setIsAdPlaying(true);
      try {
        const completed = await onRequestAd();
        if (completed) {
          setIsFullReadingUnlocked(true);
        }
      } finally {
        setIsAdPlaying(false);
      }
      return;
    }

    // 기본 15초 광고 시청 시뮬레이션/타이머
    setIsAdPlaying(true);
    setAdSecondsLeft(AD_DURATION_SEC);

    timerRef.current = window.setInterval(() => {
      setAdSecondsLeft((prev) => {
        if (prev <= 1) {
          if (timerRef.current) {
            window.clearInterval(timerRef.current);
            timerRef.current = null;
          }
          setIsAdPlaying(false);
          setIsFullReadingUnlocked(true);
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
  };

  const allFlipped = cards.length > 0 && cards.every((c) => c.flipped);

  return (
    <div className="space-y-6">
      {/* 카드 영역 */}
      <div className="space-y-3">
        <div className="flex items-center justify-between">
          <span className="text-sm font-medium text-neutral-600">
            카드를 눌러 뒤집어 보세요
          </span>
          {!allFlipped && (
            <button
              type="button"
              onClick={handleFlipAllCards}
              className="text-xs underline text-neutral-500 hover:text-neutral-800"
            >
              카드 전체 뒤집기
            </button>
          )}
        </div>

        <div className="grid grid-cols-3 gap-3">
          {cards.map((card, index) => (
            <button
              key={card.id}
              type="button"
              onClick={() => handleFlipCard(card.id)}
              className={`h-32 rounded-xl border p-3 text-center transition flex flex-col items-center justify-center ${
                card.flipped
                  ? 'bg-neutral-900 text-white border-neutral-900'
                  : 'bg-neutral-100 text-neutral-700 border-neutral-300 hover:bg-neutral-200'
              }`}
            >
              {card.flipped ? (
                <>
                  <span className="text-[11px] opacity-70 mb-1">
                    {card.reversed ? '역방향' : '정방향'}
                  </span>
                  <span className="font-semibold text-sm leading-snug">
                    {card.nameKo}
                  </span>
                </>
              ) : (
                <>
                  <span className="text-xs opacity-60 mb-1">#{index + 1}</span>
                  <span className="text-sm font-medium">뒤집기</span>
                </>
              )}
            </button>
          ))}
        </div>
      </div>

      {/* 1단계: 카드 뒤집기 즉시 노출되는 Hook 문구 */}
      {isLoadingReading && (
        <div className="rounded-xl border border-neutral-200 p-4 text-sm text-neutral-500">
          내면의 흐름과 기질을 분석하는 중입니다...
        </div>
      )}

      {isHookRevealed && readingData?.hook_text && (
        <div className="rounded-2xl border border-neutral-800 bg-neutral-950 text-white p-5 space-y-2">
          <div className="text-xs tracking-wide uppercase text-amber-300 font-semibold">
            핵심 통찰
          </div>
          <p className="text-base leading-relaxed font-medium">
            {readingData.hook_text}
          </p>
        </div>
      )}

      {/* 2단계: 15초 광고 시청 유도 버튼 / 진행 상태 */}
      {isHookRevealed && readingData?.full_reading && !isFullReadingUnlocked && (
        <div className="rounded-2xl border border-neutral-200 bg-neutral-50 p-5 space-y-3">
          <p className="text-sm text-neutral-700 leading-relaxed">
            타고난 기질과 현재 흐름의 충돌 지점, 다가올 경고와 당장 해야 할 대처법이 준비되었습니다.
          </p>

          {!isAdPlaying ? (
            <button
              type="button"
              onClick={handleStartAdForFullReading}
              className="w-full rounded-xl bg-neutral-900 text-white py-3.5 px-4 text-sm font-semibold hover:bg-neutral-800 transition"
            >
              15초 광고 보고 상세 풀이 및 조언 확인하기
            </button>
          ) : (
            <div className="w-full rounded-xl border border-amber-400 bg-amber-50 py-3.5 px-4 text-center text-sm font-semibold text-amber-900">
              광고 재생 중... {adSecondsLeft}초 후 상세 풀이가 열립니다
            </div>
          )}
        </div>
      )}

      {/* 3단계: 광고 시청 완료 후 공개되는 심층 전체 풀이 */}
      {isFullReadingUnlocked && readingData?.full_reading && (
        <div className="space-y-4">
          <section className="rounded-2xl border border-neutral-200 bg-white p-5 space-y-2">
            <h3 className="text-sm font-bold text-neutral-900">
              1. 내면의 갈등과 기질·흐름의 충돌
            </h3>
            <p className="text-sm leading-relaxed text-neutral-800 whitespace-pre-line">
              {readingData.full_reading.inner_conflict}
            </p>
          </section>

          <section className="rounded-2xl border border-neutral-200 bg-white p-5 space-y-2">
            <h3 className="text-sm font-bold text-neutral-900">
              2. 상황의 흐름과 현실적 경고
            </h3>
            <p className="text-sm leading-relaxed text-neutral-800 whitespace-pre-line">
              {readingData.full_reading.flow_and_warning}
            </p>
          </section>

          <section className="rounded-2xl border border-neutral-900 bg-neutral-50 p-5 space-y-2">
            <h3 className="text-sm font-bold text-neutral-900">
              3. 지금 당장 취할 현실적 대처법
            </h3>
            <p className="text-sm leading-relaxed text-neutral-900 whitespace-pre-line">
              {readingData.full_reading.action_advice}
            </p>
          </section>
        </div>
      )}
    </div>
  );
};
