// 가짜 AVFoundation (문법 검사용, Foundation/Foundation.h 설명 참고)
#pragma once
#import <Foundation/Foundation.h>
#import <AudioToolbox/AudioToolbox.h>

typedef uint32_t AVAudioFrameCount;
typedef int64_t AVAudioFramePosition;
typedef uint32_t AVAudioChannelCount;
typedef uint32_t AVAudioPacketCount;
typedef NSUInteger AVAudioNodeBus;
typedef NS_ENUM(NSUInteger, AVAudioCommonFormat){AVAudioPCMFormatFloat32 = 1};
typedef NS_ENUM(NSInteger, AVAudioQuality){AVAudioQualityMax = 0x7F};
typedef NS_ENUM(NSInteger, AVAudioConverterInputStatus){AVAudioConverterInputStatus_HaveData = 0, AVAudioConverterInputStatus_NoDataNow = 1, AVAudioConverterInputStatus_EndOfStream = 2};
typedef NS_ENUM(NSInteger, AVAudioConverterOutputStatus){AVAudioConverterOutputStatus_HaveData = 0, AVAudioConverterOutputStatus_Error = 3};

@interface AVAudioFormat : NSObject
- (nullable instancetype)initStandardFormatWithSampleRate:(double)sampleRate channels:(AVAudioChannelCount)channels;
- (nullable instancetype)initWithCommonFormat:(AVAudioCommonFormat)format sampleRate:(double)sampleRate channels:(AVAudioChannelCount)channels interleaved:(BOOL)interleaved;
@property(nonatomic, readonly) double sampleRate;
@property(nonatomic, readonly) AVAudioChannelCount channelCount;
@end
@interface AVAudioBuffer : NSObject
@property(nonatomic, readonly) AVAudioFormat *format;
@end
@interface AVAudioPCMBuffer : AVAudioBuffer
- (nullable instancetype)initWithPCMFormat:(AVAudioFormat *)format frameCapacity:(AVAudioFrameCount)frameCapacity;
@property(nonatomic) AVAudioFrameCount frameLength;
@property(nonatomic, readonly) float *const _Nullable *_Nullable floatChannelData;
@end
@interface AVAudioFile : NSObject
- (nullable instancetype)initForReading:(NSURL *)fileURL commonFormat:(AVAudioCommonFormat)format interleaved:(BOOL)interleaved error:(NSError **)outError;
@property(nonatomic, readonly) AVAudioFormat *processingFormat;
@property(nonatomic, readonly) AVAudioFramePosition length;
- (BOOL)readIntoBuffer:(AVAudioPCMBuffer *)buffer error:(NSError **)outError;
@end
typedef AVAudioBuffer *_Nullable (^AVAudioConverterInputBlock)(AVAudioPacketCount inNumberOfPackets, AVAudioConverterInputStatus *outStatus);
@interface AVAudioConverter : NSObject
- (nullable instancetype)initFromFormat:(AVAudioFormat *)fromFormat toFormat:(AVAudioFormat *)toFormat;
@property(nonatomic) NSInteger sampleRateConverterQuality;
- (AVAudioConverterOutputStatus)convertToBuffer:(AVAudioBuffer *)outputBuffer error:(NSError **)outError withInputFromBlock:(AVAudioConverterInputBlock)inputBlock;
@end

@interface AVAudioNode : NSObject
- (AVAudioFormat *)outputFormatForBus:(AVAudioNodeBus)bus;
@end
@interface AVAudioInputNode : AVAudioNode
@end
@interface AVAudioMixerNode : AVAudioNode
@end
typedef OSStatus (^AVAudioSinkNodeReceiverBlock)(const AudioTimeStamp *timestamp, AVAudioFrameCount frameCount, const AudioBufferList *inputData);
@interface AVAudioSinkNode : AVAudioNode
- (instancetype)initWithReceiverBlock:(AVAudioSinkNodeReceiverBlock)block;
@end
typedef OSStatus (^AVAudioSourceNodeRenderBlock)(BOOL *isSilence, const AudioTimeStamp *timestamp, AVAudioFrameCount frameCount, AudioBufferList *outputData);
@interface AVAudioSourceNode : AVAudioNode
- (instancetype)initWithRenderBlock:(AVAudioSourceNodeRenderBlock)block;
@end
@interface AVAudioEngine : NSObject
@property(readonly, nonatomic) AVAudioInputNode *inputNode;
@property(readonly, nonatomic) AVAudioMixerNode *mainMixerNode;
@property(readonly, nonatomic, getter=isRunning) BOOL running;
- (void)attachNode:(AVAudioNode *)node;
- (void)connect:(AVAudioNode *)node1 to:(AVAudioNode *)node2 format:(nullable AVAudioFormat *)format;
- (void)disconnectNodeInput:(AVAudioNode *)node;
- (void)disconnectNodeOutput:(AVAudioNode *)node;
- (void)prepare;
- (BOOL)startAndReturnError:(NSError **)outError;
- (void)stop;
@end
extern NSString *const AVAudioEngineConfigurationChangeNotification;

@interface AVAudioUnitComponent : NSObject
@property(nonatomic, readonly) NSString *name;
@property(nonatomic, readonly) NSString *typeName;
@property(nonatomic, readonly) NSString *manufacturerName;
@property(nonatomic, readonly) NSString *versionString;
@property(nonatomic, readonly) AudioComponentDescription audioComponentDescription;
@end
@interface AVAudioUnitComponentManager : NSObject
+ (instancetype)sharedAudioUnitComponentManager;
- (NSArray<AVAudioUnitComponent *> *)componentsMatchingDescription:(AudioComponentDescription)desc;
@end

typedef NSString *AVAudioSessionCategory;
typedef NSString *AVAudioSessionMode;
typedef NSString *AVAudioSessionPort;
typedef NS_OPTIONS(NSUInteger, AVAudioSessionCategoryOptions){AVAudioSessionCategoryOptionDefaultToSpeaker = 0x8, AVAudioSessionCategoryOptionAllowBluetoothA2DP = 0x20, AVAudioSessionCategoryOptionMixWithOthers = 0x1};
typedef NS_ENUM(NSUInteger, AVAudioSessionInterruptionType){AVAudioSessionInterruptionTypeBegan = 1, AVAudioSessionInterruptionTypeEnded = 0};
typedef NS_ENUM(NSUInteger, AVAudioSessionRouteChangeReason){AVAudioSessionRouteChangeReasonNewDeviceAvailable = 1};
extern AVAudioSessionCategory const AVAudioSessionCategoryPlayAndRecord;
extern AVAudioSessionMode const AVAudioSessionModeMeasurement;
extern AVAudioSessionPort const AVAudioSessionPortBuiltInMic, AVAudioSessionPortBuiltInSpeaker, AVAudioSessionPortBuiltInReceiver,
    AVAudioSessionPortUSBAudio, AVAudioSessionPortHeadsetMic, AVAudioSessionPortHeadphones, AVAudioSessionPortLineIn,
    AVAudioSessionPortLineOut, AVAudioSessionPortBluetoothA2DP, AVAudioSessionPortBluetoothHFP, AVAudioSessionPortBluetoothLE;
extern NSString *const AVAudioSessionInterruptionNotification, *const AVAudioSessionInterruptionTypeKey, *const AVAudioSessionInterruptionReasonKey,
    *const AVAudioSessionRouteChangeNotification, *const AVAudioSessionRouteChangeReasonKey;
@interface AVAudioSessionChannelDescription : NSObject
@property(readonly) NSString *channelName;
@end
@interface AVAudioSessionPortDescription : NSObject
@property(readonly, nullable) NSArray<AVAudioSessionChannelDescription *> *channels;
@property(readonly) AVAudioSessionPort portType;
@property(readonly) NSString *portName;
@property(readonly) NSString *UID;
@end
@interface AVAudioSessionRouteDescription : NSObject
@property(readonly) NSArray<AVAudioSessionPortDescription *> *inputs;
@property(readonly) NSArray<AVAudioSessionPortDescription *> *outputs;
@end
@interface AVAudioSession : NSObject
+ (AVAudioSession *)sharedInstance;
@property(readonly) AVAudioSessionCategory category;
@property(readonly) AVAudioSessionMode mode;
@property(readonly) AVAudioSessionCategoryOptions categoryOptions;
@property(readonly, nullable) NSArray<AVAudioSessionPortDescription *> *availableInputs;
@property(readonly) AVAudioSessionRouteDescription *currentRoute;
@property(readonly) NSInteger maximumInputNumberOfChannels;
@property(readonly) NSInteger inputNumberOfChannels;
- (BOOL)setCategory:(AVAudioSessionCategory)category mode:(AVAudioSessionMode)mode options:(AVAudioSessionCategoryOptions)options error:(NSError **)outError;
- (BOOL)setPreferredSampleRate:(double)sampleRate error:(NSError **)outError;
- (BOOL)setPreferredIOBufferDuration:(NSTimeInterval)duration error:(NSError **)outError;
- (BOOL)setActive:(BOOL)active error:(NSError **)outError;
- (BOOL)setPreferredInput:(nullable AVAudioSessionPortDescription *)inPort error:(NSError **)outError;
- (BOOL)setPreferredInputNumberOfChannels:(NSInteger)count error:(NSError **)outError;
@end
