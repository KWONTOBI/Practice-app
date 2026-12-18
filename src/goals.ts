// 연습 목표 데이터 모양과, 저장된 글자(JSON)를 안전하게 목표 목록으로 바꾸는 함수.
// 저장 데이터가 깨져 있어도 앱이 꺼지지 않도록, 이상한 값은 버리고 정상인 것만 남김.
export type Goal = {
  id: string;
  title: string;
  type: string;
  instrument: string;
  visibility: string;
  done: boolean;
  date: string;
  recordingUri?: string; // 녹음 파일 위치 (없으면 아직 녹음 안 함)
};

const isText = (v: unknown): v is string => typeof v === 'string' && v.length > 0;

function toGoal(v: unknown): Goal | null {
  if (typeof v !== 'object' || v === null) return null;
  const g = v as Record<string, unknown>;
  if (![g.id, g.title, g.type, g.instrument, g.visibility, g.date].every(isText)) return null;
  return {
    id: g.id as string,
    title: g.title as string,
    type: g.type as string,
    instrument: g.instrument as string,
    visibility: g.visibility as string,
    date: g.date as string,
    done: g.done === true,
    ...(isText(g.recordingUri) ? { recordingUri: g.recordingUri } : {}),
  };
}

export function parseGoals(raw: string | null): Goal[] {
  if (!raw) return [];
  try {
    const data: unknown = JSON.parse(raw);
    if (!Array.isArray(data)) return [];
    return data.map(toGoal).filter((g): g is Goal => g !== null);
  } catch {
    return [];
  }
}
