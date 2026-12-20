import type { Reader } from '@/data/readers';
import type { SajuInput } from '@/data/sajuTypes';
import type { TarotCard } from '@/data/tarotCards';

export interface DrawnCard {
  card: TarotCard;
  reversed: boolean;
}

export interface SajuReadingRequest extends SajuInput {
  readingMode?: 'fundamental_saju_with_today_fact';
  todayQuestion?: string;
}

export interface TarotReadingRequest {
  question: string;
  cards: DrawnCard[];
  saju?: SajuInput;
  reader: Reader;
}

export interface FortuneFullReading {
  inner_conflict: string;
  flow_and_warning: string;
  action_advice: string;
  today_fortune_fact?: string;
}

export interface SajuFortuneBreakdown {
  career_and_business: string;
  wealth_fortune: string;
  love_and_marriage: string;
  personality_strengths: string;
  personality_cautions: string;
}

export interface FortuneReadingResponse {
  hook_text: string;
  saju_overview?: SajuFortuneBreakdown;
  full_reading: FortuneFullReading;
}

function getFortuneEndpoint(): string {
  const envUrl =
    typeof import.meta !== 'undefined' && import.meta.env
      ? (import.meta.env.VITE_FORTUNE_API_URL as string | undefined)
      : undefined;
  if (envUrl && envUrl.trim()) return envUrl.trim();
  return '/api/fortune';
}

function extractJsonObject(rawText: string): Record<string, unknown> {
  const trimmed = rawText
    .trim()
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();

  try {
    return JSON.parse(trimmed) as Record<string, unknown>;
  } catch {
    const start = trimmed.indexOf('{');
    const end = trimmed.lastIndexOf('}');
    if (start !== -1 && end > start) {
      return JSON.parse(trimmed.slice(start, end + 1)) as Record<string, unknown>;
    }
    throw new Error('JSON 형식으로 응답을 파싱할 수 없습니다.');
  }
}

function normalizeFortuneResponse(
  raw: unknown,
  fallbackQuestion = ''
): FortuneReadingResponse {
  const obj =
    typeof raw === 'string'
      ? extractJsonObject(raw)
      : raw && typeof raw === 'object'
        ? (raw as Record<string, unknown>)
        : {};

  const nested =
    (obj.data && typeof obj.data === 'object'
      ? (obj.data as Record<string, unknown>)
      : obj.result && typeof obj.result === 'object'
        ? (obj.result as Record<string, unknown>)
        : obj) as Record<string, unknown>;

  const fr = (nested.full_reading ?? {}) as Record<string, unknown>;
  const ov =
    nested.saju_overview && typeof nested.saju_overview === 'object'
      ? (nested.saju_overview as Record<string, unknown>)
      : undefined;

  const hookText =
    typeof nested.hook_text === 'string' && nested.hook_text.trim()
      ? nested.hook_text.trim()
      : fallbackQuestion
        ? `"${fallbackQuestion}"와 관련해 지금은 겉으로 보이는 조건보다 내부 변수와 힘의 균형이 먼저 움직이는 상태입니다. 앞으로 몇 개월 안에 어떤 분기점이 열릴지 확인해 보세요.`
        : '현재 판세와 앞으로의 분기점을 짚어드립니다.';

  const sajuOverview: SajuFortuneBreakdown | undefined = ov
    ? {
        career_and_business: String(ov.career_and_business ?? '').trim(),
        wealth_fortune: String(ov.wealth_fortune ?? '').trim(),
        love_and_marriage: String(ov.love_and_marriage ?? '').trim(),
        personality_strengths: String(ov.personality_strengths ?? '').trim(),
        personality_cautions: String(ov.personality_cautions ?? '').trim(),
      }
    : undefined;

  return {
    hook_text: hookText,
    saju_overview: sajuOverview,
    full_reading: {
      inner_conflict: String(fr.inner_conflict ?? nested.inner_conflict ?? '').trim(),
      flow_and_warning: String(fr.flow_and_warning ?? nested.flow_and_warning ?? '').trim(),
      action_advice: String(fr.action_advice ?? nested.action_advice ?? '').trim(),
      today_fortune_fact: String(
        fr.today_fortune_fact ?? nested.today_fortune_fact ?? ''
      ).trim(),
    },
  };
}

async function postFortuneApi(body: Record<string, unknown>): Promise<unknown> {
  const endpoint = getFortuneEndpoint();
  const res = await fetch(endpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const message =
      typeof (data as { error?: unknown })?.error === 'string'
        ? (data as { error: string }).error
        : `풀이 요청 실패 (HTTP ${res.status})`;
    throw new Error(message);
  }
  return data;
}

async function callGeminiDirect(
  systemPrompt: string,
  userPrompt: string,
  apiKey: string
): Promise<unknown> {
  if (!apiKey || apiKey === 'server-managed') {
    throw new Error('서버 API 호출에 실패했으며 클라이언트 Gemini API 키가 없습니다.');
  }

  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${encodeURIComponent(apiKey)}`;
  const res = await fetch(endpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      systemInstruction: { parts: [{ text: systemPrompt }] },
      contents: [{ role: 'user', parts: [{ text: userPrompt }] }],
      generationConfig: {
        temperature: 0.65,
        responseMimeType: 'application/json',
      },
    }),
  });

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(
      (data as { error?: { message?: string } })?.error?.message ||
        'Gemini API 호출 중 오류가 발생했습니다.'
    );
  }

  const parts =
    (data as { candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }> })
      ?.candidates?.[0]?.content?.parts ?? [];
  const text = parts.map((p) => p.text ?? '').join('\n').trim();
  if (!text) {
    throw new Error('Gemini API 응답이 비어 있습니다.');
  }
  return extractJsonObject(text);
}

export async function getTarotReading(
  params: TarotReadingRequest,
  apiKey = 'server-managed'
): Promise<FortuneReadingResponse> {
  const question = params.question.trim();

  try {
    const serverData = await postFortuneApi({
      type: 'tarot',
      mode: 'tarot',
      payload: {
        question,
        todayQuestion: question,
        cards: params.cards,
        saju: params.saju,
        reader: params.reader,
      },
    });
    return normalizeFortuneResponse(serverData, question);
  } catch (serverErr) {
    if (apiKey && apiKey !== 'server-managed') {
      const cardSummary = params.cards
        .map(
          (c, i) =>
            `${i + 1}. ${c.card.nameKo} (${c.reversed ? '역방향' : '정방향'})`
        )
        .join(', ');
      const systemPrompt = `당신은 '${params.reader.name}' 상담가입니다. 정확한 날짜 대신 대략적 기간을 쓰고, 질문의 현재·미래 상태 중심으로 JSON으로만 응답하세요.`;
      const userPrompt = `질문: ${question}\n카드: ${cardSummary}\n사주: ${JSON.stringify(params.saju ?? {})}`;
      const directData = await callGeminiDirect(systemPrompt, userPrompt, apiKey);
      return normalizeFortuneResponse(directData, question);
    }
    throw serverErr;
  }
}

export async function getSajuReading(
  input: SajuReadingRequest,
  reader: Reader,
  apiKey = 'server-managed'
): Promise<FortuneReadingResponse> {
  const question = (input.todayQuestion ?? '').trim();

  const sajuPayload: SajuInput = {
    name: input.name,
    gender: input.gender,
    calendar: input.calendar,
    birthYear: input.birthYear,
    birthMonth: input.birthMonth,
    birthDay: input.birthDay,
    birthHour: input.birthHour,
  };

  try {
    const serverData = await postFortuneApi({
      type: 'saju',
      mode: 'saju',
      payload: {
        saju: sajuPayload,
        reader,
        todayQuestion: question,
        question,
        readingMode: input.readingMode ?? 'fundamental_saju_with_today_fact',
      },
    });
    return normalizeFortuneResponse(serverData, question);
  } catch (serverErr) {
    if (apiKey && apiKey !== 'server-managed') {
      const systemPrompt = [
        `당신은 '${reader.name}'(${reader.nameEn}) 사주 상담가입니다.`,
        reader.personality,
        'MBTI는 제외하고, 정확한 날짜 대신 대략적 기간(몇 개월 단위 등)을 사용하세요. hook_text는 질문의 현재 상태와 변수를 3~4문장으로 쓰고, 직업·사업운, 재물운, 연애·결혼운, 성격(장점·주의점)을 현재·미래 흐름 위주 + 짧은 대응책으로 정리한 뒤 질문의 근본적인 현재·미래 상태 풀이를 출력하세요.',
        '반드시 {"saju_overview":{"career_and_business":"...","wealth_fortune":"...","love_and_marriage":"...","personality_strengths":"...","personality_cautions":"..."},"hook_text":"...","full_reading":{"inner_conflict":"...","flow_and_warning":"...","action_advice":"...","today_fortune_fact":"..."}} 형태로만 응답하세요.',
      ].join('\n\n');

      const userPrompt = [
        `사주 정보: ${JSON.stringify(sajuPayload)}`,
        `질문: ${question || '전반적인 사주 흐름과 운세'}`,
      ].join('\n');

      const directData = await callGeminiDirect(systemPrompt, userPrompt, apiKey);
      return normalizeFortuneResponse(directData, question);
    }
    throw serverErr;
  }
}
