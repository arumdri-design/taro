import React, { useEffect, useState } from 'react';
import { FortuneReadingData } from '../services/fortuneClient';

export interface SajuFormInput {
  name: string;
  gender: 'male' | 'female';
  calendar: 'solar' | 'lunar';
  birthYear: string;
  birthMonth: string;
  birthDay: string;
  birthHour: string; // '0'~'23' 또는 ''(모름/미입력)
}

export interface TarotCardPayload {
  id: string;
  nameKo: string;
  nameEn?: string;
  reversed?: boolean;
  meaning?: string;
  card?: {
    nameKo?: string;
    nameEn?: string;
    upright?: { meaning?: string };
    reversed?: { meaning?: string };
  };
}

interface SajuTarotInputFormProps {
  selectedCards: TarotCardPayload[];
  isSubmitting: boolean;
  onSubmitReading: (data: {
    saju: SajuFormInput;
    question: string;
    cards: TarotCardPayload[];
  }) => Promise<void> | void;
  readingData: FortuneReadingData | null;
}

const SAJU_STORAGE_KEY = 'saved_saju_input_v1';

const DEFAULT_SAJU: SajuFormInput = {
  name: '',
  gender: 'female',
  calendar: 'solar',
  birthYear: '',
  birthMonth: '',
  birthDay: '',
  birthHour: '',
};

export const SajuTarotInputForm: React.FC<SajuTarotInputFormProps> = ({
  selectedCards,
  isSubmitting,
  onSubmitReading,
  readingData,
}) => {
  const [saju, setSaju] = useState<SajuFormInput>(() => {
    try {
      const saved = window.localStorage.getItem(SAJU_STORAGE_KEY);
      if (saved) {
        return { ...DEFAULT_SAJU, ...JSON.parse(saved) };
      }
    } catch {
      // 저장소 접근 불가 시 기본값 사용
    }
    return DEFAULT_SAJU;
  });

  const [question, setQuestion] = useState('');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    try {
      window.localStorage.setItem(SAJU_STORAGE_KEY, JSON.stringify(saju));
    } catch {
      // 무시
    }
  }, [saju]);

  const updateSajuField = <K extends keyof SajuFormInput>(
    field: K,
    value: SajuFormInput[K]
  ) => {
    setSaju((prev) => ({ ...prev, [field]: value }));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);

    if (!saju.birthYear || !saju.birthMonth || !saju.birthDay) {
      setErrorMsg('사주 기반 풀이를 위해 생년월일(연·월·일)을 입력해 주세요.');
      return;
    }

    if (!question.trim()) {
      setErrorMsg('타로로 물어볼 질문이나 현재 고민을 입력해 주세요.');
      return;
    }

    if (!selectedCards || selectedCards.length === 0) {
      setErrorMsg('먼저 타로 카드를 선택해 주세요.');
      return;
    }

    await onSubmitReading({
      saju,
      question: question.trim(),
      cards: selectedCards,
    });
  };

  return (
    <form onSubmit={handleSubmit} className="space-y-5">
      {/* 1. 사주 풀이 입력란 (타로 질문 입력란 위쪽 배치) */}
      <section className="rounded-2xl border border-neutral-200 bg-neutral-50 p-4 space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-bold text-neutral-900">
            사주 정보 입력 (해석 기준)
          </h2>
          <span className="text-xs text-neutral-500">
            타고난 기질 위에 타로 흐름을 읽습니다
          </span>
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
              placeholder="예: 홍길동"
              className="w-full rounded-lg border border-neutral-300 bg-white px-3 py-2 text-sm text-neutral-900"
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
              className="w-full rounded-lg border border-neutral-300 bg-white px-2 py-2 text-sm text-neutral-900"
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
              className="w-full rounded-lg border border-neutral-300 bg-white px-2.5 py-2 text-sm text-neutral-900"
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
              className="w-full rounded-lg border border-neutral-300 bg-white px-2.5 py-2 text-sm text-neutral-900"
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
              className="w-full rounded-lg border border-neutral-300 bg-white px-2.5 py-2 text-sm text-neutral-900"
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
            className="w-full rounded-lg border border-neutral-300 bg-white px-3 py-2 text-sm text-neutral-900"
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

      {/* 2. 기존 타로 질문 입력란 (사주 입력란 아래 배치) */}
      <section className="space-y-2">
        <label
          htmlFor="tarot-question-input"
          className="block text-sm font-bold text-neutral-900"
        >
          타로 질문 입력
        </label>
        <textarea
          id="tarot-question-input"
          rows={3}
          value={question}
          onChange={(e) => setQuestion(e.target.value)}
          placeholder="지금 가장 답답하거나 결정이 필요한 상황·질문을 적어주세요."
          className="w-full rounded-xl border border-neutral-300 bg-white p-3 text-sm text-neutral-900 focus:border-neutral-900 focus:outline-none"
        />
      </section>

      {errorMsg && (
        <p className="text-xs font-medium text-red-600">{errorMsg}</p>
      )}

      {/* 타로 점괘 요청 버튼 (별도 '사주팔자로 알아보기' 버튼 없음) */}
      <button
        type="submit"
        disabled={isSubmitting}
        className="w-full rounded-xl bg-neutral-900 py-3.5 px-4 text-sm font-semibold text-white hover:bg-neutral-800 disabled:opacity-50 transition"
      >
        {isSubmitting ? '사주와 카드의 흐름을 분석 중...' : '사주 기반 타로 점괘 보기'}
      </button>

      {/* 응답 확인용 Hook 미리보기 */}
      {readingData?.hook_text && (
        <div className="rounded-xl border border-neutral-200 bg-neutral-50 p-3 text-xs text-neutral-700">
          후킹 문구 준비 완료: {readingData.hook_text}
        </div>
      )}
    </form>
  );
};
