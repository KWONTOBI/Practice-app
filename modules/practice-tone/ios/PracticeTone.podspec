# 🎛 톤 네이티브 모듈 (아이폰·아이패드): 마이크 → IR 울림 → 음량 → 이어폰 / 녹음 파일
Pod::Spec.new do |s|
  s.name           = 'PracticeTone'
  s.version        = '0.1.0'
  s.summary        = 'Live IR tone for practice recordings'
  s.description    = 'Microphone to IR convolution to level, with earphone monitor and recording (Practice and peace).'
  s.author         = 'KWONTOBI'
  s.license        = 'MIT'
  s.homepage       = 'https://github.com/KWONTOBI/Practice-app'
  s.platforms      = { :ios => '16.4' }
  s.swift_version  = '5.9'
  s.source         = { git: 'https://github.com/KWONTOBI/Practice-app.git' }
  s.static_framework = true

  s.dependency 'ExpoModulesCore'
  s.frameworks = 'AVFoundation', 'AudioToolbox'

  s.pod_target_xcconfig = {
    'DEFINES_MODULE' => 'YES',
    'CLANG_CXX_LANGUAGE_STANDARD' => 'c++20',
    'GCC_OPTIMIZATION_LEVEL' => '3',
  }

  s.source_files = '*.{h,mm,swift}', 'cpp/*.{hpp,cpp}'
  # Swift가 보는 헤더는 Objective-C 하나만 (C++ 헤더가 섞이면 Swift 쪽 컴파일이 깨짐)
  s.public_header_files = 'PTToneEngine.h'
  s.private_header_files = 'cpp/*.hpp'
end
