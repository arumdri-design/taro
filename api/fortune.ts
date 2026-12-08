import type { VercelRequest, VercelResponse } from '@vercel/node';

export interface FortuneFullReading {
  inner_conflict: string;
  flow_and_warning: string;
  action_advice: string;
}

export interface FortuneApiResponse {
  hook_text: string;
  full_reading: FortuneFullReading;
}

const FORTUNE_JSON_SCHEMA = {
  type: 'json_schema',
  json_schema: {
    name: 'fortune_reading_response',
    strict: true,
    schema: {
      type: 'object',
      additionalProperties: false,
      properties: {
        hook_text: {
          type: 'string',
          description:
            '카드를 뒤집는 순간 즉시 보여줄 1~2문장의 날카롭고 단정적인 촌철살인 후킹 문구',
        },
        full_reading: {
          type: 'object',
          additionalProperties: false,
          properties: {
            inner_conflict: {
              type: 'string',
              description:
                '타고난 기질/사주 원국과 현재 카드 흐름의 충돌 분석 및 질문자가 겉으로 숨긴 속사정·갈등 정곡 찌르기',
            },
            flow_and_warning: {
              type: 'string',
              description:
                '앞으로 전개될 구체적 상황의 흐름과 방치할 때 생길 현실적 경고',
            },
            action_advice: {
              type: 'string',
              description:
                '추상적 위로가 아닌 지금 당장 실행해야 할 구체적이고 현실적인 대처 행동',
            },
          },
          required: ['inner_conflict', 'flow_and_warning', 'action_advice'],
        },
      },
      required: ['hook_text', 'full_reading'],
    },
  },
} as const;

export default async function handler(req: VercelRequest, res: VercelResponse) {
  res.setHeader('Access-Control-Allow-Credentials', 'true');
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET,OPTIONS,PATCH,DELETE,POST,PUT');
  res.setHeader(
    'Access-Control-Allow-Headers',
    'X-CSRF-Token, X-Requested-With, Accept, Accept-Version, Content-Length, Content-MD5, Content-Type, Date, X-Api-Version'
  );

  if (req.method === 'OPTIONS') {
    return res.status(200).end();
  }

  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method Not Allowed' });
  }

  const apiKey = process.env.OPENAI_API_KEY;
  if (!apiKey) {
    return res.status(500).json({ error: 'Server OPENAI_API_KEY not configured' });
  }

  try {
    const body = req.body ?? {};
    const type = body.type ?? body.mode ?? 'tarot';
    const payload = body.payload ?? body;
    const reader = payload?.reader ?? body.reader ?? {
      name: '루나',
      nameEn: 'LUNA',
      personality: '냉철한 통찰과 날카로운 직관을 가진 상담가',
    };

    const cards = Array.isArray(payload?.cards) ? payload.cards : [];
    const cardDescriptions = cards
      .map((c: any, idx: number) => {
        const reversed = Boolean(c?.reversed);
        const dir = reversed ? '역방향' : '정방향';
        const cardObj = c?.card ?? c ?? {};
        const nameKo = cardObj.nameKo ?? c?.nameKo ?? '이름 미상 카드';
        const nameEn = cardObj.nameEn ?? cardObj.name ?? c?.nameEn ?? '';
        const dirMeaning = reversed ? cardObj?.reversed?.meaning : cardObj?.upright?.meaning;
        const meaning =
          typeof dirMeaning === 'string' && dirMeaning.trim()
            ? dirMeaning.trim()
            : typeof c?.meaning === 'string' && c.meaning.trim()
              ? c.meaning.trim()
              : '내면의 긴장과 변화의 국면';

        return `${idx + 1}번째 카드: ${nameKo}${nameEn ? ` (${nameEn})` : ''} [${dir}] - 핵심상징: ${meaning}`;
      })
      .join('\n');

    const sajuRaw = payload?.input ?? payload?.saju ?? null;
    const hasSaju = Boolean(
      sajuRaw && (sajuRaw.birthYear || sajuRaw.name || sajuRaw.calendar)
    );
    const sajuText = hasSaju
      ? [
          sajuRaw.name ? `이름: ${sajuRaw.name}` : null,
          sajuRaw.gender ? `성별: ${sajuRaw.gender === 'male' ? '남성' : '여성'}` : null,
          sajuRaw.birthYear
            ? `생년월일: ${sajuRaw.birthYear}년 ${sajuRaw.birthMonth ?? '?'}월 ${sajuRaw.birthDay ?? '?'}일 (${sajuRaw.calendar === 'lunar' ? '음력' : '양력'})`
            : null,
          sajuRaw.birthHour !== undefined && sajuRaw.birthHour !== null && sajuRaw.birthHour !== ''
            ? `태어난 시: ${sajuRaw.birthHour}시`
            : '태어난 시: 미입력',
        ]
          .filter(Boolean)
          .join(' / ')
      : '사주 원국 미입력 (카드 상징과 질문 맥락으로 타고난 성향·기질의 긴장 추론)';

    const question =
      typeof payload?.question === 'string' && payload.question.trim()
        ? payload.question.trim()
        : type === 'saju'
          ? '현재 내 삶과 선택에서 가장 크게 충돌하는 기운과 돌파구'
          : '지금 내 상황에서 겉으로 드러나지 않은 진짜 흐름과 선택';

    const systemPrompt = `
당신은 '${reader.name}'(${reader.nameEn})이라는 이름의 점술 및 명리 상담가입니다.
페르소나 성향: ${reader.personality}

[절대 금지 조항]
- "~할 수 있습니다", "~해보세요", "노력하세요", "긍정적으로 생각하세요", "소통이 중요합니다", "응원합니다", "잘 될 거예요" 같은 추상적·교과서적 조언이나 기계적 위로 화법을 절대 쓰지 마세요.
- 모호한 양비론이나 뻔한 덕담을 배제하고, 단정적이고 선명한 문장으로 말하세요.

[화법 및 분석 원칙]
1. 확신에 찬 단정적 어투를 사용하세요. ("~인 듯합니다" 대신 "~입니다", "~군요", "~한 상태입니다"처럼 명료하게 진단)
2. 미래를 막연히 예언하기보다, 질문자가 지금 겉으로 감추고 속으로 끙끙 앓는 속사정, 억누른 감정, 내면의 모순을 먼저 찔러주세요.
3. 사주 기질(원국·오행·성향)과 현재 카드/국면의 흐름이 어떻게 부딪히고 충돌하는지 반드시 교차 대비하여 해석하세요. (예: 밀어붙이려는 기질과 멈춤·소진·우회의 흐름이 충돌하는 지점)
4. action_advice에는 추상적 태도가 아니라 당장 취할 구체적 행동이나 선 긋기·멈춤·정리 같은 현실적 대처법을 적으세요.
`.trim();

    const userPrompt = `
[상담 유형]: ${type}
[질문 / 핵심 주제]: "${question}"
[사주 정보]: ${sajuText}
[뽑힌 카드 정보]:
${cardDescriptions || '선택된 카드 없음'}

위 조건에 맞춰 JSON 스키마에 정확히 부합하는 hook_text와 full_reading을 작성하세요.
`.trim();

    const response = await fetch('https://api.openai.com/v1/chat/completions', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        model: 'gpt-4o-mini',
        messages: [
          { role: 'system', content: systemPrompt },
          { role: 'user', content: userPrompt },
        ],
        response_format: FORTUNE_JSON_SCHEMA,
        temperature: 0.75,
      }),
    });

    const data = await response.json();
    if (!response.ok) {
      throw new Error(data?.error?.message || 'OpenAI API Error');
    }

    const rawContent = data?.choices?.[0]?.message?.content;
    if (!rawContent || typeof rawContent !== 'string') {
      throw new Error('Empty response content from OpenAI');
    }

    const parsed = JSON.parse(rawContent) as FortuneApiResponse;

    if (
      !parsed?.hook_text ||
      !parsed?.full_reading?.inner_conflict ||
      !parsed?.full_reading?.flow_and_warning ||
      !parsed?.full_reading?.action_advice
    ) {
      throw new Error('Incomplete structured fortune payload');
    }

    return res.status(200).json(parsed);
  } catch (err: any) {
    console.error('Fortune API Error:', err);
    return res.status(500).json({ error: err?.message || 'Internal Server Error' });
  }
}
