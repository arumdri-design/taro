export interface FortuneFullReading {
  inner_conflict: string;
  flow_and_warning: string;
  action_advice: string;
}

export interface FortuneReadingData {
  hook_text: string;
  full_reading: FortuneFullReading;
}

export interface RequestFortuneParams {
  type: 'tarot' | 'saju';
  question?: string;
  cards?: Array<{
    reversed?: boolean;
    meaning?: string;
    card?: {
      nameKo?: string;
      nameEn?: string;
      upright?: { meaning?: string };
      reversed?: { meaning?: string };
    };
  }>;
  sajuInput?: {
    name?: string;
    gender?: 'male' | 'female';
    birthYear?: number | string;
    birthMonth?: number | string;
    birthDay?: number | string;
    birthHour?: number | string;
    calendar?: 'solar' | 'lunar';
  };
  reader?: {
    name: string;
    nameEn: string;
    personality: string;
  };
}

export async function fetchStructuredFortune(
  params: RequestFortuneParams
): Promise<FortuneReadingData> {
  const res = await fetch('/api/fortune', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      type: params.type,
      payload: {
        question: params.question,
        cards: params.cards,
        input: params.sajuInput,
        reader: params.reader,
      },
    }),
  });

  const data = await res.json();
  if (!res.ok) {
    throw new Error(data?.error || '운세 데이터를 불러오지 못했습니다.');
  }

  return data as FortuneReadingData;
}
