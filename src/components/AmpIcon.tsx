// NAM(앰프) 칸의 앰프 헤드 그림. 이모지에는 앰프 헤드가 없어서 직접 그림 (store/art/amp-head.cjs)
import { Image, PixelRatio } from 'react-native';

/** size: 옆에 놓인 글자 크기에 맞춘 높이. 폰에서 글씨를 키우면 그림도 같이 커짐. 뜻은 옆 글자가 말해 줘서 화면 낭독기는 건너뜀 */
export function AmpIcon({ size = 20 }: { size?: number }) {
  const height = size * PixelRatio.getFontScale();
  return (
    <Image source={require('../../assets/amp-head.png')} style={{ height, width: height * 1.5 }} resizeMode="contain"
      accessible={false} aria-hidden accessibilityIgnoresInvertColors />
  );
}
