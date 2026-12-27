// 맥에서 우리 아이패드 앱이 어떻게 움직이는지 재 보는 작은 시험 앱 (run.sh가 만들고 돌림. 진짜 앱에는 안 들어감)
//   probe facts            : 소리 장치 이름·종류, 한 번에 오가는 소리 개수
//   probe rig <초> [dB]    : 진짜 Rig 엔진(PTToneEngine)을 켜고 '소리 켜기' (dB = 입력 크기)
//   probe pick <시트 0/1>  : 파일 고르는 창을 띄우고, 어떤 순서로 답이 오는지 적음
#include <mach/mach_time.h>
#import <AVFoundation/AVFoundation.h>
#import <UIKit/UIKit.h>
#import <UniformTypeIdentifiers/UniformTypeIdentifiers.h>
#include <atomic>
#include <map>
#include <string>
#import "PTToneEngine.h"

static NSArray<NSString *> *gArgs;
static void say(NSString *s) {
  std::printf("%s\n", s.UTF8String);
  std::fflush(stdout);
}
#define SAY(...) say([NSString stringWithFormat:__VA_ARGS__])

static void after(double sec, dispatch_block_t work) {
  dispatch_after(dispatch_time(DISPATCH_TIME_NOW, int64_t(sec * NSEC_PER_SEC)), dispatch_get_main_queue(), work);
}

static void sayRoute(NSString *when) {
  AVAudioSession *s = AVAudioSession.sharedInstance;
  SAY(@"[%@] rate=%.0f io=%.5fs(=%.0f) inLat=%.4f outLat=%.4f inCh=%ld outCh=%ld", when, s.sampleRate, s.IOBufferDuration,
      s.IOBufferDuration * s.sampleRate, s.inputLatency, s.outputLatency, long(s.inputNumberOfChannels), long(s.outputNumberOfChannels));
  for (AVAudioSessionPortDescription *p in s.currentRoute.inputs) {
    SAY(@"   in  type=%@ name=%@ uid=%@", p.portType, p.portName, p.UID);
    for (AVAudioSessionChannelDescription *c in p.channels) SAY(@"       ch %lu name=%@", (unsigned long)c.channelNumber, c.channelName);
  }
  for (AVAudioSessionPortDescription *p in s.currentRoute.outputs) SAY(@"   out type=%@ name=%@ uid=%@", p.portType, p.portName, p.UID);
  for (AVAudioSessionPortDescription *p in s.availableInputs) SAY(@"   may type=%@ name=%@ uid=%@", p.portType, p.portName, p.UID);
}

@interface Probe : UIResponder <UIApplicationDelegate, UIWindowSceneDelegate, UIDocumentPickerDelegate, UIAdaptivePresentationControllerDelegate>
@property(nonatomic, strong) UIWindow *window;
@end

@implementation Probe {
  AVAudioEngine *_engine;
  PTToneEngine *_rig;
  NSDate *_began;
}

// iOS 27 SDK로 만든 앱은 '장면(Scene)' 방식이 아니면 켜지자마자 꺼짐 → 앱과 장면을 이 클래스 하나로 (Info.plist의 UIApplicationSceneManifest와 짝)
- (UISceneConfiguration *)application:(UIApplication *)app configurationForConnectingSceneSession:(UISceneSession *)session options:(UISceneConnectionOptions *)opts {
  UISceneConfiguration *c = [[UISceneConfiguration alloc] initWithName:@"probe" sessionRole:session.role];
  c.delegateClass = Probe.class;
  return c;
}

- (void)scene:(UIScene *)scene willConnectToSession:(UISceneSession *)session options:(UISceneConnectionOptions *)opts {
  static Probe *keep; keep = self;
  self.window = [[UIWindow alloc] initWithWindowScene:(UIWindowScene *)scene];
  UIViewController *root = [UIViewController new];
  root.view.backgroundColor = UIColor.systemTealColor;
  self.window.rootViewController = root;
  [self.window makeKeyAndVisible];
  NSProcessInfo *info = NSProcessInfo.processInfo;
  SAY(@"os=%@ iOSAppOnMac=%d catalyst=%d idiom=%ld", info.operatingSystemVersionString, info.isiOSAppOnMac, info.isMacCatalystApp,
      long(UIDevice.currentDevice.userInterfaceIdiom));
  NSString *what = gArgs.count > 1 ? gArgs[1] : @"facts";
  after(1.0, ^{
    if ([what isEqualToString:@"rig"]) [self rig];
    else if ([what isEqualToString:@"pick"]) [self pick];
    else [self facts];
  });
}

// ---------- 소리 장치
- (void)facts {
  [AVAudioSession.sharedInstance requestRecordPermission:^(BOOL ok) {
    dispatch_async(dispatch_get_main_queue(), ^{
      SAY(@"mic permission=%d", ok);
      [self measure];
    });
  }];
}

- (void)measure {
  AVAudioSession *s = AVAudioSession.sharedInstance;
  NSError *err = nil;
  sayRoute(@"before");
  BOOL ok = [s setCategory:AVAudioSessionCategoryPlayAndRecord mode:AVAudioSessionModeMeasurement
                   options:AVAudioSessionCategoryOptionDefaultToSpeaker | AVAudioSessionCategoryOptionAllowBluetoothA2DP | AVAudioSessionCategoryOptionMixWithOthers
                     error:&err];
  SAY(@"setCategory=%d %@", ok, err);
  err = nil; ok = [s setPreferredSampleRate:48000 error:&err]; SAY(@"setPreferredSampleRate=%d %@", ok, err);
  err = nil; ok = [s setPreferredIOBufferDuration:0.005 error:&err]; SAY(@"setPreferredIOBufferDuration=%d %@", ok, err);
  err = nil; ok = [s setActive:YES error:&err]; SAY(@"setActive=%d %@", ok, err);
  sayRoute(@"active");
  _engine = [AVAudioEngine new];
  AVAudioFormat *in = [_engine.inputNode outputFormatForBus:0], *out = [_engine.outputNode inputFormatForBus:0];
  SAY(@"inputNode=%@", in);
  SAY(@"outputNode=%@", out);
  if (in.sampleRate <= 0 || in.channelCount == 0) { SAY(@"no microphone"); exit(3); }
  // 소리 스레드에서 크기만 적어 둠 (고정된 칸)
  constexpr int kMax = 512;
  static std::atomic<int> nin{0}, nout{0};
  static UInt32 fin[kMax], fout[kMax];
  static uint64_t tin[kMax], tout[kMax];
  AVAudioSinkNode *sink = [[AVAudioSinkNode alloc] initWithReceiverBlock:^OSStatus(const AudioTimeStamp *, AVAudioFrameCount n, const AudioBufferList *) {
    const int i = nin.fetch_add(1);
    if (i < kMax) { fin[i] = n; tin[i] = mach_absolute_time(); }
    return noErr;
  }];
  AVAudioSourceNode *src = [[AVAudioSourceNode alloc] initWithRenderBlock:^OSStatus(BOOL *quiet, const AudioTimeStamp *, AVAudioFrameCount n, AudioBufferList *abl) {
    const int i = nout.fetch_add(1);
    if (i < kMax) { fout[i] = n; tout[i] = mach_absolute_time(); }
    for (UInt32 b = 0; b < abl->mNumberBuffers; b++) memset(abl->mBuffers[b].mData, 0, abl->mBuffers[b].mDataByteSize);
    *quiet = YES;
    return noErr;
  }];
  [_engine attachNode:sink];
  [_engine attachNode:src];
  [_engine connect:_engine.inputNode to:sink format:in];
  [_engine connect:src to:_engine.mainMixerNode format:[[AVAudioFormat alloc] initStandardFormatWithSampleRate:in.sampleRate channels:2]];
  [_engine prepare];
  err = nil; ok = [_engine startAndReturnError:&err];
  SAY(@"start=%d %@", ok, err);
  sayRoute(@"running");
  after(3, ^{
    mach_timebase_info_data_t tb; mach_timebase_info(&tb);
    auto show = [&](const char *name, int n, UInt32 *f, uint64_t *t) {
      std::map<UInt32, int> count;
      for (int i = 0; i < std::min(n, kMax); i++) count[f[i]]++;
      std::string line;
      for (auto &c : count) line += " " + std::to_string(c.first) + "×" + std::to_string(c.second);
      SAY(@"%s: %d번 부름, 한 번에%s", name, n, line.c_str());
      std::string gap;
      for (int i = 1; i < std::min(n, 24); i++) { char b[24]; std::snprintf(b, sizeof b, " %.1f", double(t[i] - t[i - 1]) * tb.numer / tb.denom / 1e6); gap += b; }
      SAY(@"   사이(ms):%s", gap.c_str());
    };
    show("입력", nin.load(), fin, tin);
    show("출력", nout.load(), fout, tout);
    SAY(@"route by engine: %@", [PTToneEngine currentRoute]);
    SAY(@"audio units: %@", [PTToneEngine audioUnits]);
    SAY(@"끝");
    exit(0);
  });
}

// ---------- 진짜 Rig 엔진
- (void)rig {
  NSError *err = nil;
  _rig = [[PTToneEngine alloc] initAndReturnError:&err];
  if (!_rig) { SAY(@"rig 실패 %@", err); exit(4); }
  [_rig setInputGainDb:gArgs.count > 3 ? gArgs[3].doubleValue : 0 namOn:YES namMix:0 irOn:YES irMix:1 levelDb:0 monitor:YES channel:PTChannelAuto];
  const BOOL ok = [_rig startAndReturnError:&err];
  SAY(@"rig start=%d %@", ok, err);
  sayRoute(@"rig");
  SAY(@"route: %@", [PTToneEngine currentRoute]);
  const double sec = gArgs.count > 2 ? gArgs[2].doubleValue : 6;
  for (int i = 1; i <= int(sec); i++) after(i, ^{
    NSDictionary *m = [self->_rig takeMeter];
    SAY(@"%2d초  입력 %d번  가장 큰 값 %.3f  막음 %@", i, [m[@"channel"] intValue] + 1, [m[@"peak"] doubleValue], m[@"howl"] ?: @"-");
  });
  after(sec + 0.5, ^{ [self->_rig stop]; SAY(@"끝"); exit(0); });
}

// ---------- 파일 고르는 창
- (void)pick {
  UIViewController *top = self.window.rootViewController;
  const int sheet = gArgs.count > 2 ? gArgs[2].intValue : 0;
  UIDocumentPickerViewController *p = [[UIDocumentPickerViewController alloc] initForOpeningContentTypes:@[ UTTypeAudio ] asCopy:YES];
  p.delegate = self;
  p.presentationController.delegate = self;
  p.allowsMultipleSelection = YES;
  p.modalPresentationStyle = UIModalPresentationPageSheet;
  _began = NSDate.date;
  void (^open)(UIViewController *) = ^(UIViewController *vc) {
    SAY(@"present 시작 (시트 위=%d)", sheet);
    [vc presentViewController:p animated:YES completion:^{ [self at:@"present 끝"]; }];
  };
  if (sheet) {
    UIViewController *mid = [UIViewController new];
    mid.view.backgroundColor = UIColor.systemYellowColor;
    mid.modalPresentationStyle = UIModalPresentationPageSheet;
    [top presentViewController:mid animated:NO completion:^{ open(mid); }];
  } else open(top);
  after(40, ^{ [self at:@"시간 끝"]; exit(5); });
}
- (void)at:(NSString *)what { SAY(@"%6.2fs %@", -_began.timeIntervalSinceNow, what); }
- (void)documentPicker:(UIDocumentPickerViewController *)c didPickDocumentsAtURLs:(NSArray<NSURL *> *)urls {
  [self at:[NSString stringWithFormat:@"didPick %@", urls]];
  for (NSURL *u in urls) {
    const BOOL scoped = [u startAccessingSecurityScopedResource];
    NSError *err = nil;
    NSData *d = [NSData dataWithContentsOfURL:u options:0 error:&err];
    NSURL *to = [[NSURL fileURLWithPath:NSTemporaryDirectory()] URLByAppendingPathComponent:NSUUID.UUID.UUIDString];
    NSError *cerr = nil;
    const BOOL copied = [NSFileManager.defaultManager copyItemAtURL:u toURL:to error:&cerr];
    [self at:[NSString stringWithFormat:@"  scoped=%d bytes=%lu %@ copy=%d %@", scoped, (unsigned long)d.length, err, copied, cerr]];
    if (scoped) [u stopAccessingSecurityScopedResource];
  }
  after(3, ^{ [self at:@"끝"]; exit(0); });
}
- (void)documentPickerWasCancelled:(UIDocumentPickerViewController *)c { [self at:@"wasCancelled"]; after(5, ^{ exit(6); }); }
- (void)presentationControllerDidDismiss:(UIPresentationController *)c { [self at:@"didDismiss"]; }
@end

int main(int argc, char **argv) {
  @autoreleasepool {
    NSMutableArray *a = [NSMutableArray array];
    for (int i = 0; i < argc; i++) [a addObject:@(argv[i])];
    gArgs = a;
    return UIApplicationMain(argc, argv, nil, NSStringFromClass(Probe.class));
  }
}
