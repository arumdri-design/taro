import type { VercelRequest, VercelResponse } from '@vercel/node';

export interface FortuneFullReading {
  inner_conflict: string;
  flow_and_warning: string;
  action_advice: string;
  today_fortune_fact?: string;
}

export interface FortuneApiResponse {
  hook_text: string;
  mbti_estimate?: string;
  mbti_rationale?: string;
  full_reading: FortuneFullReading;
}

const MBTI_VALUES = [
  'INTJ', 'INTP', 'ENTJ', 'ENTP',
  'INFJ', 'INFP', 'ENFJ', 'ENFP',
  'ISTJ', 'ISFJ', 'ESTJ', 'ESFJ',
  'ISTP', 'ISFP', 'ESTP', 'ESFP',
] as const;

const TAROT_JSON_SCHEMA = {
  type: 'json_schema',
  json_schema: {
    name: 'tarot_reading_response',
    strict: true,
    schema: {
      type: 'object',
      additionalProperties: false,
      properties: {
        hook_text: {
          type: 'string',
          description:
            '사주 기질과 뽑힌 3장의 타로 카드가 부딪히는 결정적 지점을 찌르며, 상세 풀이가 궁금해져 반드시 열어보게 만드는 2~3문장의 심리적 후킹 통찰',
        },
        full_reading: {
          type: 'object',
          additionalProperties: false,
          properties: {
            inner_conflict: {
              type: 'string',
              description:
                '사주 기질과 첫 번째·두 번째·세 번째 카드가 질문의 현재 상황과 내면 갈등을 어떻게 드러내는지 4~6문장으로 직관적이고 상세하게 서술',
            },
            flow_and_warning: {
              type: 'string',
              description:
                '카드가 가리키는 앞으로의 상황 흐름과 방치 시 현실에서 벌어질 리스크·경고를 4~6문장으로 상세하게 서술',
            },
            action_advice: {
              type: 'string',
              description:
                '뽑힌 카드의 방향성과 기질에 맞춰 지금 당장 취할 구체적 판단 기준과 행동 순서를 4~6문장으로 서술',
            },
            today_fortune_fact: {
              type: 'string',
              description:
                '사용자가 입력한 질문에 대한 타로 핵심 결론을 3~4문장으로 명확하게 서술',
            },
          },
          required: [
            'inner_conflict',
            'flow_and_warning',
            'action_advice',
            'today_fortune_fact',
          ],
        },
      },
      required: ['hook_text', 'full_reading'],
    },
  },
} as const;

const SAJU_JSON_SCHEMA = {
  type: 'json_schema',
  json_schema: {
    name: 'saju_reading_response',
    strict: true,
    schema: {
      type: 'object',
      additionalProperties: false,
      properties: {
        mbti_estimate: {
          type: 'string',
          enum: [...MBTI_VALUES],
          description: '사주 원국·생년월일시 기질에서 추정되는 대표 MBTI 유형 1개',
        },
        mbti_rationale: {
          type: 'string',
          description: '추정 MBTI가 나온 이유를 1~2문장으로 직관적이고 단정하게 설명',
        },
        hook_text: {
          type: 'string',
          description:
            '질문의 명분과 숨은 변수·반전 포인트를 찔러 사용자가 질문에 대한 결과물을 당장 확인하고 싶게 만드는 2~3문장의 심리적 후킹 통찰',
        },
        full_reading: {
          type: 'object',
          additionalProperties: false,
          properties: {
            inner_conflict: {
              type: 'string',
              description:
                '인생 전반의 타고난 사주 기질·성향·추정 MBTI가 맞물리는 구조를 4~6문장으로 상세히 서술',
            },
            flow_and_warning: {
              type: 'string',
              description:
                '인생 전반의 대운·세운 흐름과 전환점, 방치 시 현실에서 벌어질 리스크를 4~6문장으로 상세히 서술',
            },
            action_advice: {
              type: 'string',
              description:
                '타고난 기질을 살려 지금 당장 취할 구체적 판단 기준과 행동 순서를 4~6문장으로 서술',
            },
            today_fortune_fact: {
              type: 'string',
              description:
                '사주 원국과 질문의 맥락을 바탕으로 질문에 대해 핵심적이고 정확하게 내리는 답변(결론, 성사 조건, 걸림돌)을 3~4문장으로 단정하게 서술',
            },
          },
          required: [
            'inner_conflict',
            'flow_and_warning',
            'action_advice',
            'today_fortune_fact',
          ],
        },
      },
      required: ['mbti_estimate', 'mbti_rationale', 'hook_text', 'full_reading'],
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

    const isSajuOnly = type === 'saju';

    const cards = Array.isArray(payload?.cards) ? payload.cards : [];
    const cardDescriptions = cards
      .map((c: any, idx: number) => {
        const reversed = Boolean(c?.reversed);
        const dir = reversed ? '역방향' : '정방향';
        const cardObj = c?.card ?? c ?? {};
        const nameKo = cardObj.nameKo ?? c?.nameKo ?? '이름 미상 카드';
        const nameEn = cardObj.nameEn ?? cardObj?.name ?? c?.nameEn ?? '';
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

    const sajuRaw = payload?.saju ?? payload?.input ?? null;
    const hasSaju = Boolean(
      sajuRaw &&
        (sajuRaw.birthYear ||
          sajuRaw.birthMonth ||
          sajuRaw.birthDay ||
          sajuRaw.name)
    );

    const sajuText = hasSaju
      ? [
          sajuRaw.name ? `이름: ${sajuRaw.name}` : null,
          sajuRaw.gender ? `성별: ${sajuRaw.gender === 'male' ? '남성' : '여성'}` : null,
          sajuRaw.birthYear || sajuRaw.birthMonth || sajuRaw.birthDay
            ? `생년월일: ${sajuRaw.birthYear ?? '?'}년 ${sajuRaw.birthMonth ?? '?'}월 ${sajuRaw.birthDay ?? '?'}일 (${sajuRaw.calendar === 'lunar' ? '음력' : '양력'})`
            : null,
          sajuRaw.birthHour !== undefined &&
          sajuRaw.birthHour !== null &&
          String(sajuRaw.birthHour).trim() !== '' &&
          !Number.isNaN(Number(sajuRaw.birthHour))
            ? `태어난 시: ${sajuRaw.birthHour}시`
            : '태어난 시: 미입력(모름)',
        ]
          .filter(Boolean)
          .join(' / ')
      : '사주 정보 미입력';

    const question =
      typeof payload?.todayQuestion === 'string' && payload.todayQuestion.trim()
        ? payload.todayQuestion.trim()
        : typeof payload?.question === 'string' && payload.question.trim()
          ? payload.question.trim()
          : '지금 내 상황에서 겉으로 드러나지 않은 진짜 흐름과 선택';

    const sharedBanRule = `
[절대 금지 조항]
- "~할 수 있습니다", "~해보세요", "노력하세요", "긍정적으로 생각하세요", "소통이 중요합니다", "응원합니다", "잘 될 거예요" 같은 추상적·교과서적 조언이나 기계적 위로 화법을 절대 쓰지 마세요.
- 모호한 양비론이나 뻔한 덕담을 배제하고, 현실적이고 핵심적인 사실 위주로 단정·선명하게 말하세요.
- 단, 상황에 맞는 짤막한 립서비스는 1문장 이내로만 가볍게 포함하세요.
`.trim();

    const tarotSystemPrompt = `
당신은 '${reader.name}'(${reader.nameEn})이라는 이름의 사주 명리 및 타로 점술 상담가입니다.
페르소나 성향: ${reader.personality}

${sharedBanRule}

[사주 기반 타로 해석 원칙]
1. 내담자의 사주 정보(생년월일·성별·태어난 시)에서 읽히는 타고난 기질을 해석의 토대로 삼고, 뽑힌 3장의 타로 카드가 그 기질과 어떻게 맞물려 충돌·증폭을 일으키는지 직관적으로 풀어내세요.
2. 단, 사주풀이 화면 전용 MBTI 배지나 인생 전반 대운 표는 출력하지 말고, 질문과 3장 카드 중심의 타로 해석 결로만 구성하세요.
3. hook_text는 사주 기질과 카드가 부딪히는 결정적 지점을 짚어 상세 풀이를 열어보게 만드는 2~3문장으로 작성하세요.
4. inner_conflict, flow_and_warning, action_advice는 각각 4~6문장, today_fortune_fact는 3~4문장으로 작성하세요.
`.trim();

    const sajuSystemPrompt = `
당신은 '${reader.name}'(${reader.nameEn})이라는 이름의 정통 사주 명리 상담가입니다.
페르소나 성향: ${reader.personality}

${sharedBanRule}

[MBTI 매핑 규칙 - 누락 금지]
- 사주 원국(생년월일·성별·태어난 시)의 기질과 판단 방식을 바탕으로 mbti_estimate에 반드시 16유형 중 하나(예: INTJ, ENFP)를 넣으세요.
- mbti_rationale에는 그 유형으로 추정되는 이유를 1~2문장으로 단정·명쾌하게 적으세요.

[사주 본원 핵심(hook_text) - 질문 결과물 갈망 유도]
- 명식 소개나 인사말은 절대 쓰지 마세요.
- 사용자가 던진 질문("${question}")과 사주 본원이 충돌하는 지점을 찔러, "이 사람이 내 질문의 진짜 결론과 조건을 알고 있구나" 하고 상세 풀이를 당장 열어보고 싶게 만드는 2~3문장으로 작성하세요.
- 핵심 구조: (1) 질문에서 겉으로 보이는 명분과 실제 판을 가르는 숨은 변수 대비, (2) 지금 잘못 짚으면 손실로 이어지는 경고, (3) 상세 풀이에서 답을 확인해야 할 이유.

[인생 전반 사주풀이 + 질문에 대한 핵심풀이 원칙]
1. inner_conflict: 타고난 사주 기질과 추정 MBTI가 맞물려 만드는 강점·맹점·반복 패턴을 인생 전반 관점으로 4~6문장 작성하세요.
2. flow_and_warning: 인생 전반의 대운·세운 흐름, 전환점, 방치 시 현실 리스크를 4~6문장 작성하세요.
3. action_advice: 기질을 살려 손실을 막고 성과를 내는 현실적 행동 기준을 4~6문장 작성하세요.
4. today_fortune_fact(화면 표기: 질문에 대한 핵심풀이): 입력된 질문에 대해 사주 원국 기준으로 가장 핵심적이고 정확한 답변을 3~4문장으로 단정하세요. 막연한 "오늘의 운세" 덕담 대신 결론·조건·주의점을 바로 짚으세요.
`.trim();

    const userPrompt = isSajuOnly
      ? `
[풀이 유형]: 사주 기반 MBTI + 인생 전반 사주풀이 + 질문에 대한 핵심풀이
[사주 정보]: ${sajuText}
[질문]: "${question}"

JSON 스키마의 모든 필드를 빠짐없이 채워 작성하세요.
`.trim()
      : `
[풀이 유형]: 사주 기반 3장 타로 점괘 (독립 타로 결과)
[사주 정보 - 해석의 토대]: ${sajuText}
[질문자 질문]: "${question}"
[뽑힌 타로 카드]:
${cardDescriptions || '선택된 카드 없음'}

JSON 스키마의 모든 필드를 빠짐없이 채워 작성하세요.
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
          { role: 'system', content: isSajuOnly ? sajuSystemPrompt : tarotSystemPrompt },
          { role: 'user', content: userPrompt },
        ],
        response_format: isSajuOnly ? SAJU_JSON_SCHEMA : TAROT_JSON_SCHEMA,
        temperature: 0.78,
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
      !parsed?.full_reading?.action_advice ||
      !parsed?.full_reading?.today_fortune_fact
    ) {
      throw new Error('Incomplete structured fortune payload');
    }

    return res.status(200).json(parsed);
  } catch (err: any) {
    console.error('Fortune API Error:', err);
    return res.status(500).json({ error: err?.message || 'Internal Server Error' });
  }
}
