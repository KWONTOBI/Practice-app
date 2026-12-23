// 소리 장치 고르기 (휴대폰·태블릿): 인터페이스를 꽂으면 폰이 알아서 바꾸므로 고르는 칸이 없음. 웹은 useDevices.web.ts
import type { AudioDevice } from './inputChoice';

export const AUTO = 'auto';
export type Devices = {
  inputs: AudioDevice[]; input: string; chooseInput: (id: string) => void;
  /** null = 이 브라우저는 출력 장치를 고를 수 없음 */
  outputs: AudioDevice[] | null; output: string; chooseOutput: (id: string) => void;
  /** 마이크를 허락받아 장치 이름을 알아냄. 허락하지 않으면 false */
  find: () => Promise<boolean>;
};

export function useDevices(): Devices | null {
  return null;
}
