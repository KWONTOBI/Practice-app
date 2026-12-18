// 목표 목록을 기기 안(AsyncStorage)에 저장하고 불러오기.
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Goal, parseGoals } from './goals';

// 나중에 데이터 모양이 바뀌면 v2로 올려서 옛 데이터와 구분.
const KEY = 'practice-app/goals/v1';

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
