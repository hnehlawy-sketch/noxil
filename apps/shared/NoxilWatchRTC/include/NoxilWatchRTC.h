#ifndef NOXIL_WATCH_RTC_H
#define NOXIL_WATCH_RTC_H
#include <stddef.h>
#include <stdint.h>

typedef struct NoxilRTC NoxilRTC;
typedef struct {
    uint8_t address[16];
    uint16_t port;
    uint16_t family; /* 4 or 6; bytes are in network order. */
} NoxilRTCAddress;

typedef struct {
    uint32_t kind; /* 0 timeout, 1 UDP, 2 connected, 3 Opus, 4 disconnected, 5 closed. */
    const uint8_t *bytes;
    size_t length;
    NoxilRTCAddress source;
    NoxilRTCAddress destination;
    uint64_t time; /* Timeout milliseconds, or Opus RTP timestamp at 48 kHz. */
} NoxilRTCOutput;

/* One serial owner. After EVERY mutation, poll to kind=0 before mutating again.
 * Returned byte pointers expire at the next call; copy before returning to the run loop.
 * Results: 0 success, -1 failed/closed, -2 invalid input,
 * -3 unsupported answer (requires ICE-lite with UDP candidates), -4 candidate budget.
 * No network I/O occurs here. */
NoxilRTC *noxil_rtc_create(void);
void noxil_rtc_free(NoxilRTC *rtc);
int32_t noxil_rtc_add_candidate(NoxilRTC *rtc, NoxilRTCAddress address);
int32_t noxil_rtc_remove_candidate(NoxilRTC *rtc, NoxilRTCAddress address);
int32_t noxil_rtc_offer(NoxilRTC *rtc);
const uint8_t *noxil_rtc_description(const NoxilRTC *rtc, size_t *length);
int32_t noxil_rtc_answer(NoxilRTC *rtc, const uint8_t *bytes, size_t length);
/* Read-only discovery inventory after answer; 0 address, 1 end, -1 failed/closed.
 * Does not replace or filter the engine's authenticated candidate checklist. */
int32_t noxil_rtc_remote_address(const NoxilRTC *rtc, size_t index,
                                  NoxilRTCAddress *address);
/* Add a system-resolved IPv6 route for an original IPv4 inventory entry.
 * Preserve the original ICE attributes and port; repeated routes are idempotent.
 * The combined original/resolved endpoint inventory is bounded to 100. */
int32_t noxil_rtc_resolve_remote_address(NoxilRTC *rtc, size_t index,
                                          NoxilRTCAddress address);
int32_t noxil_rtc_receive(NoxilRTC *rtc, NoxilRTCAddress source,
                           NoxilRTCAddress destination, const uint8_t *bytes, size_t length);
int32_t noxil_rtc_send_opus(NoxilRTC *rtc, const uint8_t *bytes, size_t length,
                             uint64_t timestamp);
int32_t noxil_rtc_timeout(NoxilRTC *rtc);
int32_t noxil_rtc_poll(NoxilRTC *rtc, NoxilRTCOutput *output);
#endif
