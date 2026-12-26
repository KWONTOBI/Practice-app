// 프로필 이모지·사진: 서버와 주고받는 부분 (서버 함수·저장소). 규칙은 supabase/SHARING.md, 화면 상태는 AvatarProvider.tsx
import { withTimeout } from '../sharing/errors';
import { badResponse, emptyMyFolder, need, rpc, rpcRows, strOrNull } from '../sharing/api';
import { RPC_TIMEOUT_MS, type ReportReason } from '../sharing/rules';
import {
  AVATAR_BUCKET, AVATAR_URL_SEC, isAvatarEmoji, keepsUrl, parseServerAvatar, photoFromBytes, photoToBuffer,
  type PersonAvatar, type Picture, type ServerAvatar,
} from './avatar';

const UPLOAD_MS = 30000; // 사진은 20KB 안팎이라 30초면 충분 (녹음과 달리 시간 제한을 둠)

/** 서버에 있는 내 것. 없으면 null */
export async function getMyAvatar(): Promise<ServerAvatar | null> {
  return parseServerAvatar((await rpcRows('my_avatar'))[0]);
}

/**
 * 이모지·사진을 서버에 정함. 사진이면 서버 경로를 돌려줌.
 * samePath: 지금 서버에 있는 것과 같은 사진이면 그 경로 → 다시 올리지 않고 범위만 바꿈
 */
export async function saveServerAvatar(
  userId: string, picture: Picture, audience: 'team' | 'all', samePath: string | null,
): Promise<string | null> {
  await cleaning; // 앞서 하던 파일 정리가 방금 올린 새 사진까지 지우지 않게
  if ('emoji' in picture) {
    await rpc('set_avatar', { p_emoji: picture.emoji, p_photo_path: null, p_audience: audience });
    cleanFiles(userId, null);
    return null;
  }
  const path = samePath ?? await uploadPhoto(picture.photo);
  await rpc('set_avatar', { p_emoji: null, p_photo_path: path, p_audience: audience });
  cleanFiles(userId, path);
  return path;
}

/** 자리 받기 → 올리기 (같은 자리에 두 번은 안 올라감) */
async function uploadPhoto(photo: string): Promise<string> {
  const client = need();
  const body = photoToBuffer(photo);
  const path = strOrNull(await rpc('start_avatar_photo'));
  if (!path) throw badResponse();
  // Blob 으로 올리면 storage-js 가 contentType 을 무시해서 ArrayBuffer 로 보냄 (녹음과 같음)
  const { error } = await withTimeout(UPLOAD_MS, () =>
    client.storage.from(AVATAR_BUCKET).upload(path, body, { contentType: 'image/jpeg', upsert: false }));
  if (error) throw error;
  return path;
}

/** 서버에서 내리기 (사진 파일도 지움) */
export async function clearServerAvatar(userId: string): Promise<void> {
  await rpc('clear_avatar');
  cleanFiles(userId, null);
}

/** 이제 안 쓰는 내 사진 파일 지우기. 실패해도 다른 사람에게는 이미 안 보이고, 다음에 바꿀 때 다시 지움 */
let cleaning: Promise<void> = Promise.resolve();
function cleanFiles(userId: string, keep: string | null) {
  cleaning = emptyMyFolder(AVATAR_BUCKET, userId, keep).catch(() => {});
}

/** 다른 기기에서 올린 내 사진 받아 오기. 못 읽으면 null */
export async function downloadMyPhoto(path: string): Promise<string | null> {
  const url = (await signUrls([path])).get(path);
  if (!url) return null;
  return withTimeout(RPC_TIMEOUT_MS, async (signal) => {
    const res = await fetch(url, { signal });
    return res.ok ? photoFromBytes(await res.arrayBuffer()) : null;
  });
}

/** 사진 경로 → 1시간짜리 임시 주소. 볼 수 없는 것은 빠짐 */
async function signUrls(paths: string[]): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  if (paths.length === 0) return out;
  const client = need();
  const { data, error } = await withTimeout(RPC_TIMEOUT_MS, () => client.storage.from(AVATAR_BUCKET).createSignedUrls(paths, AVATAR_URL_SEC));
  if (error) throw error;
  for (const d of data ?? []) if (d.path && d.signedUrl && !d.error) out.set(d.path, d.signedUrl);
  return out;
}

/** 여러 사람 것 (100명까지). 안 보이는 사람도 shown: null 로 넣어 줌 → 한동안 다시 안 물어봄. 받아 둔 사진 주소가 쓸 만하면 그대로 씀 */
export async function getPeopleAvatars(
  ids: string[], had: Readonly<Record<string, PersonAvatar>>,
): Promise<Record<string, PersonAvatar>> {
  const at = Date.now();
  const rows = await rpcRows('get_avatars', { p_user_ids: ids });
  const out: Record<string, PersonAvatar> = {};
  for (const id of ids) out[id] = { shown: null, at };
  const wanted = new Map<string, string>(); // 새 주소가 필요한 사진: 경로 → 사람
  for (const r of rows) {
    const id = strOrNull(r.user_id);
    if (!id || !(id in out)) continue;
    const path = strOrNull(r.photo_path);
    if (isAvatarEmoji(r.emoji)) out[id] = { shown: { emoji: r.emoji }, at };
    else if (path && keepsUrl(had[id], path, at)) out[id] = { ...had[id], at };
    else if (path) wanted.set(path, id);
  }
  const signed = await signUrls([...wanted.keys()]);
  for (const [path, id] of wanted) {
    const uri = signed.get(path);
    if (uri) out[id] = { shown: { uri }, at, path, until: at + AVATAR_URL_SEC * 1000 };
  }
  return out;
}

export async function reportAvatar(userId: string, reason: ReportReason): Promise<void> {
  await rpc('report_avatar', { p_user: userId, p_reason: reason });
}
