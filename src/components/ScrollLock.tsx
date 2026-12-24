// 노브를 끄는 동안 화면 스크롤 잠그기.
// 아이폰은 안쪽에서 손가락을 잡고 있어도 바깥 스크롤이 같이 움직여서, 잡는 순간 스크롤을 껐다가 놓으면 다시 켬.
// (웹은 노브의 touchAction: 'none'이 막아 줌. 크롬은 창 안에서 스크롤을 끄면 포커스가 풀려 끌기가 끊기므로 웹에서는 잠그지 않음)
import { type ComponentProps, createContext, type ReactElement, useCallback, useContext, useState } from 'react';
import { Platform, ScrollView, type ScrollViewProps } from 'react-native';

const Ctx = createContext<(locked: boolean) => void>(() => {});
export const useScrollLock = () => useContext(Ctx);

/** ScrollView와 똑같지만, 안에 있는 노브를 끄는 동안에는 밀리지 않음 */
export function LockScrollView({ scrollEnabled = true, ...props }: ComponentProps<typeof ScrollView>) {
  const [locked, setLocked] = useState(false);
  const lock = useCallback((on: boolean) => { if (Platform.OS !== 'web') setLocked(on); }, []);
  return <Ctx.Provider value={lock}><ScrollView {...props} scrollEnabled={scrollEnabled && !locked} /></Ctx.Provider>;
}

/** FlatList용: renderScrollComponent={renderLockScroll} */
export const renderLockScroll = (props: ScrollViewProps): ReactElement<ScrollViewProps> => <LockScrollView {...props} />;
