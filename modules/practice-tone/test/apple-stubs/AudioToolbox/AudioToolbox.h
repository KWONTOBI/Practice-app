// 가짜 AudioToolbox (문법 검사용, Foundation/Foundation.h 설명 참고)
#pragma once
#import <Foundation/Foundation.h>

typedef UInt32 AudioFormatID;
typedef UInt32 AudioFormatFlags;
typedef UInt32 AudioFileTypeID;
typedef UInt32 ExtAudioFilePropertyID;
typedef UInt32 AudioUnitRenderActionFlags;
typedef OSStatus AUAudioUnitStatus;
typedef uint32_t AUAudioFrameCount;
typedef UInt32 AudioComponentInstantiationOptions;
typedef UInt32 OSType;

struct AudioStreamBasicDescription {
  Float64 mSampleRate; AudioFormatID mFormatID; AudioFormatFlags mFormatFlags; UInt32 mBytesPerPacket;
  UInt32 mFramesPerPacket; UInt32 mBytesPerFrame; UInt32 mChannelsPerFrame; UInt32 mBitsPerChannel; UInt32 mReserved;
};
typedef struct AudioStreamBasicDescription AudioStreamBasicDescription;
struct AudioBuffer { UInt32 mNumberChannels; UInt32 mDataByteSize; void *_Nullable mData; };
typedef struct AudioBuffer AudioBuffer;
struct AudioBufferList { UInt32 mNumberBuffers; AudioBuffer mBuffers[1]; };
typedef struct AudioBufferList AudioBufferList;
typedef struct AudioChannelLayout AudioChannelLayout;
struct SMPTETime { SInt64 pad[3]; };
typedef UInt32 AudioTimeStampFlags;
struct AudioTimeStamp {
  Float64 mSampleTime; UInt64 mHostTime; Float64 mRateScalar; UInt64 mWordClockTime; struct SMPTETime mSMPTETime;
  AudioTimeStampFlags mFlags; UInt32 mReserved;
};
typedef struct AudioTimeStamp AudioTimeStamp;
enum { kAudioTimeStampSampleTimeValid = (1U << 0), kAudioTimeStampHostTimeValid = (1U << 1) };
struct AudioComponentDescription {
  OSType componentType; OSType componentSubType; OSType componentManufacturer; UInt32 componentFlags; UInt32 componentFlagsMask;
};
typedef struct AudioComponentDescription AudioComponentDescription;

enum { kAudioFormatLinearPCM = 'lpcm', kAudioFormatMPEG4AAC = 'aac ' };
enum { kAudioFormatFlagIsFloat = (1U << 0), kAudioFormatFlagIsSignedInteger = (1U << 2), kAudioFormatFlagIsPacked = (1U << 3), kAudioFormatFlagIsNonInterleaved = (1U << 5) };
enum { kAudioFileM4AType = 'm4af' };
enum { kAudioFileFlags_EraseFile = 1 };
enum { kAppleSoftwareAudioCodecManufacturer = 'appl' };
enum { kExtAudioFileProperty_CodecManufacturer = 'cman', kExtAudioFileProperty_ClientDataFormat = 'cfmt',
       kExtAudioFileProperty_FileDataFormat = 'ffmt', kExtAudioFileProperty_AudioConverter = 'acnv', kExtAudioFileProperty_ConverterConfig = 'accf' };
enum { kAudioConverterEncodeBitRate = 'brat' };
enum { kAudioUnitType_Effect = 'aufx', kAudioUnitType_MusicEffect = 'aumf' };
enum { kAudioUnitManufacturer_Apple = 'appl' };
extern const CFStringRef kAudioComponentInstanceInvalidationNotification;

typedef struct OpaqueExtAudioFile *ExtAudioFileRef;
OSStatus ExtAudioFileCreateWithURL(CFURLRef inURL, AudioFileTypeID inFileType, const AudioStreamBasicDescription *inStreamDesc,
                                   const AudioChannelLayout *_Nullable inChannelLayout, UInt32 inFlags, ExtAudioFileRef _Nullable *_Nonnull outExtAudioFile);
OSStatus ExtAudioFileSetProperty(ExtAudioFileRef inExtAudioFile, ExtAudioFilePropertyID inPropertyID, UInt32 inPropertyDataSize, const void *inPropertyData);
OSStatus ExtAudioFileWriteAsync(ExtAudioFileRef inExtAudioFile, UInt32 inNumberFrames, const AudioBufferList *_Nullable ioData);
OSStatus ExtAudioFileOpenURL(CFURLRef inURL, ExtAudioFileRef _Nullable *_Nonnull outExtAudioFile);
OSStatus ExtAudioFileGetProperty(ExtAudioFileRef inExtAudioFile, ExtAudioFilePropertyID inPropertyID, UInt32 *ioPropertyDataSize, void *outPropertyData);
OSStatus ExtAudioFileRead(ExtAudioFileRef inExtAudioFile, UInt32 *ioNumberFrames, AudioBufferList *ioData);
OSStatus ExtAudioFileWrite(ExtAudioFileRef inExtAudioFile, UInt32 inNumberFrames, const AudioBufferList *ioData);
OSStatus ExtAudioFileDispose(ExtAudioFileRef inExtAudioFile);

typedef struct OpaqueAudioConverter *AudioConverterRef;
typedef UInt32 AudioConverterPropertyID;
OSStatus AudioConverterSetProperty(AudioConverterRef inAudioConverter, AudioConverterPropertyID inPropertyID, UInt32 inPropertyDataSize, const void *inPropertyData);

@class AVAudioFormat;
@class UIViewController;
typedef UIViewController AUViewControllerBase;

typedef AUAudioUnitStatus (^AURenderPullInputBlock)(AudioUnitRenderActionFlags *actionFlags, const AudioTimeStamp *timestamp,
                                                    AUAudioFrameCount frameCount, NSInteger inputBusNumber, AudioBufferList *inputData);
typedef AUAudioUnitStatus (^AURenderBlock)(AudioUnitRenderActionFlags *actionFlags, const AudioTimeStamp *timestamp,
                                           AUAudioFrameCount frameCount, NSInteger outputBusNumber, AudioBufferList *outputData,
                                           AURenderPullInputBlock _Nullable pullInputBlock);

typedef NS_OPTIONS(NSUInteger, AUHostTransportStateFlags){AUHostTransportStateChanged = 1, AUHostTransportStateMoving = 2, AUHostTransportStateRecording = 4, AUHostTransportStateCycling = 8};
typedef BOOL (^AUHostMusicalContextBlock)(double *_Nullable currentTempo, double *_Nullable timeSignatureNumerator,
                                          NSInteger *_Nullable timeSignatureDenominator, double *_Nullable currentBeatPosition,
                                          NSInteger *_Nullable sampleOffsetToNextBeat, double *_Nullable currentMeasureDownbeatPosition);
typedef BOOL (^AUHostTransportStateBlock)(AUHostTransportStateFlags *_Nullable transportStateFlags, double *_Nullable currentSamplePosition,
                                          double *_Nullable cycleStartBeatPosition, double *_Nullable cycleEndBeatPosition);

@interface AUAudioUnitBus : NSObject
@property(nonatomic, readonly) AVAudioFormat *format;
- (BOOL)setFormat:(AVAudioFormat *)format error:(NSError **)outError;
@property(nonatomic, getter=isEnabled) BOOL enabled;
@end
@interface AUAudioUnitBusArray : NSObject
@property(nonatomic, readonly) NSUInteger count;
- (AUAudioUnitBus *)objectAtIndexedSubscript:(NSUInteger)index;
@end
@interface AUAudioUnit : NSObject
+ (void)instantiateWithComponentDescription:(AudioComponentDescription)componentDescription
                                    options:(AudioComponentInstantiationOptions)options
                          completionHandler:(void (^)(AUAudioUnit *_Nullable audioUnit, NSError *_Nullable error))completionHandler;
@property(nonatomic, readonly) AudioComponentDescription componentDescription;
@property(nonatomic, readonly, copy, nullable) NSString *audioUnitName;
@property(nonatomic, readonly, copy, nullable) NSString *manufacturerName;
@property(nonatomic, readonly) AUAudioUnitBusArray *inputBusses;
@property(nonatomic, readonly) AUAudioUnitBusArray *outputBusses;
@property(nonatomic) AUAudioFrameCount maximumFramesToRender;
@property(nonatomic) BOOL shouldBypassEffect;
@property(nonatomic, copy, nullable) AUHostMusicalContextBlock musicalContextBlock;
@property(nonatomic, copy, nullable) AUHostTransportStateBlock transportStateBlock;
@property(nonatomic, readonly) BOOL renderResourcesAllocated;
@property(nonatomic, readonly) AURenderBlock renderBlock;
@property(nonatomic, copy, nullable) NSDictionary<NSString *, id> *fullState;
- (BOOL)allocateRenderResourcesAndReturnError:(NSError **)outError;
- (void)deallocateRenderResources;
- (void)requestViewControllerWithCompletionHandler:(void (^)(AUViewControllerBase *_Nullable viewController))completionHandler;
@end
