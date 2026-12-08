import { SajuFormInput, TarotCardPayload } from '../components/SajuTarotInputForm';

export interface FortuneFullReading {
  inner_conflict: string;
  flow_and_warning: string;
  action_advice: string;
}

export interface FortuneReadingData {
  hook_text: string;
  full_reading: FortuneFullReading;
}

export async function requestSajuBasedTarotReading(params: {
  saju: SajuFormInput;
  question: string;
  cards: TarotCardPayload[];
  reader?: {
    name: string;
    nameEn: string;
    personality: string;
  };
}): Promise<FortuneReadingData> {
  const res = await fetch('/api/fortune', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      type: 'tarot',
      payload: {
        saju: {
          name: params.saju.name,
          gender: params.saju.gender,
          calendar: params.saju.calendar,
          birthYear: params.saju.birthYear ? Number(params.saju.birthYear) : undefined,
          birthMonth: params.saju.birthMonth ? Number(params.saju.birthMonth) : undefined,
          birthDay: params.saju.birthDay ? Number(params.saju.birthDay) : undefined,
          birthHour:
            params.saju.birthHour !== '' ? Number(params.saju.birthHour) : undefined,
        },
        question: params.question,
        cards: params.cards,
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
