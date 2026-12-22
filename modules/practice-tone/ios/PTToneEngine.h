// 🎸 아이폰 Rig 엔진: 입력(폰 마이크·오디오 인터페이스) → 입력 게인 → NAM A·B 섞기 → IR → 음량 → 이어폰 / 녹음(.m4a)
// 오디오 인터페이스(USB)가 꽂혀 있으면 입력·출력을 그쪽으로 잡음 (꽂고 빼면 다시 연결).
// 소리를 깎는 장치(리미터·EQ)는 없음. 너무 크면 takeMeter의 clip으로 알려 주기만 함.
// Swift가 읽는 헤더라 C++ 내용은 넣지 않음 (C++는 PTToneEngine.mm, cpp/RigDsp·ToneDsp).
#import <Foundation/Foundation.h>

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

/// 오디오 세션·엔진 준비 (아직 소리는 안 남)
- (nullable instancetype)initAndReturnError:(NSError **)error NS_SWIFT_NAME(init());

/// NAM 슬롯(0 = A, 1 = B)에 파일 불러오기 (path nil = 비우기). 시간이 걸리니 소리 스레드·화면 스레드 밖에서.
/// @{ @"ok": BOOL, @"slimmable", @"halfRate": Lite인데 반 속도로 계산, @"rateMismatch", @"reason" }
- (NSDictionary<NSString *, id> *)loadNamSlot:(NSInteger)slot path:(nullable NSString *)path lite:(BOOL)lite
    NS_SWIFT_NAME(loadNam(slot:path:lite:));
/// IR 불러오기 (path nil = 비우기). @{ @"ok": BOOL, @"ms", @"channels", @"reason" }
- (NSDictionary<NSString *, id> *)loadIrPath:(nullable NSString *)path NS_SWIFT_NAME(loadIr(path:));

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

/// 입력·이어폰 켜기. recordPath가 있으면 그 파일(.m4a)에 녹음할 준비까지 (startRecording으로 바로 시작)
- (BOOL)startWithRecordPath:(nullable NSString *)recordPath error:(NSError **)error NS_SWIFT_NAME(start(recordPath:));
/// 녹음 시작 (준비가 끝나 있어서 바로 시작됨)
- (void)startRecording;
/// 지난번 물어본 뒤의 입력 크기. @{ @"peak": 0~1, @"rms": 0~1, @"clip": 출력이 너무 컸는지, @"channel": 쓰는 채널(0부터), @"channels": 입력 채널 수 }
- (NSDictionary<NSString *, id> *)takeMeter;
/// 켜져 있는 동안 다른 앱(예: 다른 앰프 앱)·전화가 소리를 가져가서 멈춘 적이 있는지
@property(nonatomic, readonly) BOOL interrupted;
/// 녹음 파일 마무리 + 엔진 끄기 + 오디오 세션 되돌리기. 돌려주는 값: 녹음 중 소리가 너무 컸던 적이 있는지
- (BOOL)stop;

@end

NS_ASSUME_NONNULL_END
