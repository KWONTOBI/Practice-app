// 🎧 녹음에 백킹트랙(노래) 섞기 (Swift에서 부름). 계산은 cpp/BackingMix, 파일 풀기·압축은 PTBackingMix.mm
#import <Foundation/Foundation.h>

NS_ASSUME_NONNULL_BEGIN

@interface PTBackingMix : NSObject
/// take 파일에 노래들을 섞어 같은 이름으로 바꿔치기. parts: 노래마다 [at, from, len, rate]×n (초). 잘 되면 nil, 아니면 까닭(영어)
/// 몇 초 걸리므로 화면 스레드에서 부르지 말 것. 한 번에 하나씩만 (임시 파일 이름이 같음)
+ (nullable NSString *)mixTake:(NSString *)take
                         songs:(NSArray<NSString *> *)songs
                         parts:(NSArray<NSArray<NSNumber *> *> *)parts
                          gain:(double)gain
                        endSec:(double)endSec;
@end

NS_ASSUME_NONNULL_END
