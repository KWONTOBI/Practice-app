// 가짜 mach_time.h (문법 검사용, Foundation/Foundation.h 설명 참고)
#pragma once
#include <stdint.h>
#ifdef __cplusplus
extern "C" {
#endif
typedef struct { uint32_t numer; uint32_t denom; } mach_timebase_info_data_t;
int mach_timebase_info(mach_timebase_info_data_t *info);
#ifdef __cplusplus
}
#endif
