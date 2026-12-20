import type { VercelRequest, VercelResponse } from '@vercel/node';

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

export interface FortuneApiResponse {
  hook_text: string;
  saju_overview?: SajuFortuneBreakdown;
  full_reading: FortuneFullReading;
}

function getKoreaDateInfo(): { label: string; year: number } {
  const now = new Date();
  const parts = new Intl.DateTimeFormat('ko-KR', {
    timeZone: 'Asia/Seoul',
    year: 'numeric',
    month: 'long',
    day: 'numeric',
    weekday: 'long',
  }).formatToParts(now);

  const map = Object.fromEntries(parts.map((p) => [p.type, p.value]));
  const yearNum = Number(String(map.year ?? '').replace(/\D/g, '')) || 2026;
  return {
    label: `${map.year ?? `${yearNum}년`} ${map.month ?? ''} ${map.day ?? ''} (${map.weekday ?? ''})`.trim(),
    year: yearNum,
  };
}

function sanitizeCoreAnswerText(text: unknown): string {
  if (typeof text !== 'string') return '';
  let result = text.trim();
  const prefixPattern =
    /^(?:["'“‘\[]*\s*)?(?:[^\n:：,]{1,40}에\s*대한\s*)?(?:질문(?:에\s*대한)?\s*)?(?:핵심\s*풀이|핵심풀이|오늘의\s*운세|결론(?:은)?)\s*(?:[:：]|,|\s+[-–—])\s*/i;

  for (let i = 0; i < 3; i++) {
    const next = result.replace(prefixPattern, '').trim();
    if (next === result) break;
    result = next;
  }

  return result;
}

function sanitizePastYearLead(text: unknown, currentYear: number): string {
  if (typeof text !== 'string') return '';
  const leadRegex =
    /(?:^|(?<=[.!?]\s*)|\n)(?:지난\s*)?(?:19\d\d|20\d\d)년(?:\s*(?:에는|엔|부터|까지|상반기|하반기|초|중반|말|전후))?(?:[,:\s]+|$)/g;

  const cleaned = text.replace(leadRegex, (match, offset: number) => {
    const yearMatch = match.match(/(19\d\d|20\d\d)/);
    const year = yearMatch ? Number(yearMatch[1]) : currentYear;
    if (year >= currentYear) return match;
    if (offset === 0) return '';
    return match.endsWith('\n') ? '\n' : ' ';
  });

  return cleaned
    .replace(/[ \t]{2,}/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function stripExactDates(text: unknown): string {
  if (typeof text !== 'string') return '';
  return text
    .replace(
      /(?:오늘\s*기준(?:으로)?\s*)?\d{4}년\s*\d{1,2}월\s*\d{1,2}일(?:\s*\([월화수목금토일]\))?/g,
      '현재 시점'
    )
    .replace(/\b\d{1,2}월\s*\d{1,2}일(?:\s*\([월화수목금토일]\))?/g, '해당 시기')
    .replace(/\b\d{4}년\s*\d{1,2}월/g, '해당 시기')
    .replace(/[ \t]{2,}/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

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
            '질문과 3장 카드에서 드러나는 핵심 현재 국면과 숨은 변수를 짚어 상세 풀이를 열어보게 만드는 2~3문장',
        },
        full_reading: {
          type: 'object',
          additionalProperties: false,
          properties: {
            inner_conflict: {
              type: 'string',
              description:
                '현재 상황 진단: 사주 기질과 1·2·3번 카드가 맞물려 지금 실제로 벌어지고 있는 힘의 균형, 당사자 입장, 상대/환경 변수를 구체적 장면과 함께 5~7문장으로 서술. 과거 연도 기준 회고 금지',
            },
            flow_and_warning: {
              type: 'string',
              description:
                '앞으로의 상황 전개: 기준일 이후 단기~중기 흐름에서 나타날 분기점, 유리해지는 조건, 방치하거나 잘못 건드릴 때 현실에서 벌어질 결과를 5~7문장으로 서술',
            },
            action_advice: {
              type: 'string',
              description:
                '현실적 대응책: 지금 당장 취할 선택 기준·금지 행동·타이밍을 먼저 구체적으로 제시하고, 맨 끝이나 중간에 아주 짧은 립서비스·위로(전체 분량의 15~20% 이내, 1문장 이내)만 살짝 가미',
            },
            today_fortune_fact: {
              type: 'string',
              description:
                '질문에 대한 직접적 판정(성사·유지·전환 가능성, 결정적 변수, 결론)을 3~4문장으로 서술. "OO에 대한 질문에 대한 결론은," 또는 "핵심풀이:" 같은 머리말·접두사 절대 금지',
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
        saju_overview: {
          type: 'object',
          additionalProperties: false,
          properties: {
            career_and_business: {
              type: 'string',
              description:
                '전체적인 직업운(사업운): 현재 상태와 앞으로의 대략적 기간 흐름을 주축으로 적고, 끝에 짧은 대응책 1문장을 붙인 3~4문장. 정확한 연·월·일 금지',
            },
            wealth_fortune: {
              type: 'string',
              description:
                '재물운: 현재 자금 흐름과 앞으로의 축적·누수 변수를 주축으로 적고, 끝에 짧은 대응책 1문장을 붙인 3~4문장. 정확한 연·월·일 금지',
            },
            love_and_marriage: {
              type: 'string',
              description:
                '연애운(결혼운): 현재 관계 온도·거리감과 앞으로의 인연·합의 흐름을 주축으로 적고, 끝에 짧은 대응책 1문장을 붙인 3~4문장. 정확한 연·월·일 금지',
            },
            personality_strengths: {
              type: 'string',
              description:
                '성격 및 장점: 타고난 기질의 핵심과 현재·앞으로의 국면에서 강점으로 작동하는 지점을 2~3문장으로 서술',
            },
            personality_cautions: {
              type: 'string',
              description:
                '조심해야 할 점: 현재·앞으로의 흐름에서 무너지기 쉬운 맹점과 짧은 대응책 1문장을 포함한 2~3문장',
            },
          },
          required: [
            'career_and_business',
            'wealth_fortune',
            'love_and_marriage',
            'personality_strengths',
            'personality_cautions',
          ],
        },
        hook_text: {
          type: 'string',
          description:
            '질문의 현재 판세와 앞으로의 분기점만 짚어 상세 풀이를 열게 만드는 2~3문장. 명식 소개·인사·정확한 날짜 금지',
        },
        full_reading: {
          type: 'object',
          additionalProperties: false,
          properties: {
            inner_conflict: {
              type: 'string',
              description:
                '현재 명식·상황 진단: 타고난 기질과 현재 질문 상황이 맞물려 만들어낸 지금의 실제 구조, 강점, 막히는 지점을 5~7문장으로 서술. 과거 연도·정확한 날짜 금지',
            },
            flow_and_warning: {
              type: 'string',
              description:
                '앞으로의 흐름과 분기점: 앞으로 몇 개월·반년·다음 해 초중반 등 대략적 기간 기준으로 흐름, 신호, 리스크를 5~7문장으로 서술. 정확한 날짜 금지',
            },
            action_advice: {
              type: 'string',
              description:
                '현실적 대응책: 무엇을 먼저 하고 무엇을 미뤄야 하는지 구체적 행동 순서를 제시하고, 립서비스·위로(전체 분량의 15~20% 이내, 1문장 이내)만 살짝 가미',
            },
            today_fortune_fact: {
              type: 'string',
              description:
                '질문에 대한 근본적인 현재 상태와 앞으로의 미래 상태를 중심으로 3~4문장 서술. "OO에 대한 질문에 대한 결론은," 또는 "핵심풀이:" 같은 머리말·접두사 절대 금지',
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
      required: ['saju_overview', 'hook_text', 'full_reading'],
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
    const { label: todayKst, year: currentYear } = getKoreaDateInfo();
    const nextYear = currentYear + 1;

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
[공통 작성 원칙]
- 내부 기준 시점은 ${todayKst}이다. 과거 연도(${currentYear - 2}년, ${currentYear - 1}년 등) 회고는 금지한다.
- "~할 수 있습니다", "노력하세요", "긍정적으로 생각하세요", "소통이 중요합니다", "응원합니다" 같은 빈말·교과서 조언은 금지한다.
- 대처 방안(action_advice)에서는 현실적 선택·보류 조건·금지 행동을 먼저 적고, 립서비스나 위로는 전체 분량의 15~20% 이내(1문장)로만 아주 살짝 섞는다.
- 질문에 대한 핵심풀이(today_fortune_fact)에는 "OO에 대한 질문에 대한 결론은," 또는 "핵심풀이:" 같은 접두사·머리말을 절대 붙이지 않는다.
`.trim();

    const tarotSystemPrompt = `
당신은 '${reader.name}'(${reader.nameEn})이라는 이름의 사주 기반 타로 상담가입니다.
페르소나 성향: ${reader.personality}

${sharedBanRule}
- 세운·전개·대응을 말할 때는 반드시 ${currentYear}년 12월 말~${nextYear}년 이후 시점 기준으로 서술하라.

[타로 해석 구조]
1. hook_text: 사주 기질과 3장 카드가 부딪히는 현재 국면·숨은 변수를 짚어 상세 풀이를 열어보게 만드는 2~3문장.
2. inner_conflict(현재 상황): 지금 당사자·상대·조건이 어떤 힘의 관계에 놓여 있는지 5~7문장으로 구체 묘사.
3. flow_and_warning(앞으로의 전개): ${todayKst} 이후의 흐름, 분기점, 방치 시 현실에서 벌어질 결과를 5~7문장으로 서술.
4. action_advice(현실적 대응): 지금 취할 구체적 행동·타이밍·피해야 할 수를 먼저 제시하고, 짧은 립서비스 1문장만 살짝 가미.
5. today_fortune_fact(질문에 대한 핵심풀이): 접두사 없이 질문에 대한 직접적 결론과 성립 조건을 3~4문장으로 단정.
`.trim();

    const sajuSystemPrompt = `
당신은 '${reader.name}'(${reader.nameEn})이라는 이름의 정통 사주 상담가입니다.
페르소나 성향: ${reader.personality}

${sharedBanRule}

[사주 작성 원칙]
- MBTI 추정은 하지 않는다.
- 응답 본문에 정확한 오늘 날짜(연·월·일, 요일)는 절대 출력하지 마라. 꼭 필요한 시점 표현이더라도 "앞으로 2~3개월", "향후 반년 안팎", "내년 초중반" 같은 대략적 기간으로만 서술하라.
- saju_overview의 각 항목은 현재와 앞으로의 대략적 흐름이 주가 되고, 끝에 짧은 대응책(1문장)만 붙인다:
  1) career_and_business: 전체적인 직업운(사업운)
  2) wealth_fortune: 재물운
  3) love_and_marriage: 연애운(결혼운)
  4) personality_strengths: 성격과 그로 인한 장점
  5) personality_cautions: 조심해야 할 점(짧은 대응책 포함)
- hook_text: 명식 소개·인사·정확한 날짜 없이 질문("${question}")의 현재 판세와 앞으로의 분기점만 짚어 상세 풀이를 열게 만드는 2~3문장.
- inner_conflict(현재 명식·상황): 기질과 질문 상황이 맞물려 만든 현재의 실제 구조를 5~7문장으로 서술.
- flow_and_warning(앞으로의 흐름): 대략적 기간(몇 개월 단위 등)을 기준으로 한 전개, 분기점, 리스크를 5~7문장으로 서술.
- action_advice(현실적 대응): 실행 순서·보류 기준·금지 행동을 먼저 적고, 립서비스 1문장만 아주 적게 가미.
- today_fortune_fact(질문에 대한 핵심풀이): 질문에 대한 근본적인 현재 상태와 앞으로의 미래 상태를 중심으로 3~4문장 서술.
`.trim();

    const userPrompt = isSajuOnly
      ? `
[내부 기준 시점]: ${todayKst} (출력에 정확한 날짜 금지, 대략적 기간 사용)
[풀이 유형]: 사주 종합 운세(직업·사업운, 재물운, 연애·결혼운, 성격 장·단점) + 현재·미래 흐름 및 대응책 + 질문 근본 풀이
[사주 정보]: ${sajuText}
[질문]: "${question}"

JSON 스키마의 모든 필드를 빠짐없이 채워 작성하세요.
`.trim()
      : `
[기준 시점]: ${todayKst} (반드시 이 시점 이후의 흐름과 ${nextYear}년 중심 전망으로 작성)
[풀이 유형]: 사주 기반 3장 타로 점괘 (현재·미래 중심)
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
        temperature: isSajuOnly ? 0.65 : 0.72,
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

    const ov = parsed.saju_overview;
    const cleanSajuText = (val: unknown) =>
      stripExactDates(sanitizePastYearLead(val ?? '', currentYear));

    const cleanedOverview: SajuFortuneBreakdown | undefined =
      isSajuOnly && ov
        ? {
            career_and_business: cleanSajuText(ov.career_and_business),
            wealth_fortune: cleanSajuText(ov.wealth_fortune),
            love_and_marriage: cleanSajuText(ov.love_and_marriage),
            personality_strengths: cleanSajuText(ov.personality_strengths),
            personality_cautions: cleanSajuText(ov.personality_cautions),
          }
        : undefined;

    const cleaned: FortuneApiResponse = {
      ...parsed,
      saju_overview: cleanedOverview,
      hook_text: isSajuOnly
        ? cleanSajuText(parsed.hook_text)
        : sanitizePastYearLead(parsed.hook_text, currentYear),
      full_reading: {
        inner_conflict: isSajuOnly
          ? cleanSajuText(parsed.full_reading.inner_conflict)
          : sanitizePastYearLead(parsed.full_reading.inner_conflict, currentYear),
        flow_and_warning: isSajuOnly
          ? cleanSajuText(parsed.full_reading.flow_and_warning)
          : sanitizePastYearLead(parsed.full_reading.flow_and_warning, currentYear),
        action_advice: isSajuOnly
          ? cleanSajuText(parsed.full_reading.action_advice)
          : sanitizePastYearLead(parsed.full_reading.action_advice, currentYear),
        today_fortune_fact: isSajuOnly
          ? cleanSajuText(sanitizeCoreAnswerText(parsed.full_reading.today_fortune_fact))
          : sanitizePastYearLead(
              sanitizeCoreAnswerText(parsed.full_reading.today_fortune_fact),
              currentYear
            ),
      },
    };

    return res.status(200).json(cleaned);
  } catch (err: any) {
    console.error('Fortune API Error:', err);
    return res.status(500).json({ error: err?.message || 'Internal Server Error' });
  }
}
