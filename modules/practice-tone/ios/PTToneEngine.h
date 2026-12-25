// 🎸 아이폰 Rig 엔진: 입력(폰 마이크·오디오 인터페이스) → 입력 게인 → NAM A·B 섞기 → IR → 음량 → 이어폰 / 녹음(.m4a)
// 🎛 기본 이펙터: 게이트·컴프레서·오토와우는 NAM 앞, 코러스·딜레이·리버브는 IR 뒤 (cpp/FxDsp)
// 🔌 다른 앱의 AUv3 효과 하나를 'NAM 앞' 또는 '맨 뒤'에 끼울 수 있음 (PTAudioUnitHost)
// 오디오 인터페이스(USB)가 꽂혀 있으면 입력·출력을 그쪽으로 잡음 (꽂고 빼면 다시 연결).
// 소리를 깎는 장치(리미터·EQ)는 없음. 너무 크면 takeMeter의 clip으로 알려 주기만 함.
// Swift가 읽는 헤더라 C++ 내용은 넣지 않음 (C++는 PTToneEngine.mm, cpp/RigDsp·ToneDsp).
#import <Foundation/Foundation.h>
#import <AudioToolbox/AudioToolbox.h>

NS_ASSUME_NONNULL_BEGIN

/// 입력 채널 고르기: 0 이상 = 그 채널 하나 (0 = 1번)
static const NSInteger PTChannelAuto = -2;  ///< 소리가 들어오는 채널을 자동으로 (튜너와 같은 방식)
static const NSInteger PTChannelMix = -1;   ///< 모든 채널 평균

@interface PTToneEngine : NSObject

/// IR 파일 검사. @{ @"ok": BOOL, @"ms": 길이, @"channels": 1·2, @"reason": empty / tooLong / silent / notAudio }
+ (NSDictionary<NSString *, id> *)checkIrAtPath:(NSString *)path NS_SWIFT_NAME(checkIr(path:));
/// NAM 파일 검사. @{ @"ok": BOOL, @"slimmable": 작은 모델이 들어 있는지, @"rate": 모델 샘플레이트, @"reason": notNam / channels }
+ (NSDictionary<NSString *, id> *)checkNamAtPath:(NSString *)path NS_SWIFT_NAME(checkNam(path:));
/// 지금 연결된 입력·출력. @{ @"input": @{type, name, channels}, @"output": @{type, name} }
/// type: builtIn(폰 마이크·스피커) / usb(오디오 인터페이스) / wired(유선 이어폰) / bluetooth / receiver(통화 스피커) / other / none
+ (NSDictionary<NSString *, id> *)currentRoute NS_SWIFT_NAME(currentRoute());

/// 설치된 AUv3 효과 목록 (애플 기본 효과는 뺌). @[ @{ @"id", @"name", @"maker", @"kind": effect / music } ]
+ (NSArray<NSDictionary<NSString *, id> *> *)audioUnits NS_SWIFT_NAME(audioUnits());

/// 오디오 세션·엔진 준비 (아직 소리는 안 남)
- (nullable instancetype)initAndReturnError:(NSError **)error NS_SWIFT_NAME(init());

/// NAM 슬롯(0 = A, 1 = B)에 파일 불러오기 (path nil = 비우기). 시간이 걸리니 소리 스레드·화면 스레드 밖에서.
/// @{ @"ok": BOOL, @"slimmable", @"halfRate": Lite인데 반 속도로 계산, @"rateMismatch", @"reason" }
- (NSDictionary<NSString *, id> *)loadNamSlot:(NSInteger)slot path:(nullable NSString *)path lite:(BOOL)lite
    NS_SWIFT_NAME(loadNam(slot:path:lite:));
/// IR 불러오기 (path nil = 비우기). @{ @"ok": BOOL, @"ms", @"channels", @"reason" }
- (NSDictionary<NSString *, id> *)loadIrPath:(nullable NSString *)path NS_SWIFT_NAME(loadIr(path:));

/// AUv3 효과 불러오기 (ident nil = 비우기). 효과 앱이 뜰 때까지 기다리므로(최대 15초) 화면 스레드에서 부르면 안 됨.
/// 지난번 노브 설정을 기억해 두었으면 되살림.
/// @{ @"ok": BOOL, @"name", @"reason": failed / timeout / noInput / format / stopped, @"detail": 진짜 이유(영어) }
- (NSDictionary<NSString *, id> *)loadAudioUnit:(nullable NSString *)ident NS_SWIFT_NAME(loadAudioUnit(_:));
/// 불러온 AUv3 효과 (효과 화면 열기용). 없으면 nil
@property(nonatomic, readonly, nullable) AUAudioUnit *audioUnit;
/// 효과 켜기·끄기와 위치 (post YES = 맨 뒤, NO = NAM 앞). 아무 때나
- (void)setAudioUnitOn:(BOOL)on post:(BOOL)post NS_SWIFT_NAME(setAudioUnit(on:post:));
/// 지금 노브 설정을 기억 (효과 화면을 닫을 때. 끝낼 때는 stop이 알아서)
- (void)saveAudioUnitState;

/// 🎚 내 톤: 효과의 노브 설정을 톤마다 따로 기억. key = 톤 이름표 (영문 소문자·숫자·-)
/// 지금 노브 설정(또는 마지막으로 기억한 설정)을 톤 것으로 저장. engine은 켜져 있지 않으면 nil
+ (void)keepAudioUnit:(NSString *)ident forTone:(NSString *)key engine:(nullable PTToneEngine *)engine NS_SWIFT_NAME(keepAudioUnit(_:tone:engine:));
/// 톤에 저장해 둔 노브 설정으로 되돌림. 그 효과가 끼워져 있으면 바로, 아니면 다음에 불러올 때 적용
+ (void)useAudioUnit:(NSString *)ident forTone:(NSString *)key engine:(nullable PTToneEngine *)engine NS_SWIFT_NAME(useAudioUnit(_:tone:engine:));
/// 톤을 지울 때 저장해 둔 노브 설정도 지움
+ (void)dropAudioUnitForTone:(NSString *)key NS_SWIFT_NAME(dropAudioUnit(tone:));

/// 소리 설정. 아무 때나 (소리 도중에도) 바꿀 수 있음 (부드럽게 바뀜)
- (void)setInputGainDb:(double)inputGainDb
                 namOn:(BOOL)namOn
                namMix:(double)namMix
                  irOn:(BOOL)irOn
                 irMix:(double)irMix
               levelDb:(double)levelDb
               monitor:(BOOL)monitor
               channel:(NSInteger)channel
    NS_SWIFT_NAME(set(inputGainDb:namOn:namMix:irOn:irMix:levelDb:monitor:channel:));
/// 🎛 기본 이펙터 설정 (값 순서는 cpp/FxDsp.hpp의 FxParam, 모자라면 끔). 아무 때나
- (void)setFx:(NSArray<NSNumber *> *)values NS_SWIFT_NAME(setFx(_:));
/// 기본 이펙터 설정값 개수 (화면 쪽 코드와 같은 버전인지 확인용)
+ (NSInteger)fxCount NS_SWIFT_NAME(fxCount());

/// 입력·이어폰 켜기
- (BOOL)startAndReturnError:(NSError **)error NS_SWIFT_NAME(start());
/// 잠깐 멈춤 (다른 앱을 보는 동안 오래 조용할 때). 불러온 NAM·IR·AUv3 효과는 그대로 둠
- (void)pause;
/// 다시 이어 감 (멈춘 적이 없어도 불러도 됨: 멈춰 있으면 다시 켬)
- (BOOL)resumeAndReturnError:(NSError **)error NS_SWIFT_NAME(resume());
/// 켜져 있어야 하는데 다른 것(다른 재생기·전화) 때문에 멈췄으면 다시 켬. 화면 스레드에서 0.5초마다
- (void)keepAlive;

/// 켜진 채로 녹음 준비: 그 파일(.m4a)을 염. dry YES = 효과를 거치지 않은 소리로
- (BOOL)prepareRecordingAtPath:(NSString *)path dry:(BOOL)dry error:(NSError **)error NS_SWIFT_NAME(prepareRecording(path:dry:));
/// 녹음 시작 (준비가 끝나 있어서 바로 시작됨)
- (void)startRecording;
/// 녹음 끝 (소리는 계속 남). @{ @"clipped": 녹음 중 소리가 너무 컸던 적, @"interrupted": 다른 앱·전화 때문에 끊긴 적 }
- (NSDictionary<NSString *, id> *)finishRecording;
/// 지난번 물어본 뒤의 입력 크기. @{ @"peak": 0~1, @"rms": 0~1, @"clip": 출력이 너무 컸는지, @"channel": 쓰는 채널(0부터), @"channels": 입력 채널 수,
///   @"auDead": AUv3 효과 앱이 멈췄는지, @"auIn"·@"auOut": 효과에 들어간·나온 소리 크기, @"auError": 효과의 마지막 오류 번호 (0 = 없음) }
- (NSDictionary<NSString *, id> *)takeMeter;
/// 🎤 튜너: 효과를 거치기 전 소리를 나눠 줌 (켜면 쌓기 시작). Rig 소리는 그대로 남
- (void)setTap:(BOOL)on NS_SWIFT_NAME(setTap(_:));
/// 쌓인 소리 꺼내기: float32 [샘플레이트, 소리…]. 한 스레드에서만 (setTap도 같은 스레드에서)
- (NSData *)readTap;

/// 켠 뒤로 지금까지 받은 소리 길이(초). 다른 앱을 보는 동안 끊겼는지 확인하는 데 씀
@property(nonatomic, readonly) double heardSeconds;
/// 마지막으로 소리가 멈춘 까닭 (영어, 원인 찾기용). 없으면 빈 글자
@property(nonatomic, readonly, copy) NSString *lastProblem;
- (void)clearProblem;
/// 오래 조용해서 일부러 멈춰 둔 상태인지
@property(nonatomic, readonly) BOOL isPaused;

/// 녹음 파일 마무리 + 엔진 끄기 + 오디오 세션 되돌리기
- (void)stop;

@end

NS_ASSUME_NONNULL_END
