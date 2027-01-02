# 🏪 스토어 소개 문구 (App Store)

> **고치는 법**: 이 파일을 고친 뒤 `node store/make-config.cjs` → 글자 수를 검사하고 `store.config.json`을 다시 만들어요. 커밋·푸시한 뒤 Claude에게 "소개 글 다시 올려줘"라고 하면 GitHub 작업(`store-text`)이 앱스토어에 올려요 (순서는 CHECKLIST.md 5번).
> 글자 수 제한: 이름 30자 · 부제 30자 · 프로모션 문구 170자 · 설명 4000자 · **키워드 100바이트** (애플 도움말 기준. 한글은 한 글자가 3바이트라 약 30글자. 쉼표로 구분, 띄어쓰기 없이. 이름·부제에 있는 낱말은 이미 검색되니 빼기)
> **"새로운 기능"은 업데이트마다 새로 쓰기**: 스토어의 "이 버전의 새로운 기능" 칸에 들어가요 (4000자, 업데이트에는 꼭 있어야 함)
> **이모지(그림글자) 쓰지 않기**: 애플이 소개 글의 이모지를 받지 않아서 설명·키워드·지원 URL이 통째로 안 채워져요 (2026-12-25에 겪음. `make-config.cjs`가 미리 검사해요)
> "곧 나올 기능"은 소개 글에 쓰지 않기: 지금 버전에 없는 기능을 적으면 심사에서 걸릴 수 있어요 (심사 지침 2.3)
> 다른 언어(일본어·스페인어 등)는 출시 국가를 정한 뒤 추가하면 돼요.

## 공통
| 항목 | 값 |
|---|---|
| 홈 화면 이름 | Practice&P's |
| 스토어 이름 | Practice and peace |
| 카테고리 | 음악 (보조: 교육) |
| 가격 | 무료 |
| 출시 방식 | 심사 통과 뒤 **내가 버튼을 눌러** 출시 (자동 출시 X) |
| 지원 URL | https://kwontobi.github.io/Practice-app/ |
| 개인정보처리방침 URL | https://kwontobi.github.io/Practice-app/privacy.html |
| 저작권 표시 | 2026 YOUNGDAE KWON (App Store Connect 칸에는 © 없이 "연도 이름"만) |

## 🇰🇷 한국어
**부제 (30자)**: 연습 목표 선언, 연속 기록 쌓기

**프로모션 문구 (170자)**: 오늘 무엇을 연습할지 선언하고, 타이머로 시간을 재고, 앨범에 도장을 모으며 연속 기록을 이어 가세요. 처음 녹음과 지금을 나란히 들으면 실력이 는 게 들려요. 튜너·메트로놈·구간 반복 플레이어도 함께!

**키워드 (100바이트)**: 튜너,메트로놈,기타,베이스,드럼,피아노,보컬,악기,구간반복,녹음,타이머

**새로운 기능**:
```
알에서 동물 친구가 태어나요!

- 연습한 날이 30일 쌓일 때마다 새 알이 찾아와요. 10일 더 연습하면 알이 깨어나고, 악기를 연주하는 동물 친구가 태어나요. 바이올린 켜는 펭귄부터 전설 속 불사조까지 모두 10마리예요.
- 도장에서 먼저 만난 동물이 알에서 태어나요. 그 10일 동안 연습과 녹음을 많이 할수록 귀한 동물을 만날 가능성이 커져요.
- 며칠 쉬어도 알은 깨지지 않고 그대로 기다려 줘요.
- 태어난 친구는 도장 앨범의 '내 친구들'에 모여요. 누구와 같이 연습할지 골라 보세요.
- 비둘기와 동물 그림을 크레용 느낌으로 새로 그렸어요.
- NAM 앰프 소리를 내는 계산을 더 가볍게 만들었어요.
- 화면이 좁은 폰에서 +10 버튼이 잘리던 문제를 고쳤어요.

오늘도 즐겁게 연습하세요!
```

**설명**:
```
Practice and peace는 연주자를 위한 연습 동기부여 앱이에요.

[오늘의 연습 목표 선언]
교재·앨범·곡·릭 중에서 오늘 연습할 것을 정하고 선언하세요. 선언은 스스로에게 강한 동기가 돼요.

[카운트인 후 녹음]
메트로놈이 1~2마디를 세어 준 뒤 녹음이 시작돼요. 녹음하는 동안 메트로놈을 계속 들을 수도 있어요. 다 하면 "일일연습 완료!" 도장!

[노래와 같이 녹음]
플레이어에 노래(백킹트랙)를 올려 두면 녹음할 때 노래가 같이 시작하고, 내 연주와 노래가 한 녹음에 담겨요. 이때는 메트로놈 없이 바로 시작해요. 어려운 곡은 속도를 미리 늦춰 두고 녹음하세요. 이어폰을 끼면 가장 깨끗하게 녹음돼요.

[도장 앨범]
받은 도장은 앨범에 차곡차곡 모여요. 도장 색도 고를 수 있어요. 가끔은 평소와 다른 도장이 찍히기도 해요!

[내 비둘기와 동물 친구들]
연습한 날이 쌓이면 자라는 작은 비둘기. 연습한 날 30일마다 새 알도 찾아와서, 10일 더 연습하면 악기를 연주하는 동물 친구가 태어나요. 며칠 쉬어도 모두 그대로 기다려 줘요.

[크로매틱 튜너]
악기든 노래든 한 음만 내면 음 이름과 몇 센트 벗어났는지 바로 보여 줘요. 5현 베이스의 가장 낮은 줄부터 피아노 맨 끝 건반까지. 기타·베이스·우쿨렐레는 '줄 맞추기'로 드롭 D, 오픈 G, DADGAD 같은 튜닝을 한 줄씩, 또는 한 번에 맞춰요. 귀로 맞추는 기준음은 줄 튕기기·오르간·바이올린·더블베이스 소리 중에 골라요.

[메트로놈]
30~300 BPM, 다양한 박자와 잇단음, 소리 4종, 탭 템포.

[Rig]
노이즈 게이트·컴프레서·오토와우·코러스·딜레이 2종·리버브 3종이 들어 있어요. 가지고 있는 NAM 앰프 모델과 IR 파일도 불러와 그 소리로 연습하고 녹음하세요. 마음에 드는 소리는 '내 톤'으로 저장하고, 연습 목표에 연결해 두면 연습을 시작할 때 저절로 켜져요. 아이폰·아이패드에서는 외부 이펙트(AUv3) 앱도 불러와 함께 쓸 수 있어요. 유선 이어폰과 오디오 인터페이스를 추천해요.

[연습 플레이어]
노래 파일을 불러와 A-B 구간 반복, 50~150% 속도 조절(음 높이 유지), 노래에 맞춰 톡톡 두드려 박자(BPM) 재기.

[연습 타이머]
목표마다 있는 스톱워치 버튼으로 연습 시간을 재요. 모은 시간이 목표 카드와 기록에 남아요.

[연속 기록과 도장 달력]
연습한 날마다 달력에 도장이 찍혀요. 연속 기록, 최고 기록, 이번 달 연습 시간을 한눈에.

[처음 vs 지금]
같은 곡을 다시 녹음하면 처음 녹음과 지금 녹음을 나란히 들어 볼 수 있어요. 그동안 얼마나 늘었는지 귀로 확인하세요.

[연습 알림]
매일 원하는 시각(몇 시 몇 분까지)에 알려 드려요. 그날 이미 연습했다면 알림이 오지 않아요.

[계정 없이, 내 폰에만]
모든 기록은 내 기기에만 저장돼요. 회원가입이 필요 없어요.

[기록 백업]
목표·도장·연습 기록을 파일 하나로 저장해 두었다가 새 폰에서 되살릴 수 있어요. 녹음은 '내보내기'로 따로 저장했다가 새 폰의 목표에 다시 넣을 수 있어요.

[14개 언어 지원]
한국어, English, 日本語, 简体中文, Español, Русский, Português, हिन्दी, Deutsch, Français, Nederlands, Italiano, Bahasa Indonesia, ไทย

[이 앱을 만든 이유]
연습하겠다고 마음만 먹고 악기를 케이스에 고이 모셔 둔 적, 다들 있잖아요? 오늘 뭘 연습할지 콕 집어 선언하면, 그 약속이 슬쩍 등을 떠밀어 줘요. 선언하고, 녹음하고, 도장 쾅!
```

## 🇺🇸 English
**Subtitle (30)**: Declare goals, keep the streak

**Promotional text (170)**: Declare today's practice, time it, and collect stamps to keep your streak. Hear your first recording next to today's. Tuner, metronome and loop player included!

**Keywords (100)**: tuner,metronome,guitar,bass,drums,piano,vocal,violin,music,instrument,loop,timer,journal,effects

**What's New**:
```
Animal friends now hatch from eggs!

- Every 30 practice days, a new egg arrives. Practice 10 more days and it hatches into an animal that plays an instrument. There are 10 to meet, from a penguin on violin to a legendary phoenix.
- Animals you've already met on a stamp can hatch. The more you practice and record during those 10 days, the better your chance of a rare one.
- Take a break whenever you need to. The egg simply waits for you.
- Your friends gather under "My friends" in the stamp album. Pick who practices with you.
- The dove and the animals are redrawn in a soft crayon style.
- NAM amp sounds now need less processing power.
- Fixed the +10 button being cut off on narrow screens.

Happy practicing!
```

**Description**:
```
Practice and peace is a motivation app for musicians.

DECLARE TODAY'S PRACTICE GOAL
Pick what you'll practice today — a method book, an album, a song or a lick — and declare it. A declared goal is a promise that keeps you going.

COUNT-IN, THEN RECORD
The metronome counts one or two bars, then recording starts. Keep the click playing while you record if you like. Finish your goal and get a "Daily practice done!" stamp.

RECORD WITH A SONG
Open a song or backing track in the player and it starts together with your recording. Your playing and the song end up in one take. With a song, recording starts right away without the count-in. Is it a hard one? Slow the song down before you record. Headphones give the cleanest result.

STAMP ALBUM
Every stamp you earn is kept in your album. Pick your ink color — and now and then, a different stamp may surprise you!

YOUR DOVE AND ANIMAL FRIENDS
A little dove grows as your practice days add up. Every 30 practice days a new egg arrives, and after 10 more it hatches into an animal that plays an instrument. Take a break and they simply wait for you.

CHROMATIC TUNER
Play or sing one note and see its name and how many cents off it is, from the lowest string of a 5-string bass to the last key of a piano. For guitar, bass and ukulele, switch to “By string” for tunings like Drop D, Open G and DADGAD, one string at a time or all at once. Tune by ear with a reference tone: plucked string, organ, violin or double bass.

METRONOME
30–300 BPM, many time signatures and tuplets, 4 sounds, tap tempo.

RIG
Built-in noise gate, compressor, auto-wah, chorus, 2 delays and 3 reverbs. Load your own NAM amp models and IR files, then practice and record with that sound. Save your favorite sounds as tones and link one to a practice goal — it turns on when you start practicing. On iPhone and iPad you can also use AUv3 effect apps. Wired headphones and an audio interface are recommended.

PRACTICE PLAYER
Open a song file, loop A-B sections, change speed from 50% to 150% without changing pitch, and tap along to measure the tempo (BPM).

PRACTICE TIMER
Time each goal with the stopwatch button. Your minutes add up on the goal card and in your log.

STREAKS AND A STAMP CALENDAR
Every practice day gets a stamp on the calendar. See your current streak, best streak and this month's practice time at a glance.

FIRST VS NOW
Record the same song again and play your first recording side by side with today's. Hear how far you've come.

PRACTICE REMINDER
A daily reminder at the exact time you choose, down to the minute — skipped on days you've already practiced.

NO ACCOUNT, STAYS ON YOUR PHONE
Everything is stored on your device. No sign-up needed.

BACKUP
Save your goals, stamps and practice log to one file and restore them on a new phone. Recordings can be exported separately and put back into your goals on the new phone.

14 LANGUAGES

WHY WE MADE THIS APP
We've all promised to practice and then left the instrument snoozing in its case, right? Declare exactly what you'll practice today, and that promise gives you a gentle push. Declare, record, stamp!
```

## 📝 심사원에게 남길 메모 (App Review Information → Notes)
```
- No account or login is needed. All data is stored on the device only.
- Sharing between users, which the welcome card mentions as a future update, is not part of this version: there is no sign-in, upload or server connection. It is switched off when the app is built and cannot be switched on remotely.
- Microphone is used for practice recording, the tuner, and the Rig (amp and effect sounds for a connected instrument).
- Rig (Goals tab > Rig): plays the live input through built-in effects (noise gate, compressor, auto-wah, chorus, delay, reverb) and optional user-imported NAM amp models and IR files, and can host one AUv3 effect app already installed on the device. Everything runs on the device; the app does not download or sell any models or plug-ins. To try it without a guitar, connect wired headphones and use the built-in mic.
- Background audio (UIBackgroundModes: audio) is used only by the Rig: musicians keep hearing their live instrument while they look at sheet music or play a backing track in another app. To test: connect wired headphones, Goals tab > Rig > turn sound on, then switch to another app. It turns off with the same button and pauses by itself after 30 minutes of silence. If the user links a saved tone to a practice goal, starting that goal's timer or recording also turns the Rig on.
- The inter-app-audio entitlement is used only so that iOS lists third-party AUv3 effects (hosting). The app does not publish or connect Inter-App Audio nodes.
- Easter eggs: the completion stamp sometimes shows another picture instead of a dove, with a short animation: rock star dove (1 in 30), monster (1 in 50), honey badger (1 in 80), golden dove (1 in 300), owl (11 pm-4 am, 1 in 5), a dove playing the goal's own instrument (1 in 6), holiday doves (Jan 1, Lunar New Year, Chuseok, Oct 31, Dec 25), and a crowned animal every 50 stamps. Stamp color is chosen in Settings; 1 in 8 stamps uses a color not in the list (black, yellow, mint, silver). All stamps are kept in Goals tab > Stamp album; completing a set of hidden stamps plays a short animal concert there. The Goals tab also shows a small dove that grows with days practiced, and animals that peek from the screen edge laugh when tapped. Cosmetic only; no purchase, currency or reward.
- Notifications are optional (Settings (gear icon) > Practice reminder) and are local only.
- New in 1.0.2: eggs and animal friends. Every 30 practice days an egg appears on the Goals tab; after 10 more practice days the user taps it and one of 10 animals hatches. Only animals already seen on a stamp can hatch (stamp odds: penguin, owl, pelican 1 in 25; eagle, ostrich 1 in 60; dodo 1 in 120; cerberus, centaur, phoenix 1 in 300), and practicing more makes the rare ones more likely. It needs real practice days, so it cannot be reached in a short test, but the collection and its rules are visible right away in Goals tab > Stamp album > My friends. Cosmetic only; nothing is sold.
- Record along with a song: Player tab > Load a song > Add files (any audio file), then Goals tab > add a goal > Record. The song starts with the recording. Please use wired headphones; the app mixes the song into the recording on the device after Stop.
- The photo library and camera purpose strings are in this build because it contains an image picker library for the profile picture of the future sharing feature. No screen in this version opens the photo library or the camera, and the app does not ask for either permission.
```
> 다음 업데이트 때는 "New in 1.0.2" 줄을 그 버전에서 새로 생긴 것으로 바꾸기 (심사 지침 2.3.1: 새 기능은 메모에 구체적으로)

1.1(공유 기능)부터는 아래 메모로 바꾸기:
```
- Login is only needed for sharing. Goals, tuner, metronome and player work without an account.
- Login uses a 6-digit code sent by email. Please use this test inbox to receive the code:
  (심사용 Gmail 주소와 비밀번호는 여기 App Store Connect 화면에만 직접 적기 — 깃·채팅에 적지 않기)
- Account deletion: Goals tab > person icon (top right) > Delete account.
- Microphone is used for practice recording, the tuner, and the Rig (amp and effect sounds for a connected instrument).
- Rig (Goals tab > Rig): plays the live input through built-in effects (noise gate, compressor, auto-wah, chorus, delay, reverb) and optional user-imported NAM amp models and IR files, and can host one AUv3 effect app already installed on the device. Everything runs on the device; the app does not download or sell any models or plug-ins. To try it without a guitar, connect wired headphones and use the built-in mic.
- Background audio (UIBackgroundModes: audio) is used only by the Rig: musicians keep hearing their live instrument while they look at sheet music or play a backing track in another app. To test: connect wired headphones, Goals tab > Rig > turn sound on, then switch to another app. It turns off with the same button and pauses by itself after 30 minutes of silence. If the user links a saved tone to a practice goal, starting that goal's timer or recording also turns the Rig on.
- The inter-app-audio entitlement is used only so that iOS lists third-party AUv3 effects (hosting). The app does not publish or connect Inter-App Audio nodes.
- Easter eggs: the completion stamp sometimes shows another picture instead of a dove, with a short animation: rock star dove (1 in 30), monster (1 in 50), honey badger (1 in 80), golden dove (1 in 300), owl (11 pm-4 am, 1 in 5), a dove playing the goal's own instrument (1 in 6), holiday doves (Jan 1, Lunar New Year, Chuseok, Oct 31, Dec 25), and a crowned animal every 50 stamps. Stamp color is chosen in Settings; 1 in 8 stamps uses a color not in the list (black, yellow, mint, silver). All stamps are kept in Goals tab > Stamp album; completing a set of hidden stamps plays a short animal concert there. The Goals tab also shows a small dove that grows with days practiced, and animals that peek from the screen edge laugh when tapped. Cosmetic only; no purchase, currency or reward.
- Eggs and animal friends. Every 30 practice days an egg appears on the Goals tab; after 10 more practice days the user taps it and one of 10 animals hatches. Only animals already seen on a stamp can hatch (stamp odds: penguin, owl, pelican 1 in 25; eagle, ostrich 1 in 60; dodo 1 in 120; cerberus, centaur, phoenix 1 in 300), and practicing more makes the rare ones more likely. It needs real practice days, so it cannot be reached in a short test, but the collection and its rules are visible right away in Goals tab > Stamp album > My friends. Cosmetic only; nothing is sold.
```
