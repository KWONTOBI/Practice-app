// 📦 녹음 내보내기: 파일 이름 짓기 (계산만). 테스트: node src/goals.test.ts
// 실제로 저장하는 일은 recordingFiles.ts(휴대폰)·recordingFiles.web.ts(웹·윈도우)가 함

/** 내보낼 녹음 하나: 녹음 주소와 파일 이름(확장자 빼고) */
export type ExportItem = { uri: string; name: string };

/** 목표 → 파일 이름. '2026-12-25 제목'. 파일 이름에 못 쓰는 글자(/ : ? 등)는 -로 바꿈 */
export function exportName(goal: { date: string; title: string }): string {
  return `${goal.date} ${goal.title}`
    .replace(/[\u0000-\u001f\u007f]/g, ' ')
    .replace(/[\\/:*?"<>|]+/g, '-')
    .replace(/[\ud800-\udbff]$/, '') // 제목이 60자에서 잘리며 반쪽만 남은 이모지
    .replace(/\s+/g, ' ').trim();
}

/** 이미 쓴 이름이면 뒤에 (2), (3)… 을 붙임. 대문자·소문자만 다른 이름도 같은 이름으로 봄 (아이폰·윈도우가 그럼) */
export function uniqueName(name: string, taken: (name: string) => boolean): string {
  let out = name;
  for (let n = 2; taken(out); n++) out = `${name} (${n})`;
  return out;
}

/** 여러 개를 내보낼 때: 부를 때마다 겹치지 않는 이름을 줌 */
export function nameMaker(): (name: string) => string {
  const used = new Set<string>();
  return (name) => {
    const out = uniqueName(name, (x) => used.has(x.toLowerCase()));
    used.add(out.toLowerCase());
    return out;
  };
}

/** 모두 내보낼 때 만드는 폴더 이름 */
export const exportFolder = (day: string) => `Practice and peace ${day}`;
