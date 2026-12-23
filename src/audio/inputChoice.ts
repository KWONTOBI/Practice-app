// 웹·윈도우: 어떤 입력·출력 장치를 쓸지 이름을 보고 고르기 (순수 계산)
// 브라우저는 장치 종류를 알려 주지 않아서 이름으로 짐작함. 사용자가 직접 고른 장치가 늘 먼저.
// 테스트: node src/tuner.test.ts
export type AudioDevice = { id: string; name: string };

export const INPUT_KEY = 'practice-app/input-device/v1';
export const OUTPUT_KEY = 'practice-app/output-device/v1';

// 이름에 '마이크'가 있어도 악기 입력이 아닌 것: 웹캠·헤드셋·화상회의 앱이 만든 가짜 장치 등
const NOT_INTERFACE = /cam(era)?\b|webcam|headset|headphone|earphone|airpods|buds|bluetooth|virtual|zoom ?audio|teams|blackhole|soundflower|loopback/i;
const MAKERS = /\busb\b|interface|focusrite|scarlett|clarett|audient|\bevo ?\d|\bid\d+|\bmotu\b|presonus|steinberg|\bur\d+|apollo|\bvolt\b|universal audio|behringer|\bumc\d+|roland|\bboss\b|\bzoom\b|irig|axe i\/?o|ik multimedia|line ?6|helix|\bssl\b|\brme\b|babyface|fireface|tascam|arturia|minifuse|komplete|native instruments|m-audio|m-track|quad cortex|kemper|fractal|axe-?fx|tonex|katana/i;
// 크롬은 USB 장치 이름 뒤에 (1235:8211) 같은 번호를 붙임
const USB_ID = /\([0-9a-f]{4}:[0-9a-f]{4}\)/i;
const BUILT_IN = /built-?in|macbook|\bimac\b|mac ?(mini|studio|pro)|internal|내장|realtek|array|배열/i;
const SPEAKER = /speaker|스피커|スピーカー|扬声器|揚聲器|altavo|alto-?falante|lautsprecher|haut-?parleur|altoparlant|luidspreker|динамик|स्पीकर|ลำโพง/i;

/** 오디오 인터페이스(또는 USB 마이크)로 보이는지 */
export const isInterface = (name: string) => !NOT_INTERFACE.test(name) && !BUILT_IN.test(name) && (USB_ID.test(name) || MAKERS.test(name));
/** 컴퓨터에 들어 있는 마이크로 보이는지 */
export const isBuiltInMic = (name: string) => BUILT_IN.test(name) && !isInterface(name);
/** 맥에 들어 있는 스피커인지. (윈도우 Realtek은 이어폰을 꽂아도 이름이 '스피커'라서 넣지 않음) */
export const isBuiltInSpeaker = (name: string) => SPEAKER.test(name) && /built-?in|macbook|\bimac\b|mac ?(mini|studio|pro)|internal|내장/i.test(name);

/** 화면에 보일 이름: 크롬이 붙이는 '기본값 - ', '(1235:8211)', '(Built-in)' 떼기 */
export const cleanName = (name: string) => name.replace(/^(default|기본값|기본) - /i, '').replace(/\s*\(([0-9a-f]{4}:[0-9a-f]{4}|built-in)\)\s*$/i, '').trim();

/** 직접 고른 장치 찾기: 번호로, 번호가 바뀌었으면 이름으로. 빠져 있으면 null */
export const findDevice = (devices: readonly AudioDevice[], chosen: AudioDevice | null): AudioDevice | null =>
  (chosen && (devices.find((d) => d.id === chosen.id) ?? devices.find((d) => d.name !== '' && d.name === chosen.name))) ?? null;

/**
 * 쓸 입력 장치: 직접 고른 것 → 오디오 인터페이스 → 없으면 null (컴퓨터 기본 마이크).
 * 고른 장치가 빠져 있으면 자동으로 고르되, 고른 것은 기억해 둠 (다시 꽂으면 다시 씀)
 */
export function pickInput(devices: readonly AudioDevice[], chosen: AudioDevice | null): AudioDevice | null {
  return findDevice(devices, chosen) ?? devices.find((d) => isInterface(d.name)) ?? null;
}

export function parseDevice(raw: string | null): AudioDevice | null {
  try {
    const v = raw ? JSON.parse(raw) : null;
    if (!v || typeof v.id !== 'string' || typeof v.name !== 'string' || !v.id || v.id.length > 300) return null;
    return { id: v.id, name: v.name.slice(0, 200) };
  } catch {
    return null;
  }
}
