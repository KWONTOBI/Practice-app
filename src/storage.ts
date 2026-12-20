// 목표 목록과 메트로놈 설정을 기기 안(AsyncStorage)에 저장하고 불러오기.
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Goal, parseGoals } from './goals';
import { CountInSettings, DEFAULT_COUNT_IN, parseCountIn } from './countIn';

// 나중에 데이터 모양이 바뀌면 v2로 올려서 옛 데이터와 구분.
const KEY = 'practice-app/goals/v1';
const COUNT_IN_KEY = 'practice-app/count-in/v1';

export async function loadGoals(): Promise<Goal[]> {
  try {
    return parseGoals(await AsyncStorage.getItem(KEY));
  } catch {
    return [];
  }
}

export async function saveGoals(goals: Goal[]): Promise<void> {
  await AsyncStorage.setItem(KEY, JSON.stringify(goals));
}

export async function loadCountIn(): Promise<CountInSettings> {
  try {
    return parseCountIn(await AsyncStorage.getItem(COUNT_IN_KEY));
  } catch {
    return DEFAULT_COUNT_IN;
  }
}

export async function saveCountIn(s: CountInSettings): Promise<void> {
  await AsyncStorage.setItem(COUNT_IN_KEY, JSON.stringify(s));
}

// 연습 도구(튜너·메트로놈) 설정: 문자열 그대로 저장하고, 읽을 때 각자 parse 함수로 검사
export const TOOL_KEYS = {
  metronome: 'practice-app/metronome/v1',
  tuner: 'practice-app/tuner/v1',
} as const;

export async function loadSetting<T>(key: string, parse: (raw: string | null) => T): Promise<T> {
  try {
    return parse(await AsyncStorage.getItem(key));
  } catch {
    return parse(null);
  }
}

export async function saveSetting(key: string, value: unknown): Promise<void> {
  await AsyncStorage.setItem(key, JSON.stringify(value));
}
