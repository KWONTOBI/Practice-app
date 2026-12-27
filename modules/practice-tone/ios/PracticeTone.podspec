# 🎸 Rig 네이티브 모듈 (아이폰·아이패드): 입력(마이크·오디오 인터페이스) → NAM(A·B) → IR → 음량 → 이어폰 / 녹음 파일
# third_party/: NeuralAmpModelerCore(MIT)·Eigen(MPL2)·nlohmann json(MIT) 원본 그대로 (third_party/README.md)
Pod::Spec.new do |s|
  s.name           = 'PracticeTone'
  s.version        = '0.1.0'
  s.summary        = 'Live NAM + IR rig for practice recordings'
  s.description    = 'Input to NAM amp models and IR convolution to level, with earphone monitor and recording (Practice and peace).'
  s.author         = 'KWONTOBI'
  s.license        = 'MIT'
  s.homepage       = 'https://github.com/KWONTOBI/Practice-app'
  s.platforms      = { :ios => '16.4' }
  s.swift_version  = '5.9'
  s.source         = { git: 'https://github.com/KWONTOBI/Practice-app.git' }
  s.static_framework = true

  s.dependency 'ExpoModulesCore'
  s.frameworks = 'AVFoundation', 'AudioToolbox', 'CoreAudioKit', 'UniformTypeIdentifiers'

  s.pod_target_xcconfig = {
    'DEFINES_MODULE' => 'YES',
    'CLANG_CXX_LANGUAGE_STANDARD' => 'c++20',
    # 개발용 빌드(Debug)에서도 빠르게: NAM은 최적화 없으면 실시간으로 못 돌림
    'GCC_OPTIMIZATION_LEVEL' => '3',
    'GCC_PREPROCESSOR_DEFINITIONS' => '$(inherited) NAM_SAMPLE_FLOAT=1 NAM_ENABLE_A2_FAST=1 EIGEN_NO_DEBUG=1',
    'HEADER_SEARCH_PATHS' => '$(inherited) "$(PODS_TARGET_SRCROOT)/third_party" "$(PODS_TARGET_SRCROOT)/third_party/nlohmann"',
  }

  s.source_files = '*.{h,mm,swift}', 'cpp/*.{hpp,cpp}', 'third_party/NAM/**/*.cpp'
  # NAM·Eigen 헤더는 목록에 넣지 않고(수천 개) 경로로만 찾음
  s.preserve_paths = 'third_party/**/*'
  # Swift가 보는 헤더는 Objective-C 것만 (C++ 헤더가 섞이면 Swift 쪽 컴파일이 깨짐)
  s.public_header_files = 'PTToneEngine.h', 'PTBackingMix.h'
  s.private_header_files = 'cpp/*.hpp'
end
