// 프로필 사진 고르기: 사진 보관함에서 한 장 → 가운데 정사각형 → 256×256 JPEG.
// 새 그림으로 다시 저장하는 과정에서 원래 사진에 들어 있던 찍은 장소·시각(EXIF)이 사라짐.
import { requireOptionalNativeModule } from 'expo';
import { Platform } from 'react-native';
import { AVATAR_PX, centerSquare, isPhotoData, photoFromBase64 } from './avatar';

// 사진 부품은 앱을 새로 빌드해야 들어감. 파일 맨 위에서 불러오면 부품이 없는 예전 앱은 시작하자마자 멈추므로,
// 있는지 먼저 보고 쓸 때만 불러옴 (없으면 "앱을 업데이트해 주세요" 안내)
const hasPhotoParts = () => Platform.OS === 'web'
  || (!!requireOptionalNativeModule('ExponentImagePicker') && !!requireOptionalNativeModule('ExpoImageManipulator'));

/**
 * 고른 사진(글자로 바꾼 JPEG). 취소하면 null, 못 여는 사진이면 'photo_unreadable', 사진 부품이 없는 앱이면 'app_outdated'.
 * 웹은 누른 그 순간에 불러야 창이 뜨므로, 이 함수 앞에서 다른 일을 기다리지 말 것
 */
export async function pickPhoto(): Promise<string | null> {
  if (!hasPhotoParts()) throw new Error('app_outdated');
  /* eslint-disable @typescript-eslint/no-require-imports -- 위에 적은 까닭으로 일부러 늦게 불러옴 */
  const ImagePicker = require('expo-image-picker') as typeof import('expo-image-picker');
  const { ImageManipulator, SaveFormat } = require('expo-image-manipulator') as typeof import('expo-image-manipulator');
  /* eslint-enable @typescript-eslint/no-require-imports */
  // 휴대폰은 고른 사진만 앱이 받으므로 사진 전체 권한을 묻지 않음
  const res = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], allowsEditing: true, aspect: [1, 1], quality: 1 });
  if (res.canceled || !res.assets[0]) return null;
  try {
    const { uri } = res.assets[0];
    // 큰 사진은 읽을 때부터 작게 (메모리 부족 방지). 짧은 쪽이 256보다 작아지지 않게 넉넉히
    const full = await ImageManipulator.manipulate(uri, { maxWidth: 2048, maxHeight: 2048 }).renderAsync();
    const small = await ImageManipulator.manipulate(full).crop(centerSquare(full.width, full.height))
      .resize({ width: AVATAR_PX, height: AVATAR_PX }).renderAsync();
    const { base64 } = await small.saveAsync({ base64: true, compress: 0.8, format: SaveFormat.JPEG });
    full.release();
    small.release();
    const data = photoFromBase64((base64 ?? '').replace(/\s/g, ''));
    if (!isPhotoData(data)) throw new Error('empty');
    return data;
  } catch {
    throw new Error('photo_unreadable'); // 웹에서 못 여는 형식(HEIC 등)·깨진 파일
  }
}
