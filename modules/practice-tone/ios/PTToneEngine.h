// 🎛 아이폰 톤 엔진: 마이크 → (원래 소리 + IR 울림) → 음량 → 이어폰 / 녹음 파일(.m4a)
// 소리를 깎는 장치(리미터·EQ)는 없음. 너무 크면 takeClip으로 알려 주기만 함.
// Swift가 읽는 헤더라 C++ 내용은 넣지 않음 (C++는 PTToneEngine.mm, cpp/ToneDsp).
#import <Foundation/Foundation.h>

NS_ASSUME_NONNULL_BEGIN

@interface PTToneEngine : NSObject

/// IR 파일 검사. 돌려주는 값: @{ @"ok": BOOL, @"ms": 길이, @"reason": empty / tooLong / silent / notAudio }
+ (NSDictionary<NSString *, id> *)checkIrAtPath:(NSString *)path NS_SWIFT_NAME(checkIr(path:));

/// 오디오 세션·IR·엔진 준비 (아직 소리는 안 남). recordPath가 있으면 그 파일에 녹음할 준비까지
- (nullable instancetype)initWithIrPath:(NSString *)irPath recordPath:(nullable NSString *)recordPath error:(NSError **)error
    NS_SWIFT_NAME(init(irPath:recordPath:));
- (instancetype)init NS_UNAVAILABLE;

/// 섞는 양(0~1)·음량(dB)·이어폰으로 듣기. 아무 때나 (소리 도중에도) 바꿀 수 있음
- (void)setMix:(double)mix levelDb:(double)levelDb monitor:(BOOL)monitor NS_SWIFT_NAME(set(mix:levelDb:monitor:));
/// 마이크·이어폰 켜기
- (BOOL)startAndReturnError:(NSError **)error;
/// 녹음 시작 (준비가 끝나 있어서 바로 시작됨)
- (void)startRecording;
/// 지난번 물어본 뒤로 소리가 너무 컸던 적이 있는지 (물어보면 지워짐)
- (BOOL)takeClip;
/// 녹음 파일 마무리 + 엔진 끄기 + 오디오 세션 되돌리기. 돌려주는 값: 녹음 중 소리가 너무 컸던 적이 있는지
- (BOOL)stop;

@end

NS_ASSUME_NONNULL_END
