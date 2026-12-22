import assert from 'node:assert';
import {
  addFolder, addItem, addTag, cleanTag, EMPTY_LIBRARY, extOf, findItem, foldersOf, kindOfFile, listItems, moveItem, parseLibrary,
  removeFolder, removeItem, removeTag, renameFolder, renameItem, renameTag, tagCounts, toggleItemTag, MAX_TAGS_PER_ITEM,
  type LibItem, type Library,
} from './library/library.ts';

const item = (id: string, kind: LibItem['kind'], name: string, addedAt: number, extra: Partial<LibItem> = {}): LibItem =>
  ({ id, kind, name, folderId: null, tags: [], addedAt, file: `${kind}/${id}`, ...extra });

// 종류 짐작·확장자
assert.equal(kindOfFile('Marshall JCM800.NAM'), 'nam');
assert.equal(kindOfFile('song.mp3'), 'mp3');
assert.equal(kindOfFile('song.M4A'), 'mp3');
assert.equal(kindOfFile('readme.txt'), null);
assert.equal(extOf('a.b.WAV'), 'wav');
assert.equal(extOf('noext'), '');

// 태그 다듬기
assert.equal(cleanTag('  #Autumn   Leaves '), 'Autumn Leaves');
assert.equal(cleanTag('###'), null);
assert.equal(cleanTag('x'.repeat(50))?.length, 30);

// 추가 + 태그는 종류 상관없이 같이 씀 (대소문자 달라도 같은 태그)
let lib: Library = EMPTY_LIBRARY;
lib = addItem(lib, item('s1', 'mp3', 'Autumn Leaves.mp3', 1, { tags: ['Autumn Leaves', 'jazz'] }));
lib = addItem(lib, item('n1', 'nam', 'Clean Amp', 2, { tags: ['autumn leaves'] }));
lib = addItem(lib, item('i1', 'ir', '4x12 Cab', 3, { tags: ['#Autumn Leaves', ''] }));
lib = addItem(lib, item('i2', 'ir', 'Room', 4));
assert.deepEqual(lib.tags, ['Autumn Leaves', 'jazz']);
assert.deepEqual(findItem(lib, 'n1')?.tags, ['Autumn Leaves']);
assert.deepEqual(findItem(lib, 'i1')?.tags, ['Autumn Leaves']);
assert.deepEqual(listItems(lib, { tag: 'AUTUMN LEAVES' }).map((i) => i.id), ['i1', 'n1', 's1']);
assert.deepEqual(tagCounts(lib, 'Autumn Leaves'), { mp3: 1, nam: 1, ir: 1 });
assert.deepEqual(listItems(lib, { kind: 'ir' }).map((i) => i.id), ['i2', 'i1']); // 새것이 위로

// 태그 달기·떼기, 여러 개
lib = toggleItemTag(lib, 'i2', 'Ballad');
lib = toggleItemTag(lib, 'i2', 'jazz');
assert.deepEqual(findItem(lib, 'i2')?.tags, ['Ballad', 'jazz']);
assert.deepEqual(lib.tags, ['Autumn Leaves', 'jazz', 'Ballad']);
lib = toggleItemTag(lib, 'i2', 'JAZZ');
assert.deepEqual(findItem(lib, 'i2')?.tags, ['Ballad']);
let many = lib;
for (let k = 0; k < 30; k++) many = toggleItemTag(many, 's1', `t${k}`);
assert.equal(findItem(many, 's1')?.tags.length, MAX_TAGS_PER_ITEM);

// 새 태그만 먼저 만들기
const made = addTag(lib, ' Blues ');
assert.equal(made.tag, 'Blues');
assert.equal(addTag(made.lib, 'blues').tag, 'Blues');
assert.equal(addTag(lib, '  ').tag, null);

// 태그 이름 바꾸기·합치기·지우기
let r = renameTag(lib, 'jazz', 'Jazz Standards');
assert.deepEqual(findItem(r, 's1')?.tags, ['Autumn Leaves', 'Jazz Standards']);
r = renameTag(r, 'Ballad', 'jazz standards'); // 이미 있는 태그로 → 합침
assert.deepEqual(r.tags, ['Autumn Leaves', 'Jazz Standards']);
assert.deepEqual(findItem(r, 'i2')?.tags, ['Jazz Standards']);
r = removeTag(r, 'autumn leaves');
assert.deepEqual(r.tags, ['Jazz Standards']);
assert.deepEqual(findItem(r, 'n1')?.tags, []);
assert.equal(r.items.length, 4); // 파일은 그대로

// 폴더: 종류별, 같은 이름이면 그것 사용
let f = addFolder(lib, 'ir', 'Cabinets', 'fA');
lib = f.lib;
assert.equal(f.id, 'fA');
f = addFolder(lib, 'ir', ' cabinets ', 'fB');
assert.equal(f.id, 'fA');
f = addFolder(lib, 'nam', 'Cabinets', 'fC'); // 다른 종류는 따로
lib = f.lib;
assert.equal(f.id, 'fC');
assert.equal(addFolder(lib, 'ir', '   ').id, null);
lib = moveItem(lib, 'i1', 'fA');
lib = moveItem(lib, 'i2', 'fC'); // NAM 폴더로는 못 옮김
assert.equal(findItem(lib, 'i1')?.folderId, 'fA');
assert.equal(findItem(lib, 'i2')?.folderId, null);
assert.deepEqual(listItems(lib, { kind: 'ir', folder: 'fA' }).map((i) => i.id), ['i1']);
assert.deepEqual(listItems(lib, { kind: 'ir', folder: null }).map((i) => i.id), ['i2']);
lib = renameFolder(lib, 'fA', 'My Cabs');
assert.deepEqual(foldersOf(lib, 'ir').map((x) => x.name), ['My Cabs']);
lib = removeFolder(lib, 'fA'); // 안의 파일은 맨 위로
assert.equal(findItem(lib, 'i1')?.folderId, null);
assert.equal(lib.items.length, 4);

// 이름 바꾸기·지우기
lib = renameItem(lib, 'n1', '  Fender Twin  ');
assert.equal(findItem(lib, 'n1')?.name, 'Fender Twin');
assert.equal(renameItem(lib, 'n1', ' '), lib);
const del = removeItem(lib, 's1');
assert.equal(del.removed?.file, 'mp3/s1');
assert.equal(del.lib.items.length, 3);
assert.equal(removeItem(lib, 'zzz').removed, null);

// 저장값 읽기: 저장했던 것 그대로, 깨진 값은 빼기
lib = addFolder(lib, 'nam', 'Amps', 'fN').lib;
lib = moveItem(lib, 'n1', 'fN');
lib = addItem(lib, item('n2', 'nam', 'Lite one', 9, { slimmable: true }));
lib = addItem(lib, item('i3', 'ir', 'Stereo', 10, { ms: 1500, channels: 2 }));
assert.deepEqual(parseLibrary(JSON.stringify(lib)), lib);
assert.deepEqual(parseLibrary(null), EMPTY_LIBRARY);
assert.deepEqual(parseLibrary('{깨짐'), EMPTY_LIBRARY);
assert.deepEqual(parseLibrary('[1,2]'), EMPTY_LIBRARY);
const broken = parseLibrary(JSON.stringify({
  folders: [{ id: 'x', kind: 'ir', name: 'ok' }, { id: 'x', kind: 'ir', name: 'dup' }, { id: 'y', kind: 'zip', name: 'bad' }, null],
  tags: ['a', 'A', 5],
  items: [
    { id: '1', kind: 'nam', name: 'a', file: 'nam/1', folderId: 'x', tags: ['b', 'B'] }, // IR 폴더에 든 NAM → 맨 위로
    { id: '1', kind: 'nam', name: 'dup', file: 'nam/1b' },
    { id: '2', kind: 'mp3', name: '', file: 'mp3/2' },
    { id: '3', kind: 'ir', name: 'c' },
    'junk',
  ],
}));
assert.deepEqual(broken.folders, [{ id: 'x', kind: 'ir', name: 'ok' }]);
assert.deepEqual(broken.tags, ['a', 'b']);
assert.deepEqual(broken.items, [{ id: '1', kind: 'nam', name: 'a', file: 'nam/1', folderId: null, tags: ['b'], addedAt: 0 }]);

console.log('library 테스트 통과 ✅');
