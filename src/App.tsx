import React, { useEffect, useRef, useState } from 'react';

export interface SajuFormInput {
  name: string;
  gender: 'male' | 'female';
  calendar: 'solar' | 'lunar';
  birthYear: string;
  birthMonth: string;
  birthDay: string;
  birthHour: string;
}

export interface TarotCardItem {
  id: string;
  nameKo: string;
  nameEn: string;
  uprightMeaning: string;
  reversedMeaning: string;
  reversed: boolean;
  flipped: boolean;
}

export interface FortuneFullReading {
  inner_conflict: string;
  flow_and_warning: string;
  action_advice: string;
}

export interface FortuneReadingData {
  hook_text: string;
  full_reading: FortuneFullReading;
}

const TAROT_DECK: Array<{
  id: string;
  nameKo: string;
  nameEn: string;
  uprightMeaning: string;
  reversedMeaning: string;
}> = [
  {
    id: 'fool',
    nameKo: '광대 (The Fool)',
    nameEn: 'The Fool',
    uprightMeaning: '새로운 시작, 미지의 길, 계산 없는 도약',
    reversedMeaning: '무모함, 현실 회피, 방향 상실',
  },
  {
    id: 'magician',
    nameKo: '마법사 (The Magician)',
    nameEn: 'The Magician',
    uprightMeaning: '주도권, 실행력, 가진 자원의 활용',
    reversedMeaning: '말과 행동의 불일치, 기만, 우유부단함',
  },
  {
    id: 'high-priestess',
    nameKo: '여사제 (The High Priestess)',
    nameEn: 'The High Priestess',
    uprightMeaning: '직관, 내면의 침묵, 숨겨진 진실',
    reversedMeaning: '감정 억압, 직관 무시, 표면적 판단',
  },
  {
    id: 'empress',
    nameKo: '여황제 (The Empress)',
    nameEn: 'The Empress',
    uprightMeaning: '성장, 풍요, 관계의 무르익음',
    reversedMeaning: '과잉보호, 정체, 주도권 약화',
  },
  {
    id: 'emperor',
    nameKo: '황제 (The Emperor)',
    nameEn: 'The Emperor',
    uprightMeaning: '질서, 통제력, 현실적 책임과 기준',
    reversedMeaning: '경직됨, 독단, 통제 불능의 압박',
  },
  {
    id: 'hierophant',
    nameKo: '교황 (The Hierophant)',
    nameEn: 'The Hierophant',
    uprightMeaning: '전통, 원칙, 제도적 기준과 조언',
    reversedMeaning: '기존 틀 이탈, 관습에 대한 반발, 독자 노선',
  },
  {
    id: 'lovers',
    nameKo: '연인 (The Lovers)',
    nameEn: 'The Lovers',
    uprightMeaning: '선택, 가치관의 일치, 깊은 끌림',
    reversedMeaning: '갈등, 엇갈린 마음, 잘못된 타협',
  },
  {
    id: 'chariot',
    nameKo: '전차 (The Chariot)',
    nameEn: 'The Chariot',
    uprightMeaning: '돌파, 집중, 상반된 힘의 제어',
    reversedMeaning: '폭주, 중심 흔들림, 억지 추진',
  },
  {
    id: 'strength',
    nameKo: '힘 (Strength)',
    nameEn: 'Strength',
    uprightMeaning: '외유내강, 인내, 본능의 다스림',
    reversedMeaning: '기력 소진, 감정 폭발, 자존감 저하',
  },
  {
    id: 'hermit',
    nameKo: '은둔자 (The Hermit)',
    nameEn: 'The Hermit',
    uprightMeaning: '고립, 성찰, 혼자만의 해답 탐색',
    reversedMeaning: '과도한 단절, 외로움의 고착, 현실 도피',
  },
  {
    id: 'wheel-of-fortune',
    nameKo: '운명의 수레바퀴 (Wheel of Fortune)',
    nameEn: 'Wheel of Fortune',
    uprightMeaning: '국면 전환, 타이밍, 피할 수 없는 변화',
    reversedMeaning: '지연, 반복되는 패턴, 통제 밖 변수',
  },
  {
    id: 'justice',
    nameKo: '정의 (Justice)',
    nameEn: 'Justice',
    uprightMeaning: '인과응보, 냉정한 판단, 균형과 책임',
    reversedMeaning: '불공평, 판단 흐림, 책임 회피',
  },
  {
    id: 'hanged-man',
    nameKo: '매달린 사람 (The Hanged Man)',
    nameEn: 'The Hanged Man',
    uprightMeaning: '멈춤, 관점 전환, 희생과 대기',
    reversedMeaning: '헛수고, 갇힌 느낌, 불필요한 고집',
  },
  {
    id: 'death',
    nameKo: '죽음 (Death)',
    nameEn: 'Death',
    uprightMeaning: '단절과 끝, 완전한 전환, 미련 정리',
    reversedMeaning: '끝내지 못한 집착, 변화에 대한 두려움',
  },
  {
    id: 'tower',
    nameKo: '탑 (The Tower)',
    nameEn: 'The Tower',
    uprightMeaning: '급작스러운 균열, 환상의 붕괴, 충격적 변화',
    reversedMeaning: '예고된 파열음, 벼랑 끝 버티기',
  },
  {
    id: 'star',
    nameKo: '별 (The Star)',
    nameEn: 'The Star',
    uprightMeaning: '회복, 방향성, 길 위의 빛',
    reversedMeaning: '기대 상실, 회의감, 현실 감각 저하',
  },
];

const SAJU_STORAGE_KEY = 'arumdri_tarot_saju_v1';
const AD_DURATION_SEC = 15;

const DEFAULT_SAJU: SajuFormInput = {
  name: '',
  gender: 'female',
  calendar: 'solar',
  birthYear: '',
  birthMonth: '',
  birthDay: '',
  birthHour: '',
};

function drawThreeCards(): TarotCardItem[] {
  const pool = [...TAROT_DECK];
  for (let i = pool.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [pool[i], pool[j]] = [pool[j], pool[i]];
  }
  return pool.slice(0, 3).map((item, idx) => ({
    id: `${item.id}-${idx}-${Date.now()}`,
    nameKo: item.nameKo,
    nameEn: item.nameEn,
    uprightMeaning: item.uprightMeaning,
    reversedMeaning: item.reversedMeaning,
    reversed: Math.random() < 0.45,
    flipped: false,
  }));
}

export function App() {
  const [saju, setSaju] = useState<SajuFormInput>(() => {
    try {
      const saved = window.localStorage.getItem(SAJU_STORAGE_KEY);
      if (saved) {
        return { ...DEFAULT_SAJU, ...JSON.parse(saved) };
      }
    } catch {
      // 저장소 접근 제한 시 기본값 사용
    }
    return DEFAULT_SAJU;
  });

  const [question, setQuestion] = useState('');
  const [cards, setCards] = useState<TarotCardItem[]>(() => drawThreeCards());
  const [readingData, setReadingData] = useState<FortuneReadingData | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // 카드 뒤집기 및 15초 광고 -> 상세 풀이 공개 상태
  const [isHookRevealed, setIsHookRevealed] = useState(false);
  const [isAdPlaying, setIsAdPlaying] = useState(false);
  const [adSecondsLeft, setAdSecondsLeft] = useState(AD_DURATION_SEC);
  const [isFullReadingUnlocked, setIsFullReadingUnlocked] = useState(false);

  const adTimerRef = useRef<number | null>(null);

  useEffect(() => {
    try {
      window.localStorage.setItem(SAJU_STORAGE_KEY, JSON.stringify(saju));
    } catch {
      // 무시
    }
  }, [saju]);

  useEffect(() => {
    return () => {
      if (adTimerRef.current) {
        window.clearInterval(adTimerRef.current);
      }
    };
  }, []);

  const clearAdTimer = () => {
    if (adTimerRef.current) {
      window.clearInterval(adTimerRef.current);
      adTimerRef.current = null;
    }
  };

  const updateSajuField = <K extends keyof SajuFormInput>(
    field: K,
    value: SajuFormInput[K]
  ) => {
    setSaju((prev) => ({ ...prev, [field]: value }));
  };

  const handleRedrawCards = () => {
    clearAdTimer();
    setCards(drawThreeCards());
    setReadingData(null);
    setIsHookRevealed(false);
    setIsAdPlaying(false);
    setAdSecondsLeft(AD_DURATION_SEC);
    setIsFullReadingUnlocked(false);
    setErrorMsg(null);
  };

  // 초기 1회 API 호출로 hook_text와 full_reading을 한 번에 수신
  const handleAnalyzeSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);

    if (!saju.birthYear || !saju.birthMonth || !saju.birthDay) {
      setErrorMsg('사주 기반 풀이를 위해 생년월일(연·월·일)을 입력해 주세요.');
      return;
    }

    if (!question.trim()) {
      setErrorMsg('타로로 확인할 질문이나 현재 고민을 입력해 주세요.');
      return;
    }

    clearAdTimer();
    setIsLoading(true);
    setReadingData(null);
    setIsHookRevealed(false);
    setIsAdPlaying(false);
    setAdSecondsLeft(AD_DURATION_SEC);
    setIsFullReadingUnlocked(false);

    try {
      const formattedCards = cards.map((c) => ({
        nameKo: c.nameKo,
        nameEn: c.nameEn,
        reversed: c.reversed,
        meaning: c.reversed ? c.reversedMeaning : c.uprightMeaning,
      }));

      const res = await fetch('/api/fortune', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          type: 'tarot',
          payload: {
            saju: {
              name: saju.name.trim() || undefined,
              gender: saju.gender,
              calendar: saju.calendar,
              birthYear: Number(saju.birthYear),
              birthMonth: Number(saju.birthMonth),
              birthDay: Number(saju.birthDay),
              birthHour: saju.birthHour !== '' ? Number(saju.birthHour) : undefined,
            },
            question: question.trim(),
            cards: formattedCards,
            reader: {
              name: '루나',
              nameEn: 'LUNA',
              personality: '냉철한 통찰과 단정적 화법으로 속사정과 충돌을 꿰뚫는 상담가',
            },
          },
        }),
      });

      const data = await res.json();
      if (!res.ok) {
        throw new Error(data?.error || '점괘 분석 중 오류가 발생했습니다.');
      }

      if (!data?.hook_text || !data?.full_reading) {
        throw new Error('응답 데이터 형식이 올바르지 않습니다.');
      }

      setReadingData({
        hook_text: data.hook_text,
        full_reading: data.full_reading,
      });
    } catch (err: any) {
      setErrorMsg(err?.message || '점괘를 불러오지 못했습니다.');
    } finally {
      setIsLoading(false);
    }
  };

  // 카드 뒤집기 시 추가 API 호출 없이 즉시 hook_text 노출
  const handleFlipCard = (cardId: string) => {
    setCards((prev) => {
      const next = prev.map((c) => (c.id === cardId ? { ...c, flipped: true } : c));
      if (next.some((c) => c.flipped) && readingData?.hook_text) {
        setIsHookRevealed(true);
      }
      return next;
    });
  };

  const handleFlipAllCards = () => {
    setCards((prev) => prev.map((c) => ({ ...c, flipped: true })));
    if (readingData?.hook_text) {
      setIsHookRevealed(true);
    }
  };

  // 15초 광고 시청 후 미리 받아둔 full_reading 공개
  const handleStartFifteenSecAd = () => {
    if (!readingData?.full_reading || isAdPlaying || isFullReadingUnlocked) return;

    clearAdTimer();
    setIsAdPlaying(true);
    setAdSecondsLeft(AD_DURATION_SEC);

    adTimerRef.current = window.setInterval(() => {
      setAdSecondsLeft((prev) => {
        if (prev <= 1) {
          clearAdTimer();
          setIsAdPlaying(false);
          setIsFullReadingUnlocked(true);
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
  };

  return (
    <div className="min-h-screen bg-neutral-100 text-neutral-900 py-8 px-4">
      <div className="max-w-xl mx-auto space-y-6">
        <header className="space-y-1">
          <h1 className="text-2xl font-bold tracking-tight">
            사주 기반 타로 점괘
          </h1>
          <p className="text-sm text-neutral-600">
            사주 기질을 기준으로 현재 카드의 흐름과 내면의 충돌을 읽어냅니다.
          </p>
        </header>

        <form
          onSubmit={handleAnalyzeSubmit}
          className="rounded-2xl border border-neutral-200 bg-white p-5 space-y-5 shadow-sm"
        >
          {/* 1. 사주 풀이 입력란 (질문 입력란 위쪽 배치) */}
          <section className="rounded-xl border border-neutral-200 bg-neutral-50 p-4 space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-bold text-neutral-900">
                사주 정보 입력 (해석 기준)
              </h2>
              <span className="text-xs text-neutral-500">기질·흐름 토대</span>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-neutral-700 mb-1">
                  이름 (선택)
                </label>
                <input
                  type="text"
                  value={saju.name}
                  onChange={(e) => updateSajuField('name', e.target.value)}
                  placeholder="이름 입력"
                  className="w-full rounded-lg border border-neutral-300 bg-white px-3 py-2 text-sm"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-neutral-700 mb-1">
                  성별
                </label>
                <div className="grid grid-cols-2 gap-1.5">
                  <button
                    type="button"
                    onClick={() => updateSajuField('gender', 'female')}
                    className={`rounded-lg border py-2 text-xs font-semibold ${
                      saju.gender === 'female'
                        ? 'border-neutral-900 bg-neutral-900 text-white'
                        : 'border-neutral-300 bg-white text-neutral-700'
                    }`}
                  >
                    여성
                  </button>
                  <button
                    type="button"
                    onClick={() => updateSajuField('gender', 'male')}
                    className={`rounded-lg border py-2 text-xs font-semibold ${
                      saju.gender === 'male'
                        ? 'border-neutral-900 bg-neutral-900 text-white'
                        : 'border-neutral-300 bg-white text-neutral-700'
                    }`}
                  >
                    남성
                  </button>
                </div>
              </div>
            </div>

            <div className="grid grid-cols-4 gap-2">
              <div>
                <label className="block text-xs font-medium text-neutral-700 mb-1">
                  양력/음력
                </label>
                <select
                  value={saju.calendar}
                  onChange={(e) =>
                    updateSajuField('calendar', e.target.value as 'solar' | 'lunar')
                  }
                  className="w-full rounded-lg border border-neutral-300 bg-white px-2 py-2 text-sm"
                >
                  <option value="solar">양력</option>
                  <option value="lunar">음력</option>
                </select>
              </div>

              <div>
                <label className="block text-xs font-medium text-neutral-700 mb-1">
                  출생 연도
                </label>
                <input
                  type="number"
                  min={1920}
                  max={2030}
                  value={saju.birthYear}
                  onChange={(e) => updateSajuField('birthYear', e.target.value)}
                  placeholder="1990"
                  className="w-full rounded-lg border border-neutral-300 bg-white px-2.5 py-2 text-sm"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-neutral-700 mb-1">
                  월
                </label>
                <input
                  type="number"
                  min={1}
                  max={12}
                  value={saju.birthMonth}
                  onChange={(e) => updateSajuField('birthMonth', e.target.value)}
                  placeholder="5"
                  className="w-full rounded-lg border border-neutral-300 bg-white px-2.5 py-2 text-sm"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-neutral-700 mb-1">
                  일
                </label>
                <input
                  type="number"
                  min={1}
                  max={31}
                  value={saju.birthDay}
                  onChange={(e) => updateSajuField('birthDay', e.target.value)}
                  placeholder="15"
                  className="w-full rounded-lg border border-neutral-300 bg-white px-2.5 py-2 text-sm"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-neutral-700 mb-1">
                태어난 시간 (시)
              </label>
              <select
                value={saju.birthHour}
                onChange={(e) => updateSajuField('birthHour', e.target.value)}
                className="w-full rounded-lg border border-neutral-300 bg-white px-3 py-2 text-sm"
              >
                <option value="">시간 모름 / 미입력</option>
                {Array.from({ length: 24 }, (_, hour) => (
                  <option key={hour} value={String(hour)}>
                    {String(hour).padStart(2, '0')}:00 ({hour}시)
                  </option>
                ))}
              </select>
            </div>
          </section>

          {/* 2. 기존 타로 질문 입력란 */}
          <section className="space-y-2">
            <label
              htmlFor="question-input"
              className="block text-sm font-bold text-neutral-900"
            >
              타로 질문 입력
            </label>
            <textarea
              id="question-input"
              rows={3}
              value={question}
              onChange={(e) => setQuestion(e.target.value)}
              placeholder="지금 가장 답답하거나 결정이 필요한 상황·질문을 입력하세요."
              className="w-full rounded-xl border border-neutral-300 bg-white p-3 text-sm focus:border-neutral-900 focus:outline-none"
            />
          </section>

          {errorMsg && (
            <p className="text-xs font-semibold text-red-600">{errorMsg}</p>
          )}

          <button
            type="submit"
            disabled={isLoading}
            className="w-full rounded-xl bg-neutral-900 py-3.5 px-4 text-sm font-semibold text-white hover:bg-neutral-800 disabled:opacity-50 transition"
          >
            {isLoading ? '사주와 카드 흐름 분석 중...' : '점괘 결과 준비하기'}
          </button>
        </form>

        {/* 3. 타로 카드 뒤집기 영역 */}
        <section className="rounded-2xl border border-neutral-200 bg-white p-5 space-y-4 shadow-sm">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-bold text-neutral-900">
              뽑힌 타로 카드 (3장)
            </h2>
            <div className="flex items-center gap-3">
              {readingData && !cards.every((c) => c.flipped) && (
                <button
                  type="button"
                  onClick={handleFlipAllCards}
                  className="text-xs font-medium underline text-neutral-600 hover:text-neutral-900"
                >
                  모두 뒤집기
                </button>
              )}
              <button
                type="button"
                onClick={handleRedrawCards}
                className="text-xs font-medium underline text-neutral-600 hover:text-neutral-900"
              >
                카드 다시 뽑기
              </button>
            </div>
          </div>

          <div className="grid grid-cols-3 gap-3">
            {cards.map((card, index) => (
              <button
                key={card.id}
                type="button"
                onClick={() => handleFlipCard(card.id)}
                className={`h-36 rounded-xl border p-3 text-center transition flex flex-col items-center justify-center ${
                  card.flipped
                    ? 'bg-neutral-900 text-white border-neutral-900'
                    : 'bg-neutral-100 text-neutral-800 border-neutral-300 hover:bg-neutral-200'
                }`}
              >
                {card.flipped ? (
                  <>
                    <span className="text-[11px] text-amber-300 mb-1">
                      {card.reversed ? '역방향' : '정방향'}
                    </span>
                    <span className="text-xs font-bold leading-snug">
                      {card.nameKo}
                    </span>
                  </>
                ) : (
                  <>
                    <span className="text-xs text-neutral-500 mb-1">
                      카드 {index + 1}
                    </span>
                    <span className="text-sm font-semibold">뒤집기</span>
                  </>
                )}
              </button>
            ))}
          </div>

          {readingData && !isHookRevealed && (
            <p className="text-xs text-neutral-500">
              점괘가 준비되었습니다. 카드를 누르면 즉시 핵심 통찰 문구가 나타납니다.
            </p>
          )}
        </section>

        {/* 4. 카드 뒤집기 즉시 노출되는 hook_text */}
        {isHookRevealed && readingData?.hook_text && (
          <section className="rounded-2xl border border-neutral-800 bg-neutral-950 text-white p-5 space-y-2 shadow-sm">
            <div className="text-xs font-semibold tracking-wider text-amber-300">
              즉시 통찰 (HOOK)
            </div>
            <p className="text-base font-medium leading-relaxed">
              {readingData.hook_text}
            </p>
          </section>
        )}

        {/* 5. 15초 광고 시청 버튼 */}
        {isHookRevealed && readingData?.full_reading && !isFullReadingUnlocked && (
          <section className="rounded-2xl border border-neutral-200 bg-white p-5 space-y-3 shadow-sm">
            <p className="text-sm text-neutral-700 leading-relaxed">
              사주 기질과 카드 흐름의 충돌 분석, 다가올 경고와 당장 취할 현실적 대처법이 준비되었습니다.
            </p>

            {!isAdPlaying ? (
              <button
                type="button"
                onClick={handleStartFifteenSecAd}
                className="w-full rounded-xl bg-neutral-900 py-3.5 px-4 text-sm font-semibold text-white hover:bg-neutral-800 transition"
              >
                15초 광고 보고 상세 풀이 및 조언 확인하기
              </button>
            ) : (
              <div className="w-full rounded-xl border border-amber-400 bg-amber-50 py-3.5 px-4 text-center text-sm font-semibold text-amber-900">
                광고 시청 중... {adSecondsLeft}초 남았습니다
              </div>
            )}
          </section>
        )}

        {/* 6. 광고 완료 후 공개되는 full_reading 상세 풀이 */}
        {isFullReadingUnlocked && readingData?.full_reading && (
          <section className="space-y-4">
            <div className="rounded-2xl border border-neutral-200 bg-white p-5 space-y-2 shadow-sm">
              <h3 className="text-sm font-bold text-neutral-900">
                내면의 갈등과 사주·카드 충돌 분석
              </h3>
              <p className="text-sm leading-relaxed text-neutral-800 whitespace-pre-line">
                {readingData.full_reading.inner_conflict}
              </p>
            </div>

            <div className="rounded-2xl border border-neutral-200 bg-white p-5 space-y-2 shadow-sm">
              <h3 className="text-sm font-bold text-neutral-900">
                상황의 흐름과 현실적 경고
              </h3>
              <p className="text-sm leading-relaxed text-neutral-800 whitespace-pre-line">
                {readingData.full_reading.flow_and_warning}
              </p>
            </div>

            <div className="rounded-2xl border border-neutral-900 bg-white p-5 space-y-2 shadow-sm">
              <h3 className="text-sm font-bold text-neutral-900">
                지금 당장 취할 현실적 대처법
              </h3>
              <p className="text-sm leading-relaxed text-neutral-900 whitespace-pre-line">
                {readingData.full_reading.action_advice}
              </p>
            </div>
          </section>
        )}
      </div>
    </div>
  );
}

export default App;
