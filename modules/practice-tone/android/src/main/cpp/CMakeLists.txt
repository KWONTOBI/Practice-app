# 안드로이드 Rig 엔진. 소리 계산(RigDsp·ToneDsp·FxDsp·BackingMix·NAM)은 아이폰과 같은 파일을 씀 (../ios)
cmake_minimum_required(VERSION 3.22.1)
project(practice_tone CXX)

set(CMAKE_CXX_STANDARD 20)
set(CMAKE_CXX_STANDARD_REQUIRED ON)
set(IOS "${CMAKE_CURRENT_SOURCE_DIR}/../../../../ios")

find_package(oboe REQUIRED CONFIG)
file(GLOB_RECURSE NAM_SOURCES CONFIGURE_DEPENDS "${IOS}/third_party/NAM/*.cpp")

add_library(practice_tone SHARED
  jni.cpp RigEngine.cpp UsbDirect.cpp AacWriter.cpp BackingFiles.cpp
  "${IOS}/cpp/RigDsp.cpp" "${IOS}/cpp/ToneDsp.cpp" "${IOS}/cpp/FxDsp.cpp" "${IOS}/cpp/BackingMix.cpp"
  ${NAM_SOURCES})
target_include_directories(practice_tone PRIVATE "${IOS}/cpp")
target_include_directories(practice_tone SYSTEM PRIVATE "${IOS}/third_party" "${IOS}/third_party/nlohmann")
# 아이폰(PracticeTone.podspec)과 같은 설정
target_compile_definitions(practice_tone PRIVATE NAM_SAMPLE_FLOAT=1 NAM_ENABLE_A2_FAST=1 EIGEN_NO_DEBUG=1)
# -O3: 개발용(Debug) 빌드에서도 소리 계산은 빠르게 (느리면 소리가 끊김)
target_compile_options(practice_tone PRIVATE -O3 -fexceptions -frtti -fvisibility=hidden)
target_link_options(practice_tone PRIVATE "-Wl,-z,max-page-size=16384")
target_link_libraries(practice_tone oboe::oboe mediandk log)
